"""スライス結果を、本人のGoogle認証でドライブの専用フォルダへ置く。

権限は `drive.file` だけなので、このプログラムが作ったファイル・フォルダ以外は読むことも変えることもできない。
"""

from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, Optional

TOKEN_URL = "https://oauth2.googleapis.com/token"
API_URL = "https://www.googleapis.com/drive/v3/files"
UPLOAD_URL = "https://www.googleapis.com/upload/drive/v3/files"
FOLDER_NAME = "sekiso スライス"
FOLDER_TYPE = "application/vnd.google-apps.folder"
# sekiso の取り込みは、この印があるファイルを作品にしない（src/lib/drive/client.ts）
SLICE_PROPERTY = "sekisoSlice"


class DriveError(Exception):
    pass


class Drive:
    def __init__(
        self, client_id: str, client_secret: str, refresh_token: str, share_with: str, opener=urllib.request.urlopen
    ) -> None:
        self._credentials = {
            "client_id": client_id, "client_secret": client_secret,
            "refresh_token": refresh_token, "grant_type": "refresh_token",
        }
        self._share_with = share_with
        self._open = opener
        self._token = ""

    def _request(self, url: str, method: str = "GET", data: Any = None, headers: Optional[Dict[str, str]] = None):
        request = urllib.request.Request(
            url, data=data, method=method, headers={**(headers or {}), "Authorization": f"Bearer {self._token}"}
        )
        return self._open(request, timeout=120)

    def _json(self, url: str, method: str = "GET", body: Any = None) -> Dict[str, Any]:
        data = None if body is None else json.dumps(body).encode("utf-8")
        with self._request(url, method, data, {"Content-Type": "application/json"}) as response:
            return json.loads(response.read().decode("utf-8"))

    def authorize(self) -> None:
        """アクセストークンは1時間で切れるので、送るたびに取り直す。"""
        data = urllib.parse.urlencode(self._credentials).encode("utf-8")
        try:
            with self._open(urllib.request.Request(TOKEN_URL, data=data, method="POST"), timeout=30) as response:
                self._token = json.loads(response.read().decode("utf-8"))["access_token"]
        except urllib.error.HTTPError as error:
            if error.code in (400, 401):
                raise DriveError("Googleドライブの認証が切れています。subpcで slicer/auth.py を実行し直してください")
            raise

    def folder(self) -> str:
        """専用フォルダを探し、無ければ作る。sekiso（サービスアカウント）には読み取りで共有する。"""
        query = f"name = '{FOLDER_NAME}' and mimeType = '{FOLDER_TYPE}' and trashed = false"
        found = self._json(f"{API_URL}?{urllib.parse.urlencode({'q': query, 'fields': 'files(id)'})}")["files"]
        folder = found[0]["id"] if found else self._json(
            f"{API_URL}?fields=id", "POST", {"name": FOLDER_NAME, "mimeType": FOLDER_TYPE}
        )["id"]
        shared = self._json(f"{API_URL}/{folder}/permissions?fields=permissions(emailAddress)")["permissions"]
        if not any(item.get("emailAddress") == self._share_with for item in shared):
            self._json(
                f"{API_URL}/{folder}/permissions?sendNotificationEmail=false", "POST",
                {"type": "user", "role": "reader", "emailAddress": self._share_with},
            )
        return folder

    def upload(self, path: str, size: int, name: str, file_id: Optional[str]) -> str:
        """同じ元ファイルの結果は、同じドライブのファイルを上書きする。消されていたら作り直す。"""
        self.authorize()
        if file_id:
            try:
                current = self._json(f"{API_URL}/{urllib.parse.quote(file_id)}?fields=trashed")
                if not current.get("trashed"):
                    return self._send(path, size, f"{UPLOAD_URL}/{urllib.parse.quote(file_id)}", "PATCH", {"name": name})
            except urllib.error.HTTPError as error:
                if error.code != 404:
                    raise
        metadata = {"name": name, "parents": [self.folder()], "properties": {SLICE_PROPERTY: "1"}}
        return self._send(path, size, UPLOAD_URL, "POST", metadata)

    def _send(self, path: str, size: int, url: str, method: str, metadata: Dict[str, Any]) -> str:
        with self._request(
            f"{url}?uploadType=resumable&fields=id", method, json.dumps(metadata).encode("utf-8"),
            {"Content-Type": "application/json", "X-Upload-Content-Type": "application/octet-stream"},
        ) as response:
            session = response.headers["Location"]
        with open(path, "rb") as handle:
            with self._request(
                session, "PUT", handle,
                {"Content-Type": "application/octet-stream", "Content-Length": str(size)},
            ) as response:
                return json.loads(response.read().decode("utf-8"))["id"]
