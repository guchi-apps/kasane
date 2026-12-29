"""Bambu Studio のコマンドラインでスライスし、印刷できる中身かを確かめる。通信はしない。"""

from __future__ import annotations

import glob
import hashlib
import json
import logging
import os
import re
import resource
import shutil
import subprocess
import zipfile
from typing import Any, Dict, Optional
from xml.etree import ElementTree

MACHINE = "Bambu Lab A1 mini 0.4 nozzle"
PROCESS = "0.20mm Standard @BBL A1M"
FILAMENTS = {
    "PLA": "Generic PLA @BBL A1M",
    "PETG": "Generic PETG @BBL A1M",
    "TPU": "Generic TPU @BBL A1M",
}
BED_TYPE = "Textured PEI Plate"
PRINTER_MODEL = "Bambu Lab A1 mini"
PRINTER_MODEL_ID = "N1"
SLICE_TIMEOUT = 600
MEMORY_LIMIT = 6 * 1024**3
MAX_RESULT_BYTES = 100 * 1024 * 1024
INPUT_SUFFIXES = {"stl": ".stl", "step": ".step", "3mf": ".3mf"}


LOGGER = logging.getLogger("sekiso_slicer")


class SliceError(Exception):
    """スライスできないと分かった。メッセージはそのまま画面へ出る。"""


def profile_index(studio: str) -> Dict[tuple, Dict[str, Any]]:
    index = {}
    for kind in ("machine", "process", "filament"):
        pattern = os.path.join(studio, "resources", "profiles", "BBL", kind, "**", "*.json")
        for path in glob.glob(pattern, recursive=True):
            with open(path, encoding="utf-8") as handle:
                data = json.load(handle)
            index[kind, data.get("name")] = data
    return index


def flatten(index: Dict[tuple, Dict[str, Any]], kind: str, name: str) -> Dict[str, Any]:
    """`inherits` と `include` を展開した1つの設定にする（コマンドラインは展開してくれない）。"""
    try:
        data = index[kind, name]
    except KeyError:
        raise SliceError("スライサーの設定が見つかりません。Bambu Studio の版を確かめてください")
    merged = flatten(index, kind, data["inherits"]) if data.get("inherits") else {}
    for included in data.get("include") or []:
        merged.update({k: v for k, v in flatten(index, kind, included).items() if k not in ("name", "inherits")})
    merged.update(data)
    return merged


def write_settings(studio: str, work: str, material: str, support: bool) -> Dict[str, str]:
    if material not in FILAMENTS:
        raise SliceError(f"{material} は画面からのスライスに対応していません（PLA・PETG・TPU だけです）")
    index = profile_index(studio)
    paths = {}
    for kind, name in (("machine", MACHINE), ("process", PROCESS), ("filament", FILAMENTS[material])):
        data = flatten(index, kind, name)
        data["inherits"] = ""
        data["from"] = "system"
        if kind == "process":
            data["curr_bed_type"] = BED_TYPE
            data["enable_support"] = "1" if support else "0"
            if support:
                data["support_type"] = "tree(auto)"
        paths[kind] = os.path.join(work, f"{kind}.json")
        with open(paths[kind], "w", encoding="utf-8") as handle:
            json.dump(data, handle)
    return paths


def command(studio: str, work: str, source: str, settings: Dict[str, str], count: int, orient: bool) -> list:
    args = [
        os.path.join(studio, "bin", "bambu-studio"),
        "--datadir", os.path.join(work, "data"),
        "--debug", "2",
        "--orient", "1" if orient else "0",
        "--arrange", "1",
        "--load-settings", f"{settings['machine']};{settings['process']}",
        "--load-filaments", settings["filament"],
        "--slice", "0",
        "--outputdir", work,
        "--export-3mf", "result.gcode.3mf",
    ]
    # 同じファイルを並べて渡すと、その数だけ配置される
    return args + [source] * count


def library_path(studio: str, extra: Optional[str]) -> str:
    paths = [os.path.join(studio, "bin"), extra or ""]
    return ":".join(path for path in paths if path)


def _limit_memory() -> None:
    resource.setrlimit(resource.RLIMIT_DATA, (MEMORY_LIMIT, MEMORY_LIMIT))


def child_env(libraries: str) -> Dict[str, str]:
    """スライサーと変換の子プロセスに、鍵を渡さない。"""
    env = {k: v for k, v in os.environ.items() if not k.startswith(("GOOGLE_", "SLICER_"))}
    return dict(env, LD_LIBRARY_PATH=libraries, LC_ALL="C")


def run_slicer(args: list, studio: str, work: str, libs: Optional[str], timeout: float = SLICE_TIMEOUT) -> None:
    env = child_env(library_path(studio, libs))
    with open(os.path.join(work, "slicer.log"), "wb") as log:
        try:
            done = subprocess.run(
                args, env=env, cwd=work, stdout=log, stderr=subprocess.STDOUT,
                timeout=timeout, preexec_fn=_limit_memory,
            )
        except subprocess.TimeoutExpired:
            raise SliceError(f"{int(timeout // 60)}分以内にスライスが終わりませんでした")
    result = _read_result(work)
    if done.returncode != 0 or result.get("return_code", 0) != 0:
        # 作業フォルダは消すので、原因を調べられるように末尾を残す
        with open(os.path.join(work, "slicer.log"), "rb") as log:
            tail = log.read()[-1000:].decode("utf-8", "replace")
        LOGGER.warning("スライサーの出力（末尾）: %s", tail)
        raise SliceError(failure_message(result, done.returncode))


def _read_result(work: str) -> Dict[str, Any]:
    try:
        with open(os.path.join(work, "result.json"), encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, ValueError):
        return {}


# Bambu Studio の CLI の戻り値（result.json の return_code）
FAILURES = {
    -17: "ファイルに印刷できる形がありません",
    -50: "造形範囲（180×180×180mm）に入りません",
    -51: "造形範囲（180×180×180mm）に入りません",
    -61: "造形範囲（180×180×180mm）に入りません",
    -100: "スライスできませんでした。モデルの形が壊れていないか確かめてください",
    -101: "造形範囲の外に出ます。向きの自動調整を試すか、PCで向きを直してください",
    -102: "モデル同士が重なる経路があります。個数を減らすか、PCで配置を直してください",
}


def failure_message(result: Dict[str, Any], returncode: int) -> str:
    code = result.get("return_code")
    if code in FAILURES:
        return FAILURES[code]
    if returncode < 0:
        return "スライサーが途中で止まりました。3MFなら、PCで開いて保存し直すか、STLで試してください"
    return f"スライスに失敗しました（コード {code if code is not None else returncode}）"


def _setting(gcode_head: str, key: str) -> Optional[str]:
    match = re.search(rf"^; {re.escape(key)} = (.*?)\s*$", gcode_head, re.MULTILINE)
    return match.group(1) if match else None


def finish_result(path: str, material: str) -> Dict[str, Any]:
    """出力を検査して、機種の番号を書き込む。戻り値は画面に出す内容。違えば SliceError。"""
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        gcodes = [name for name in names if re.match(r"Metadata/plate_\d+\.gcode$", name)]
        if len(gcodes) != 1:
            raise SliceError("1枚のプレートに入りきりません。個数を減らしてください")
        with archive.open(gcodes[0]) as handle:
            text = handle.read().decode("utf-8", "replace")
        info = archive.read("Metadata/slice_info.config").decode("utf-8")

    if _setting(text, "printer_model") != PRINTER_MODEL:
        raise SliceError("A1 mini 向けの出力になりませんでした")
    if _setting(text, "curr_bed_type") != BED_TYPE:
        raise SliceError("プレートの種類が指定どおりになりませんでした")
    expected = (_setting(text, "textured_plate_temp_initial_layer") or "").split(",")[0]
    bed = re.search(r"^M190 S(\d+)", text, re.MULTILINE)
    if not bed or bed.group(1) != expected or int(expected) <= 0:
        raise SliceError("ベッドの温度がプレートに合っていません")

    root = ElementTree.fromstring(info)
    plates = root.findall("plate")
    if len(plates) != 1:
        raise SliceError("1枚のプレートに入りきりません。個数を減らしてください")
    metadata = {item.get("key"): item for item in plates[0].findall("metadata")}
    filaments = plates[0].findall("filament")
    if len(filaments) != 1:
        raise SliceError("1色のファイルになりませんでした。色分けのないモデルを使ってください")
    if filaments[0].get("type") != material:
        raise SliceError("素材が使用中のスプールと違う出力になりました")

    model = metadata.get("printer_model_id")
    if model is None:
        model = ElementTree.SubElement(plates[0], "metadata", {"key": "printer_model_id"})
    model.set("value", PRINTER_MODEL_ID)
    _replace_entry(path, "Metadata/slice_info.config", ElementTree.tostring(root, encoding="utf-8", xml_declaration=True))

    if os.path.getsize(path) > MAX_RESULT_BYTES:
        raise SliceError("スライス結果が100MBを超えるため、画面からは印刷できません")
    seconds = float(metadata["prediction"].get("value") or 0) if "prediction" in metadata else 0
    return {
        "bedTemp": int(expected),
        "layerHeight": float(_setting(text, "layer_height") or 0),
        "filamentType": material,
        "usedG": float(filaments[0].get("used_g") or 0),
        "minutes": max(1, round(seconds / 60)) if seconds > 0 else None,
    }


def _replace_entry(path: str, name: str, data: bytes) -> None:
    temporary = path + ".tmp"
    with zipfile.ZipFile(path) as source, zipfile.ZipFile(temporary, "w", zipfile.ZIP_DEFLATED) as target:
        for item in source.infolist():
            if item.filename == name:
                target.writestr(item.filename, data)
            else:
                with source.open(item) as reader, target.open(item.filename, "w", force_zip64=False) as writer:
                    shutil.copyfileobj(reader, writer)
    os.replace(temporary, path)


def convert_step(gmsh: str, work: str, source: str, libs: Optional[str], timeout: float = SLICE_TIMEOUT) -> str:
    """Bambu Studio のコマンドラインは STEP を読めないので、STL へ変換する（寸法は mm になる）。"""
    output = os.path.join(work, "converted.stl")
    # 曲面は1周あたり72分割。既定のままだと、円が目に見える多角形になる
    args = [gmsh, source, "-2", "-setnumber", "Mesh.MeshSizeFromCurvature", "72", "-format", "stl", "-bin", "-o", output]
    env = child_env(libs or "")
    try:
        done = subprocess.run(
            args, env=env, cwd=work, capture_output=True, timeout=timeout, preexec_fn=_limit_memory
        )
    except subprocess.TimeoutExpired:
        raise SliceError("STEPの変換が時間内に終わりませんでした")
    except FileNotFoundError:
        raise SliceError("STEPを変換する道具（gmsh）がsubpcに入っていません")
    if done.returncode != 0 or not os.path.exists(output):
        raise SliceError("STEPファイルを読み取れませんでした")
    return output


def md5_of(path: str) -> str:
    digest = hashlib.md5()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def slice_file(
    studio: str, work: str, source: str, material: str, support: bool, count: int, orient: bool,
    libs: Optional[str] = None, timeout: float = SLICE_TIMEOUT, gmsh: str = "gmsh",
) -> tuple:
    """`(出力のパス, 画面に出す内容)`。"""
    settings = write_settings(studio, work, material, support)
    if source.lower().endswith(".step"):
        source = convert_step(gmsh, work, source, libs, timeout)
    run_slicer(command(studio, work, source, settings, count, orient), studio, work, libs, timeout)
    output = os.path.join(work, "result.gcode.3mf")
    if not os.path.exists(output):
        raise SliceError("スライス結果が作られませんでした")
    return output, finish_result(output, material)
