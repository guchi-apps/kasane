"""収集プログラム（collector/bambu_collector.py）の、プリンターに繋がない部分のテスト。

kurashio の `tests/test_bambu_collector.py` の場面を、標準の unittest へ移したもの。
`paho-mqtt` が無くても動く。

    python3 -m unittest discover -s collector
"""

import datetime
import io
import json
import logging
import os
import pathlib
import re
import ssl
import subprocess
import tempfile
import threading
import unittest
import zipfile
from unittest import mock

import bambu_collector as bambu


class _approx(float):
    def __eq__(self, other):
        return abs(self - other) < 1e-9


def _message(**print_fields):
    return json.dumps({"print": {"command": "push_status", **print_fields}}).encode()


def _full_report(**overrides):
    """全状態（20項目以上）。項目名は実機のもの。"""
    report = {key: 0 for key in bambu.KNOWN_PRINT_KEYS if key != "command"}
    report.update(
        {"gcode_state": "IDLE", "hms": [], "ams": {"ams": [], "tray_now": "255"}, "subtask_name": ""}
    )
    report.update(overrides)
    return report


class TestMergeReport(unittest.TestCase):
    def test_scalars_are_overwritten_and_others_kept(self):
        merged = bambu.merge_report({"a": 1, "b": 2}, {"b": 3, "c": 4})

        assert merged == {"a": 1, "b": 3, "c": 4}

    def test_does_not_mutate_arguments(self):
        current = {"a": {"x": 1}}
        bambu.merge_report(current, {"a": {"y": 2}})

        assert current == {"a": {"x": 1}}

    def test_nested_dicts_are_merged(self):
        merged = bambu.merge_report(
            {"ams": {"tray_now": "0", "version": 3}}, {"ams": {"tray_now": "1"}}
        )

        assert merged == {"ams": {"tray_now": "1", "version": 3}}

    def test_id_lists_merge_by_id_without_dropping_other_trays(self):
        current = {
            "ams": {
                "ams": [
                    {
                        "id": "0",
                        "humidity": "4",
                        "tray": [
                            {"id": "0", "tray_type": "PLA", "remain": 80},
                            {"id": "1", "tray_type": "PETG", "remain": 50},
                        ],
                    }
                ]
            }
        }
        update = {"ams": {"ams": [{"id": "0", "tray": [{"id": "1", "remain": 49}]}]}}

        merged = bambu.merge_report(current, update)

        unit = merged["ams"]["ams"][0]
        assert unit["humidity"] == "4"
        assert unit["tray"] == [
            {"id": "0", "tray_type": "PLA", "remain": 80},
            {"id": "1", "tray_type": "PETG", "remain": 49},
        ]

    def test_new_id_is_appended(self):
        merged = bambu.merge_report(
            {"ams": {"ams": [{"id": "0"}]}}, {"ams": {"ams": [{"id": "1"}]}}
        )

        assert [unit["id"] for unit in merged["ams"]["ams"]] == ["0", "1"]

    def test_plain_lists_are_replaced(self):
        """`hms` は差分ではなく現在の一覧。解消されたエラーが残り続けてはいけない。"""
        merged = bambu.merge_report(
            {"hms": [{"attr": 1, "code": 2}]}, {"hms": []}
        )

        assert merged["hms"] == []


class TestSignificantView(unittest.TestCase):
    def test_ignores_wifi_signal_and_sequence(self):
        a = bambu.significant_view({"gcode_state": "IDLE", "wifi_signal": "-50dBm", "sequence_id": "1"})
        b = bambu.significant_view({"gcode_state": "IDLE", "wifi_signal": "-60dBm", "sequence_id": "9"})

        assert a == b

    def test_rounds_temperatures(self):
        a = bambu.significant_view({"nozzle_temper": 200.2})
        b = bambu.significant_view({"nozzle_temper": 200.4})
        c = bambu.significant_view({"nozzle_temper": 202.0})

        assert a == b
        assert a != c

    def test_state_and_progress_changes_count(self):
        base = {"gcode_state": "RUNNING", "mc_percent": 10}

        assert bambu.significant_view(base) != bambu.significant_view({**base, "mc_percent": 11})
        assert bambu.significant_view(base) != bambu.significant_view({**base, "gcode_state": "PAUSE"})


class TestBackoff(unittest.TestCase):
    def test_grows_and_caps(self):
        delays = [bambu.backoff_delay(n, rng=lambda: 0.5) for n in range(10)]

        assert delays[0] == _approx(bambu.BACKOFF_BASE)
        assert delays == sorted(delays)
        assert max(delays) == _approx(bambu.BACKOFF_MAX)

    def test_jitter_stays_within_twenty_percent(self):
        low = bambu.backoff_delay(3, rng=lambda: 0.0)
        high = bambu.backoff_delay(3, rng=lambda: 1.0)
        base = bambu.BACKOFF_BASE * 2**3

        assert low == _approx(base * 0.8)
        assert high == _approx(base * 1.2)

    def test_negative_attempt_is_treated_as_zero(self):
        assert bambu.backoff_delay(-3, rng=lambda: 0.5) == _approx(bambu.BACKOFF_BASE)


class TestMaskingFormatter(unittest.TestCase):
    def _format(self, secrets, message, *args, exc_info=None):
        formatter = bambu.MaskingFormatter(secrets, "%(message)s")
        record = logging.LogRecord("t", logging.INFO, __file__, 1, message, args, exc_info)
        return formatter.format(record)

    def test_masks_serial_and_access_code_in_message(self):
        out = self._format(["01P00A123456789", "12345678"], "topic device/01P00A123456789/report code=%s", "12345678")

        assert "01P00A123456789" not in out
        assert "12345678" not in out
        assert "***" in out

    def test_masks_values_in_tracebacks(self):
        try:
            raise RuntimeError("bad code 12345678")
        except RuntimeError:
            import sys

            out = self._format(["12345678"], "failed", exc_info=sys.exc_info())

        assert "12345678" not in out
        assert "RuntimeError" in out

    def test_short_values_are_not_masked(self):
        """空や極端に短い値を伏せると、無関係な文字列まで潰れる。"""
        assert self._format(["", "ab"], "about") == "about"


class TestBambuMonitor(unittest.TestCase):
    def test_requires_full_report_before_connected(self):
        monitor = bambu.BambuMonitor()
        monitor.new_session()

        monitor.handle_message(_message(bed_temper=20.0, wifi_signal="-40dBm"))
        assert monitor.snapshot(True)["connected"] is False

        monitor.handle_message(_message(**_full_report()))
        payload = monitor.snapshot(True)
        assert payload["connected"] is True
        assert payload["report"]["gcode_state"] == "IDLE"

    def test_reconnect_waits_for_a_new_full_report(self):
        monitor = bambu.BambuMonitor()
        monitor.handle_message(_message(**_full_report()))
        assert monitor.snapshot(True)["connected"] is True

        monitor.new_session()

        assert monitor.snapshot(True)["connected"] is False

    def test_disconnected_payload_omits_report(self):
        monitor = bambu.BambuMonitor()
        monitor.handle_message(_message(**_full_report()))

        payload = monitor.snapshot(False)

        assert payload["connected"] is False
        assert "report" not in payload

    def test_diffs_are_merged_into_full_state(self):
        monitor = bambu.BambuMonitor()
        monitor.handle_message(_message(**_full_report(mc_percent=10)))
        monitor.handle_message(_message(mc_percent=11))

        report = monitor.snapshot(True)["report"]

        assert report["mc_percent"] == 11
        assert report["gcode_state"] == "IDLE"

    def test_has_change_only_for_significant_changes(self):
        monitor = bambu.BambuMonitor()
        monitor.handle_message(_message(**_full_report()))
        assert monitor.has_change() is True
        monitor.mark_sent()
        assert monitor.has_change() is False

        monitor.handle_message(_message(wifi_signal="-70dBm", sequence_id="5"))
        assert monitor.has_change() is False

        monitor.handle_message(_message(gcode_state="RUNNING"))
        assert monitor.has_change() is True

    def test_ignores_non_status_commands_and_other_top_level_keys(self):
        monitor = bambu.BambuMonitor()
        with self.assertLogs("bambu_collector", "WARNING") as logs:
            assert monitor.handle_message(json.dumps({"print": {"command": "gcode_line", "x": 1}}).encode()) is False
            assert monitor.handle_message(json.dumps({"info": {"command": "get_version"}}).encode()) is False

        assert monitor.report == {}
        assert any("print 以外の種別" in line for line in logs.output)

    def test_bad_json_is_ignored(self):
        assert bambu.BambuMonitor().handle_message(b"not json") is False
        assert bambu.BambuMonitor().handle_message(b"[1, 2]") is False

    def test_warns_once_on_new_keys(self):
        monitor = bambu.BambuMonitor()
        with self.assertLogs("bambu_collector", "WARNING") as logs:
            monitor.handle_message(_message(brand_new_field=1))
            monitor.handle_message(_message(brand_new_field=2))

        assert len([line for line in logs.output if "brand_new_field" in line]) == 1

    def test_warns_when_expected_keys_are_missing_from_full_report(self):
        report = _full_report()
        del report["mc_percent"]
        monitor = bambu.BambuMonitor()
        with self.assertLogs("bambu_collector", "WARNING") as logs:
            monitor.handle_message(_message(**report))

        assert any("mc_percent" in line and "想定している項目" in line for line in logs.output)


class TestPayloadAndMessages(unittest.TestCase):
    def test_pushall_is_the_only_request_and_is_not_a_control_command(self):
        message = json.loads(bambu.pushall_message())

        assert list(message) == ["pushing"]
        assert message["pushing"]["command"] == "pushall"

    def test_build_payload_formats_jst_timestamp(self):
        moment = datetime.datetime(2026, 9, 21, 3, 0, 0, tzinfo=datetime.timezone.utc)
        payload = bambu.build_payload(True, {"a": 1}, moment)

        assert payload["last_message_at"] == "2026-09-21T12:00:00+09:00"

    def test_expected_keys_match_app(self):
        source = (pathlib.Path(__file__).resolve().parents[1] / "src/lib/printer/state.ts").read_text(encoding="utf-8")
        block = re.search(r"EXPECTED_KEYS = \[(.*?)\];", source, re.S).group(1)

        assert list(bambu.EXPECTED_KEYS) == re.findall(r'"([a-z_]+)"', block)


class TestConfigAndErrors(unittest.TestCase):
    ENV = {
        "BAMBU_HOST": "192.0.2.50",
        "BAMBU_SERIAL": "SERIAL0001",
        "BAMBU_ACCESS_CODE": "12345678",
        "PRINTER_INGEST_TOKEN": "dummy-token",
    }

    def test_load_config_requires_connection_settings(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            with self.assertRaisesRegex(bambu.ConfigError, "BAMBU_HOST"):
                bambu.load_config()

    def test_load_config_requires_token_unless_dry_run(self):
        env = {key: value for key, value in self.ENV.items() if key != "PRINTER_INGEST_TOKEN"}
        with mock.patch.dict(os.environ, env, clear=True):
            with self.assertRaisesRegex(bambu.ConfigError, "PRINTER_INGEST_TOKEN"):
                bambu.load_config()
            assert bambu.load_config(dry_run=True)["token"] == ""

    def test_load_config_reads_values(self):
        with mock.patch.dict(os.environ, self.ENV, clear=True):
            config = bambu.load_config()

        assert config["host"] == "192.0.2.50"
        assert config["api_url"] == bambu.DEFAULT_API_URL

    def test_every_secret_is_masked_including_the_host(self):
        with mock.patch.dict(os.environ, self.ENV, clear=True):
            config = bambu.load_config()
        text = "192.0.2.50 SERIAL0001 12345678 dummy-token"

        assert bambu.mask_secrets(text, bambu.secret_values(config)) == "*** *** *** ***"

    def test_token_is_sent_as_bearer(self):
        with mock.patch("urllib.request.urlopen") as urlopen:
            urlopen.return_value.__enter__.return_value.read.return_value = b"{}"
            bambu.post_payload("http://localhost/x", "dummy-token", {"connected": False})

        assert urlopen.call_args[0][0].get_header("Authorization") == "Bearer dummy-token"

    def test_env_file_parser(self):
        with tempfile.TemporaryDirectory() as directory:
            env = pathlib.Path(directory) / ".env"
            env.write_text('# c\nBAMBU_HOST=192.0.2.4\nexport BAMBU_SERIAL="S1"\n', encoding="utf-8")

            assert bambu.load_env_file(str(env)) == {"BAMBU_HOST": "192.0.2.4", "BAMBU_SERIAL": "S1"}

    def test_classify_connect_errors(self):
        assert "証明書" in bambu.classify_connect_error(ssl.SSLCertVerificationError())
        assert "TLS" in bambu.classify_connect_error(ssl.SSLError())
        assert "電源" in bambu.classify_connect_error(TimeoutError())
        assert "電源" in bambu.classify_connect_error(OSError("unreachable"))

    def test_refused_connection_points_at_access_code(self):
        message = bambu.describe_failure("disconnected", None, "Not authorized")

        assert "アクセスコード" in message

    def test_module_imports_without_paho(self):
        """paho-mqtt が無い環境（バックエンドのテスト環境）でも import できる。"""
        assert hasattr(bambu, "Session")

    def test_tls_context_verifies_certificate_but_not_hostname(self):
        context = bambu.build_tls_context(_self_signed_pem())

        assert context.verify_mode == ssl.CERT_REQUIRED
        assert context.check_hostname is False


class TestPinnedCertificate(unittest.TestCase):
    def test_first_certificate_is_saved_and_kept(self):
        with tempfile.TemporaryDirectory() as directory:
            with mock.patch.object(bambu, "fetch_printer_certificate", side_effect=["first", "second"]) as fetch:
                assert bambu.pinned_certificate("192.0.2.50", directory=directory) == "first"
                assert bambu.pinned_certificate("192.0.2.50", directory=directory) == "first"

        assert fetch.call_count == 1

    def test_empty_saved_file_is_refused(self):
        with tempfile.TemporaryDirectory() as directory:
            (pathlib.Path(directory) / f"printer-cert-{bambu.MQTT_PORT}.pem").write_text("", encoding="ascii")

            with self.assertRaises(ssl.SSLCertVerificationError):
                bambu.pinned_certificate("192.0.2.50", directory=directory)

    def test_refuses_to_connect_to_another_certificate(self):
        with tempfile.TemporaryDirectory() as directory:
            saved_key, saved_cert = _self_signed_files(directory, "saved")
            other_key, other_cert = _self_signed_files(directory, "other")
            context = bambu.build_tls_context(pathlib.Path(saved_cert).read_text(encoding="ascii"))

            _handshake(context, saved_cert, saved_key)
            with self.assertRaises(ssl.SSLCertVerificationError):
                _handshake(context, other_cert, other_key)


class TestPinFtpsCertificate(unittest.TestCase):
    def test_both_certificates_are_pinned_before_connecting(self):
        """3mf を読むまで待たず、MQTT に繋ぐ前に2つのポートを固定する。"""
        config = {"host": "192.0.2.50", "serial": "SERIAL0001", "access_code": "12345678"}
        session = bambu.Session(config, bambu.BambuMonitor(), mock.Mock(), threading.Event())
        with mock.patch.object(bambu, "mqtt") as mqtt, mock.patch.object(bambu, "build_tls_context"):
            with mock.patch.object(bambu, "pinned_certificate") as pinned:
                mqtt.Client.return_value.connect.side_effect = OSError("stop here")
                with self.assertRaises(OSError):
                    session.run()

        assert [call.args[1:2] or (bambu.MQTT_PORT,) for call in pinned.call_args_list] == [
            (bambu.MQTT_PORT,),
            (bambu.FTPS_PORT,),
        ]

    def test_saves_the_ftps_certificate(self):
        with tempfile.TemporaryDirectory() as directory:
            with mock.patch.object(bambu, "fetch_printer_certificate", return_value="ftps"):
                bambu.pin_ftps_certificate("192.0.2.50", directory=directory)

            saved = pathlib.Path(directory) / f"printer-cert-{bambu.FTPS_PORT}.pem"
            assert saved.read_text(encoding="ascii") == "ftps"

    def test_failure_does_not_stop_the_collector(self):
        with tempfile.TemporaryDirectory() as directory:
            with mock.patch.object(bambu, "fetch_printer_certificate", side_effect=ConnectionRefusedError()):
                with self.assertLogs("bambu_collector", "WARNING"):
                    bambu.pin_ftps_certificate("192.0.2.50", directory=directory)

            assert os.listdir(directory) == []


def _handshake(client_context, cert, key):
    """ソケットを使わず、メモリ上で TLS のハンドシェイクをする。"""
    server_context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    server_context.load_cert_chain(cert, key)
    to_client, to_server = ssl.MemoryBIO(), ssl.MemoryBIO()
    client = client_context.wrap_bio(to_client, to_server)
    server = server_context.wrap_bio(to_server, to_client, server_side=True)
    pending = [client, server]
    for _ in range(10):
        for side in list(pending):
            try:
                side.do_handshake()
                pending.remove(side)
            except ssl.SSLWantReadError:
                pass
        if not pending:
            return
    raise AssertionError("ハンドシェイクが終わりません")


def _self_signed_files(directory, name):
    key, cert = os.path.join(directory, f"{name}-key.pem"), os.path.join(directory, f"{name}-cert.pem")
    subprocess.run(
        ["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
         "-subj", "/CN=test", "-keyout", key, "-out", cert],
        check=True, capture_output=True,
    )
    return key, cert


def _self_signed_pem() -> str:
    with tempfile.TemporaryDirectory() as directory:
        _, cert = _self_signed_files(directory, "test")
        return pathlib.Path(cert).read_text(encoding="ascii")


class TestPushallInterval(unittest.TestCase):
    def test_first_request_is_allowed(self):
        assert bambu.BambuMonitor().pushall_allowed() is True

    def test_reconnect_within_minimum_interval_is_not_allowed(self):
        """再接続が連発しても、5分未満の間隔では pushall を要求しない。"""
        clock = [1000.0]
        monitor = bambu.BambuMonitor(now=lambda: clock[0])
        monitor.mark_pushall()

        clock[0] += bambu.PUSHALL_MIN_INTERVAL - 1
        assert monitor.pushall_allowed() is False

        clock[0] += 1
        assert monitor.pushall_allowed() is True

    def test_interval_is_kept_across_restarts(self):
        with tempfile.TemporaryDirectory() as directory:
            path = os.path.join(directory, "state", "last-pushall")
            clock = [1000.0]
            bambu.BambuMonitor(now=lambda: clock[0], pushall_file=path).mark_pushall()

            clock[0] += 10
            assert bambu.BambuMonitor(now=lambda: clock[0], pushall_file=path).pushall_allowed() is False
            clock[0] += bambu.PUSHALL_MIN_INTERVAL
            assert bambu.BambuMonitor(now=lambda: clock[0], pushall_file=path).pushall_allowed() is True

    def test_minimum_interval_is_at_least_five_minutes(self):
        assert bambu.PUSHALL_MIN_INTERVAL >= 300
        assert bambu.PUSHALL_INTERVAL >= bambu.PUSHALL_MIN_INTERVAL


# --- 3mf から読む造形の使用量-----------------------------------------------

# 実機（A1 mini）の 3mf の `Metadata/slice_info.config`。`error_code =` の前の空白も実物のまま
SLICE_INFO = """<?xml version="1.0" encoding="UTF-8"?>
<config>
  <header>
    <header_item key="X-BBL-Client-Type" value="slicer"/>
  </header>
  <plate>
    <metadata key="index" value="1"/>
    <metadata key="weight" value="24.41"/>
    <object identify_id="78" name="ボディ1" skipped="false" />
    <filament id="1" tray_info_idx="GFL99" type="PLA" color="#BCBCBC" used_m="8.18" used_g="24.41" group_id="0" nozzle_diameter="0.40" volume_type="Standard" used_for_object="true" used_for_support="false"/>
    <warning msg="bed_temperature_too_high_than_filament" level="3" error_code ="1000C001"  />
  </plate>
</config>
"""


def _make_3mf(slice_info=SLICE_INFO):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("Metadata/plate_1.json", "{}")
        if slice_info is not None:
            archive.writestr("Metadata/slice_info.config", slice_info)
    return buffer.getvalue()


class TestSliceInfo(unittest.TestCase):
    def test_reads_used_grams_per_filament(self):
        assert bambu.parse_slice_info(SLICE_INFO) == [
            {"id": 1, "type": "PLA", "color": "#BCBCBC", "used_g": 24.41}
        ]

    def test_reads_it_out_of_the_3mf_archive(self):
        assert bambu.read_filaments_from_3mf(_make_3mf())[0]["used_g"] == 24.41

    def test_several_filaments_are_all_returned(self):
        xml = SLICE_INFO.replace(
            "</plate>", '<filament id="2" type="PETG" color="#FF0000" used_g="3.5"/></plate>'
        )

        assert [item["used_g"] for item in bambu.parse_slice_info(xml)] == [24.41, 3.5]

    def test_several_plates_cannot_be_told_apart(self):
        xml = SLICE_INFO.replace("</config>", SLICE_INFO.split("<config>")[1])

        assert bambu.parse_slice_info(xml) is None

    def test_unusable_content_returns_none(self):
        for text in [
            "not xml",
            "<config><plate></plate></config>",
            '<config><plate><filament id="1" used_g="0"/></plate></config>',
            '<config><plate><filament id="1" used_g="abc"/></plate></config>',
            '<config><plate><filament id="1" used_g="nan"/></plate></config>',
        ]:
            with self.subTest(text=text):
                assert bambu.parse_slice_info(text) is None

    def test_broken_or_incomplete_archives_return_none(self):
        assert bambu.read_filaments_from_3mf(b"not a zip") is None
        assert bambu.read_filaments_from_3mf(_make_3mf(slice_info=None)) is None


class TestThreemfPaths(unittest.TestCase):
    def test_cache_first_then_root_with_both_naming_styles(self):
        assert bambu.threemf_paths("50x110 ケース.3mf") == [
            "/cache/50x110 ケース.3mf",
            "/cache/50x110 ケース.gcode.3mf",
            "/50x110 ケース.3mf",
            "/50x110 ケース.gcode.3mf",
        ]

    def test_name_without_extension_tries_both_extensions(self):
        assert "/箸立て.gcode.3mf" in bambu.threemf_paths("箸立て")
        assert "/cache/箸立て.3mf" in bambu.threemf_paths("箸立て")

    def test_names_that_are_not_plain_file_names_are_refused(self):
        """プリンターから届いた文字列を、そのままFTPのコマンドへ入れない。"""
        for name in ["", ".hidden.3mf", "../etc/passwd", "a/b.3mf", "a\\b.3mf", "a\r\nDELE x", "a\x00b"]:
            with self.subTest(name=name):
                assert bambu.threemf_paths(name) == []


class TestJobTracking(unittest.TestCase):
    FILAMENTS = [{"id": 1, "type": "PLA", "color": "#BCBCBC", "used_g": 24.41}]

    def _monitor(self):
        clock = {"now": 1000.0}
        monitor = bambu.BambuMonitor(now=lambda: clock["now"])
        monitor.clock = clock
        return monitor

    def _running(self, monitor, name="benchy", **fields):
        monitor.handle_message(
            _message(**_full_report(gcode_state="RUNNING", subtask_name=name, **fields))
        )

    def test_starting_a_job_asks_for_its_3mf_once(self):
        monitor = self._monitor()
        self._running(monitor)

        request = monitor.take_fetch_request()

        assert request["name"] == "benchy"
        assert request["key"].startswith("benchy@")
        assert monitor.take_fetch_request() is None  # 読み込み中は重ねて頼まない

    def test_idle_printer_asks_for_nothing(self):
        monitor = self._monitor()
        monitor.handle_message(_message(**_full_report()))

        assert monitor.take_fetch_request() is None

    def test_a_job_without_a_name_yet_is_not_started(self):
        """接続直後の差分には状態だけが来て、名前が無いことがある。"""
        monitor = self._monitor()
        monitor.handle_message(_message(**_full_report(gcode_state="RUNNING", subtask_name="")))

        assert monitor.take_fetch_request() is None

    def test_result_is_sent_with_the_payload(self):
        monitor = self._monitor()
        self._running(monitor)
        request = monitor.take_fetch_request()

        assert monitor.finish_fetch(request["key"], self.FILAMENTS) is True

        assert monitor.snapshot(True)["job_filament"] == {
            "job_key": request["key"],
            "name": "benchy",
            "filaments": self.FILAMENTS,
        }
        assert monitor.take_fetch_request() is None  # 読めたら取りに行かない

    def test_payload_omits_it_until_read(self):
        monitor = self._monitor()
        self._running(monitor)

        assert "job_filament" not in monitor.snapshot(True)

    def test_a_new_result_counts_as_a_change_to_send(self):
        monitor = self._monitor()
        self._running(monitor)
        monitor.mark_sent()
        assert monitor.has_change() is False

        monitor.finish_fetch(monitor.take_fetch_request()["key"], self.FILAMENTS)

        assert monitor.has_change() is True
        monitor.mark_sent()
        assert monitor.has_change() is False

    def test_result_survives_the_end_of_the_print(self):
        """完了の瞬間に sekiso へ渡すのに要るので、造形が終わっても消さない。"""
        monitor = self._monitor()
        self._running(monitor)
        monitor.finish_fetch(monitor.take_fetch_request()["key"], self.FILAMENTS)

        monitor.handle_message(
            _message(**_full_report(gcode_state="FINISH", subtask_name="benchy"))
        )

        assert monitor.snapshot(True)["job_filament"]["name"] == "benchy"

    def test_next_job_starts_over_even_with_the_same_file(self):
        monitor = self._monitor()
        self._running(monitor)
        first = monitor.take_fetch_request()
        monitor.finish_fetch(first["key"], self.FILAMENTS)
        monitor.handle_message(
            _message(**_full_report(gcode_state="FINISH", subtask_name="benchy"))
        )
        monitor.clock["now"] += 3600

        self._running(monitor)
        second = monitor.take_fetch_request()

        assert second is not None
        assert "job_filament" not in monitor.snapshot(True)
        assert monitor.finish_fetch(first["key"], self.FILAMENTS) is False  # 古い結果は捨てる

    def test_failures_are_retried_with_a_pause_then_given_up(self):
        monitor = self._monitor()
        self._running(monitor)

        for delay in bambu.FETCH_RETRY_DELAYS:
            request = monitor.take_fetch_request()
            assert request is not None
            assert monitor.finish_fetch(request["key"], None) is False
            assert monitor.take_fetch_request() is None  # 間隔が空くまで待つ
            monitor.clock["now"] += delay
        request = monitor.take_fetch_request()
        with self.assertLogs("bambu_collector", logging.WARNING) as logs:
            monitor.finish_fetch(request["key"], None)

        monitor.clock["now"] += 10_000
        assert monitor.take_fetch_request() is None
        assert any("自動では引かれません" in line for line in logs.output)


def _sliced(model="N1", material="PLA"):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("Metadata/plate_1.gcode", "; sample")
        archive.writestr(
            "Metadata/slice_info.config",
            f'<config><plate><metadata key="printer_model_id" value="{model}"/>'
            f'<filament id="1" type="{material}" color="#FFFFFF" used_g="3.2"/></plate></config>',
        )
    return buffer.getvalue()


class _Api:
    def __init__(self, data, go=True, on_go=None):
        self.data, self.go, self.on_go = data, go, on_go
        self.calls = []

    def download(self, _command_id):
        return self.data

    def post(self, path, body):
        self.calls.append((path, body))
        if path.endswith("/go"):
            if self.on_go:
                self.on_go()
            return {"ok": self.go}
        return {"status": "ok"}

    def results(self):
        return [body["result"] for path, body in self.calls if path.endswith("/result")]


class _Link:
    def __init__(self, monitor, response="success", ok=True):
        self.monitor, self.response, self.ok = monitor, response, ok
        self.sent = []

    def connected(self):
        return True

    def publish(self, payload):
        self.sent.append(payload["print"]["command"])
        if self.ok and self.response:
            self.monitor.handle_message(
                json.dumps({"print": {"command": payload["print"]["command"], "result": self.response}}).encode()
            )
        return self.ok


class CommandRunnerTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.monitor = bambu.BambuMonitor()
        self.monitor.handle_message(_message(**_full_report()))
        self.uploads = []
        self.now = 0.0
        self.data = _sliced()

    def command(self, **overrides):
        return {
            "id": 1, "kind": "start", "job_name": "sample", "expires_in": 120, "material": "PLA",
            "size": len(self.data), "md5": bambu.hashlib.md5(self.data).hexdigest(), **overrides,
        }

    def run_command(self, command, api=None, link=None, upload=None, poll=False):
        api = api or _Api(self.data)
        link = link or _Link(self.monitor)
        runner = bambu.CommandRunner(
            {"host": "printer", "access_code": "code"}, self.monitor, link, api, threading.Event(),
            handled_file=os.path.join(self.directory.name, "handled"),
            upload=upload or (lambda _h, _a, name, _d: self.uploads.append(name)),
            clock=lambda: self.now, settle=0,
        )
        if poll:
            runner.poll()
        else:
            runner.handle(command, self.now)
        return api, link

    def test_starts_once_even_if_the_same_command_comes_again(self):
        api, link = self.run_command(self.command())
        self.assertEqual(self.uploads, ["sample.gcode.3mf"])
        self.assertEqual(link.sent, ["project_file"])
        self.assertEqual(api.results(), ["sent"])
        _, again = self.run_command(self.command(), link=link)
        self.assertEqual(again.sent, ["project_file"])

    def test_does_not_start_after_expiry_during_upload(self):
        def slow(*_args):
            self.now = 121.0

        api, link = self.run_command(self.command(), upload=slow)
        self.assertEqual(link.sent, [])
        self.assertEqual(api.results(), ["failed"])

    def test_does_not_start_when_the_server_refuses(self):
        api, link = self.run_command(self.command(), api=_Api(self.data, go=False))
        self.assertEqual(link.sent, [])
        self.assertEqual(api.results(), [])

    def test_does_not_start_when_the_printer_became_busy(self):
        busy = lambda: self.monitor.handle_message(_message(gcode_state="RUNNING"))
        api, link = self.run_command(self.command(), api=_Api(self.data, on_go=busy))
        self.assertEqual(link.sent, [])
        self.assertEqual(api.results(), ["failed"])

    def test_rejects_changed_contents_and_other_machines(self):
        api, link = self.run_command(self.command(md5="0" * 32))
        self.data = _sliced(model="N2S")
        other, _ = self.run_command(self.command(id=2), link=link)
        self.assertEqual(link.sent, [])
        self.assertEqual(self.uploads, [])
        self.assertEqual(api.results() + other.results(), ["failed", "failed"])

    def test_reports_unknown_when_publish_fails(self):
        api, _ = self.run_command(self.command(), link=_Link(self.monitor, ok=False))
        self.assertEqual(api.results(), ["unknown"])

    def printing(self, state="RUNNING", percent=50):
        self.monitor.handle_message(_message(gcode_state=state, subtask_name="sample", mc_percent=percent))
        return self.monitor.snapshot(True).get("print_key")

    def test_stops_only_the_instructed_print(self):
        first = self.printing()
        self.assertTrue(first)
        self.assertEqual(self.printing("PAUSE", 60), first)
        # 指示を待つあいだに終わり、同じ名前の次の印刷が始まった
        self.assertIsNone(self.printing("FINISH", 100))
        second = self.printing("PREPARE", 100)
        self.assertNotEqual(second, first)
        api, link = self.run_command(self.command(kind="stop", print_key=first))
        self.assertEqual(link.sent, [])
        self.assertEqual(api.results(), ["failed"])
        # 準備中に残っていた進捗から戻っても、同じ印刷
        self.assertEqual(self.printing("RUNNING", 0), second)
        _, link = self.run_command(self.command(id=2, kind="stop", print_key=second))
        self.assertEqual(link.sent, ["stop"])

    def test_does_not_stop_the_next_print_after_missing_the_end(self):
        first = self.printing(percent=90)
        self.monitor.new_session()
        # 全状態を受け取り直すまでは、古い状態で判断しない
        _, link = self.run_command(self.command(kind="stop", print_key=first))
        self.assertEqual(link.sent, [])
        self.monitor.handle_message(
            _message(**_full_report(gcode_state="RUNNING", subtask_name="sample", mc_percent=3))
        )
        self.assertNotEqual(self.monitor.print_key, first)
        _, link = self.run_command(self.command(id=2, kind="stop", print_key=first))
        self.assertEqual(link.sent, [])

    def test_can_stop_the_same_print_after_reconnecting(self):
        key = self.printing(percent=40)
        self.monitor.new_session()
        self.monitor.handle_message(
            _message(**_full_report(gcode_state="RUNNING", subtask_name="sample", mc_percent=41))
        )
        _, link = self.run_command(self.command(kind="stop", print_key=key))
        self.assertEqual(link.sent, ["stop"])

    def test_reports_unknown_when_the_printer_does_not_answer_a_stop(self):
        timeout, bambu.RESPONSE_TIMEOUT = bambu.RESPONSE_TIMEOUT, 0.01
        self.addCleanup(setattr, bambu, "RESPONSE_TIMEOUT", timeout)
        silent = _Link(self.monitor, response=None)
        # 開始は、印刷が始まったかをサーバーが確かめる
        started, _ = self.run_command(self.command(), link=silent)
        self.assertEqual(started.results(), ["sent"])
        key = self.printing()
        stopped, _ = self.run_command(self.command(id=2, kind="stop", print_key=key), link=silent)
        self.assertEqual(silent.sent, ["project_file", "stop"])
        self.assertEqual(stopped.results(), ["unknown"])
        answered, _ = self.run_command(self.command(id=3, kind="stop", print_key=key))
        self.assertEqual(answered.results(), ["sent"])

    def reconnect(self, state, percent, gap=5.0):
        """`gap` 秒切れたあと、同じ名前の印刷の全状態を受け取る。"""
        self.monitor.new_session()
        lost_at = self.monitor.last_message_at.timestamp()
        self.monitor._now = lambda: lost_at + gap
        # 全状態より先に差分だけが届いても、同じ印刷だと決めない
        self.monitor.handle_message(_message(nozzle_temper=200))
        self.monitor.handle_message(
            _message(**_full_report(gcode_state=state, subtask_name="sample", mc_percent=percent))
        )
        return self.monitor.print_key

    def test_print_key_changes_unless_the_same_print_is_confirmed_after_reconnecting(self):
        for state, percent, gap, same in [
            ("RUNNING", 50, 5, True),
            ("PAUSE", 51, 60, True),
            ("RUNNING", 60, 61, False),  # 長く切れていた
            ("RUNNING", 49, 5, False),  # 進捗が戻った
            ("PREPARE", 50, 5, False),  # 次の印刷の準備中かもしれない
        ]:
            with self.subTest(state=state, percent=percent, gap=gap):
                self.monitor = bambu.BambuMonitor()
                self.monitor.handle_message(_message(**_full_report()))
                before = self.printing(percent=50)
                after = self.reconnect(state, percent, gap)
                self.assertTrue(after)
                self.assertEqual(after == before, same)
                # 確かめたあとは、同じ印刷の続きで変わらない
                self.assertEqual(self.printing(percent=70), after)

    def test_does_not_stop_the_next_print_preparing_after_reconnecting(self):
        key = self.printing(percent=90)
        self.reconnect("PREPARE", 90)
        api, link = self.run_command(self.command(kind="stop", print_key=key))
        self.assertEqual(link.sent, [])
        self.assertEqual(api.results(), ["failed"])

    def test_expiry_counts_the_time_spent_receiving_the_command(self):
        key = self.printing()
        for number, (delay, sent) in enumerate([(1.0, ["stop"]), (5.0, [])], start=1):
            command = self.command(id=number, kind="stop", print_key=key, expires_in=2)
            api = _Api(self.data)
            post = api.post

            def slow(path, body):
                if path == "/claim":
                    self.now += delay
                    return {"command": command}
                return post(path, body)

            api.post = slow
            _, link = self.run_command(command, api=api, poll=True)
            self.assertEqual(link.sent, sent)

    def test_does_not_stop_after_the_status_went_silent_while_connected(self):
        key = self.printing(percent=50)
        last = self.monitor.last_message_at.timestamp()
        self.monitor._now = lambda: last + 61
        api, link = self.run_command(self.command(kind="stop", print_key=key))
        self.assertEqual(link.sent, [])
        self.assertEqual(api.results(), ["failed"])
        # 受信が戻っても、途切れているあいだに次の印刷へ変わったかもしれないので、前の番号は使わない
        self.monitor.handle_message(_message(nozzle_temper=200))
        after = self.monitor.print_key
        self.assertNotEqual(after, key)
        _, link = self.run_command(self.command(id=2, kind="stop", print_key=key))
        self.assertEqual(link.sent, [])
        _, link = self.run_command(self.command(id=3, kind="stop", print_key=after))
        self.assertEqual(link.sent, ["stop"])

    def test_keeps_the_print_key_over_a_short_silence(self):
        key = self.printing(percent=50)
        last = self.monitor.last_message_at.timestamp()
        self.monitor._now = lambda: last + 60
        _, link = self.run_command(self.command(kind="stop", print_key=key))
        self.assertEqual(link.sent, ["stop"])
        self.assertEqual(self.printing(percent=51), key)

    def test_does_not_stop_without_a_print_key(self):
        self.printing()
        _, link = self.run_command(self.command(kind="stop"))
        self.assertEqual(link.sent, [])

    def test_app_job_uses_the_uploaded_usage_without_reading_the_sd_card(self):
        path = os.path.join(self.directory.name, "app-job.json")
        self.monitor = bambu.BambuMonitor(app_job_file=path)
        self.monitor.handle_message(_message(**_full_report()))
        self.run_command(self.command())
        self.monitor.handle_message(_message(gcode_state="RUNNING", subtask_name="sample"))
        self.assertEqual(self.monitor.job_filament["filaments"][0]["used_g"], 3.2)
        self.assertIsNone(self.monitor.take_fetch_request())
        # 再起動しても、同じ造形なら使える。終わったら捨てる
        restarted = bambu.BambuMonitor(app_job_file=path)
        restarted.handle_message(_message(gcode_state="RUNNING", subtask_name="sample"))
        self.assertIsNotNone(restarted.job_filament)
        restarted.handle_message(_message(gcode_state="FINISH"))
        self.assertFalse(os.path.exists(path))


if __name__ == "__main__":
    unittest.main()
