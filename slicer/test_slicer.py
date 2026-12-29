"""`python3 -m unittest discover -s slicer`。Bambu Studio もドライブも使わない。"""

import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import zipfile
from unittest import mock

import sekiso_slicer
import slicing

GCODE = """; printer_model = Bambu Lab A1 mini
; curr_bed_type = Textured PEI Plate
; textured_plate_temp_initial_layer = 65
; layer_height = 0.2
M190 S65
"""


def slice_info(material="PLA", model="", plates=1):
    plate = (
        f'<plate><metadata key="index" value="1"/><metadata key="printer_model_id" value="{model}"/>'
        f'<metadata key="prediction" value="1140"/><filament id="1" type="{material}" used_g="3.7"/></plate>'
    )
    return f"<config>{plate * plates}</config>"


def make(directory, gcode=GCODE, info=None, plates=1):
    path = os.path.join(directory, "result.gcode.3mf")
    with zipfile.ZipFile(path, "w") as archive:
        for index in range(plates):
            archive.writestr(f"Metadata/plate_{index + 1}.gcode", gcode)
        archive.writestr("Metadata/slice_info.config", info or slice_info())
    return path


class FinishResultTest(unittest.TestCase):
    def setUp(self):
        self.work = tempfile.TemporaryDirectory()
        self.addCleanup(self.work.cleanup)

    def test_writes_printer_model_and_returns_info(self):
        path = make(self.work.name)
        info = slicing.finish_result(path, "PLA")
        self.assertEqual(info, {"bedTemp": 65, "layerHeight": 0.2, "filamentType": "PLA", "usedG": 3.7, "minutes": 19})
        with zipfile.ZipFile(path) as archive:
            self.assertIn('key="printer_model_id" value="N1"', archive.read("Metadata/slice_info.config").decode())
            self.assertEqual(archive.read("Metadata/plate_1.gcode").decode(), GCODE)

    def test_rejects_wrong_output(self):
        cases = {
            "cool plate": {"gcode": GCODE.replace("Textured PEI Plate", "Cool Plate")},
            "bed temperature": {"gcode": GCODE.replace("M190 S65", "M190 S35")},
            "other printer": {"gcode": GCODE.replace("A1 mini", "X1 Carbon")},
            "material": {"info": slice_info("PETG")},
            "two plates": {"plates": 2},
        }
        for name, case in cases.items():
            with self.subTest(name), self.assertRaises(slicing.SliceError):
                slicing.finish_result(make(self.work.name, **case), "PLA")


class SettingsTest(unittest.TestCase):
    def test_flattens_inheritance_and_sets_plate_and_support(self):
        with tempfile.TemporaryDirectory() as studio:
            def profile(kind, name, data):
                directory = os.path.join(studio, "resources", "profiles", "BBL", kind)
                os.makedirs(directory, exist_ok=True)
                with open(os.path.join(directory, f"{name}.json"), "w", encoding="utf-8") as handle:
                    json.dump({"name": name, **data}, handle)

            profile("machine", slicing.MACHINE, {})
            profile("process", "base", {"wall_loops": "2"})
            profile("process", slicing.PROCESS, {"inherits": "base"})
            profile("filament", slicing.FILAMENTS["PLA"], {})
            paths = slicing.write_settings(studio, studio, "PLA", True)
            with open(paths["process"], encoding="utf-8") as handle:
                process = json.load(handle)
            self.assertEqual(process["wall_loops"], "2")
            self.assertEqual(process["curr_bed_type"], "Textured PEI Plate")
            self.assertEqual(process["enable_support"], "1")
            with self.assertRaises(slicing.SliceError):
                slicing.write_settings(studio, studio, "ABS", False)


class HandleTest(unittest.TestCase):
    def test_failure_is_reported_with_the_attempt(self):
        posted = []

        class Api:
            def post(self, path, body, timeout=90):
                if path.endswith("/result"):
                    posted.append((path, body))
                return {}

        sekiso_slicer.handle({"id": 3, "attempt": 2, "type": "stl"}, Api(), None, "/nonexistent")
        path, body = posted[0]
        self.assertEqual(path, "/jobs/3/result")
        self.assertEqual((body["ok"], body["attempt"]), (False, 2))
        self.assertIn("認証", body["message"])

    def test_unaccepted_success_ends_as_failure_keeping_the_drive_file(self):
        posted = []

        class Api:
            def post(self, path, body, timeout=90):
                if path.endswith("/progress"):
                    return {}
                posted.append(body)
                if body["ok"]:
                    raise urllib.error.HTTPError(path, 503, "unavailable", {}, None)
                return {}

        result = {"driveFileId": "result-1", "md5": "b" * 32, "size": 1, "info": {}}
        with mock.patch.object(sekiso_slicer, "run_job", return_value=result), mock.patch.object(sekiso_slicer.time, "sleep"):
            sekiso_slicer.handle({"id": 3, "attempt": 2}, Api(), None, "/nonexistent")
        self.assertEqual([body["ok"] for body in posted], [True, True, True, False])
        self.assertEqual((posted[-1]["driveFileId"], posted[-1]["attempt"]), ("result-1", 2))

    def test_reports_stages_and_keeps_going_when_progress_cannot_be_sent(self):
        stages, results = [], []

        class Api:
            def post(self, path, body, timeout=90):
                if path.endswith("/progress"):
                    stages.append(body["stage"])
                    raise OSError("unreachable")
                results.append(body)
                return {}

        def run_job(*args):
            progress = args[-1]
            for stage in ("fetching", "slicing"):
                progress.set(stage)
                deadline = time.monotonic() + 5
                while stage not in stages and time.monotonic() < deadline:
                    time.sleep(0.01)
            raise slicing.SliceError("だめ")

        with mock.patch.object(sekiso_slicer, "run_job", side_effect=run_job):
            sekiso_slicer.handle({"id": 3, "attempt": 2}, Api(), None, "/nonexistent")
        self.assertEqual(stages[:2], ["fetching", "slicing"])
        self.assertEqual([(body["ok"], body["stage"]) for body in results], [(False, "slicing")])

    def test_memory_limit_applies_to_the_child(self):
        limit = "import resource; print(resource.getrlimit(resource.RLIMIT_DATA)[0])"
        done = subprocess.run(slicing.limited([sys.executable, "-c", limit]), capture_output=True, check=True)
        self.assertEqual(int(done.stdout), slicing.MEMORY_LIMIT)


if __name__ == "__main__":
    unittest.main()
