#!/usr/bin/env python3
"""sekiso から依頼を取りに行き、スライスして結果をドライブへ置く常駐プログラム（DeskMini）。

状態の収集と印刷の指示（collector/）を止めないように、別のプロセスにしている。Python の標準ライブラリだけで動く。
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import shutil
import tempfile
import threading
import time
import urllib.error
import urllib.request
from typing import Any, Dict, Optional

import slicing
from drive import Drive, DriveError

LOGGER = logging.getLogger("sekiso_slicer")
DEFAULT_URL = "https://sekiso.gucchii.com"
DEFAULT_ENV_FILE = "~/.config/sekiso/slicer.env"
DEFAULT_STUDIO = "~/opt/bambu-studio"
POLL_INTERVAL = 5
HEARTBEAT_INTERVAL = 20
MAX_SOURCE_BYTES = 100 * 1024 * 1024


def load_env_file(path: str) -> None:
    try:
        with open(os.path.expanduser(path), encoding="utf-8") as handle:
            lines = handle.read().splitlines()
    except FileNotFoundError:
        return
    for line in lines:
        key, separator, value = line.strip().partition("=")
        if separator and not key.startswith("#"):
            os.environ.setdefault(key.strip(), value.strip())


class Api:
    def __init__(self, base: str, token: str) -> None:
        self._base = base.rstrip("/") + "/api/slicer"
        self._token = token

    def _open(self, path: str, body: Optional[Dict[str, Any]] = None, timeout: float = 30):
        request = urllib.request.Request(
            self._base + path,
            data=None if body is None else json.dumps(body).encode("utf-8"),
            headers={"Content-Type": "application/json", "Authorization": f"Bearer {self._token}"},
            method="GET" if body is None else "POST",
        )
        return urllib.request.urlopen(request, timeout=timeout)

    def post(self, path: str, body: Dict[str, Any], timeout: float = 90) -> Dict[str, Any]:
        with self._open(path, body, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))

    def download(self, job_id: int, attempt: int, target: str) -> str:
        """元ファイルを保存して、md5 を返す。"""
        digest, total = hashlib.md5(), 0
        with self._open(f"/jobs/{job_id}/source?attempt={attempt}", timeout=120) as response:
            with open(target, "wb") as handle:
                for chunk in iter(lambda: response.read(1024 * 1024), b""):
                    total += len(chunk)
                    if total > MAX_SOURCE_BYTES:
                        raise slicing.SliceError("元のファイルが100MBを超えるため、スライスできません")
                    digest.update(chunk)
                    handle.write(chunk)
        return digest.hexdigest()


class Progress:
    """処理の段階を sekiso へ知らせる。段階が変わらなくても20秒ごとに送り、動いていることを伝える。

    送るのは別のスレッドだけなので、送れなくても遅くても、スライスは待たない。
    """

    def __init__(self, api: Api, job: Dict[str, Any]) -> None:
        self.stage: Optional[str] = None
        self._api = api
        self._job = job
        self._changed = threading.Event()
        self._stopped = False
        self._thread = threading.Thread(target=self._run, daemon=True)

    def __enter__(self) -> "Progress":
        self._thread.start()
        return self

    def __exit__(self, *_: Any) -> None:
        self._stopped = True
        self._changed.set()

    def set(self, stage: str) -> None:
        self.stage = stage
        self._changed.set()

    def _run(self) -> None:
        while True:
            self._changed.wait(HEARTBEAT_INTERVAL)
            self._changed.clear()
            if self._stopped:
                return
            try:
                body = {"attempt": self._job["attempt"], "stage": self.stage}
                self._api.post(f"/jobs/{self._job['id']}/progress", body, timeout=15)
            except Exception as error:  # 知らせる処理の失敗で、スライスを止めない
                LOGGER.warning("進み具合を知らせられませんでした: %s", type(error).__name__)


def run_job(
    job: Dict[str, Any], api: Api, drive: Optional[Drive], studio: str, work: str, progress: Progress
) -> Dict[str, Any]:
    """1件をスライスしてドライブへ置き、報告する内容を返す。"""
    if drive is None:
        raise slicing.SliceError("subpcのGoogle認証が済んでいません（slicer/auth.py を実行してください）")
    suffix = slicing.INPUT_SUFFIXES.get(job["type"])
    if not suffix:
        raise slicing.SliceError("この形式はスライスできません")
    source = os.path.join(work, "input" + suffix)
    progress.set("fetching")
    if api.download(job["id"], job["attempt"], source) != job["md5"]:
        raise slicing.SliceError("ドライブのファイルが、取り込み時と違います。「今すぐ取り込む」を実行してください")
    progress.set("slicing")
    output, info = slicing.slice_file(
        studio, work, source, job["material"], bool(job["support"]), int(job["count"]), bool(job["orient"]),
        libs=os.environ.get("SLICER_LIBRARY_PATH"), gmsh=os.environ.get("SLICER_GMSH", "gmsh"),
    )
    progress.set("saving")
    size = os.path.getsize(output)
    file_id = drive.upload(output, size, job["resultName"], job.get("driveFileId"))
    return {"driveFileId": file_id, "md5": slicing.md5_of(output), "size": size, "info": info}


def handle(job: Dict[str, Any], api: Api, drive: Optional[Drive], studio: str) -> None:
    LOGGER.info("スライスの依頼を受け取りました（%s）", job["id"])
    # 結果の報告の送り直しが終わるまで、動いていることを知らせ続ける
    with Progress(api, job) as progress:
        work = tempfile.mkdtemp(prefix="sekiso-slice-")
        try:
            report: Dict[str, Any] = {"ok": True, **run_job(job, api, drive, studio, work, progress)}
        except (slicing.SliceError, DriveError) as error:
            report = {"ok": False, "message": str(error)}
        except Exception as error:  # 1件の失敗で常駐を止めない
            LOGGER.error("スライスに失敗しました: %s", type(error).__name__)
            report = {"ok": False, "message": "subpcでの処理に失敗しました。subpcのログを確かめてください"}
        finally:
            shutil.rmtree(work, ignore_errors=True)
        report.update(attempt=job["attempt"], stage=progress.stage)
        if not send_report(api, job["id"], report) and report["ok"]:
            # 成功を受け付けてもらえないまま終えると、画面が「スライス中」のままになる
            send_report(api, job["id"], {
                "ok": False, "attempt": job["attempt"], "stage": progress.stage, "driveFileId": report["driveFileId"],
                "message": "スライス結果を確かめられませんでした。少し待ってからやり直してください",
            })


def send_report(api: Api, job_id: int, report: Dict[str, Any]) -> bool:
    for delay in (0, 5, 30):
        time.sleep(delay)
        try:
            api.post(f"/jobs/{job_id}/result", report)
            LOGGER.info("結果を報告しました（%s: %s）", job_id, "成功" if report["ok"] else report["message"])
            return True
        except (urllib.error.URLError, OSError, ValueError) as error:
            LOGGER.warning("結果を報告できませんでした: %s", type(error).__name__)
    return False


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    load_env_file(os.environ.get("SLICER_ENV_FILE", DEFAULT_ENV_FILE))
    token = os.environ.get("SLICER_TOKEN")
    if not token:
        LOGGER.error("SLICER_TOKEN がありません（%s）", DEFAULT_ENV_FILE)
        return 2
    studio = os.path.expanduser(os.environ.get("BAMBU_STUDIO_DIR") or DEFAULT_STUDIO)
    if not os.path.exists(os.path.join(studio, "bin", "bambu-studio")):
        LOGGER.error("Bambu Studio がありません（slicer/install.sh を実行してください）")
        return 2
    api = Api(os.environ.get("SEKISO_URL") or DEFAULT_URL, token)
    keys = ("GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_OAUTH_REFRESH_TOKEN", "DRIVE_SHARE_WITH")
    values = [os.environ.get(key) for key in keys]
    drive = Drive(*values) if all(values) else None
    if drive is None:
        LOGGER.warning("Google認証の設定が揃っていません。依頼は失敗として返します")

    failing = False
    while True:
        try:
            job = api.post("/claim", {"driveReady": drive is not None}).get("job")
            failing = False
        except (urllib.error.URLError, OSError, ValueError) as error:
            if not failing:
                LOGGER.warning("依頼を取りに行けませんでした（次回以降は再試行）: %s", type(error).__name__)
            failing, job = True, None
        if job:
            handle(job, api, drive, studio)
        time.sleep(POLL_INTERVAL)


if __name__ == "__main__":
    raise SystemExit(main())
