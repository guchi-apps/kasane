#!/usr/bin/env python3
"""本人のGoogleアカウントで1回だけ認証し、更新用トークンを slicer.env へ書く。

画面の無いマシン向けのコード入力の方式（device flow）。表示されたURLを手元の端末で開き、コードを入れる。
先に GOOGLE_OAUTH_CLIENT_ID と GOOGLE_OAUTH_CLIENT_SECRET を slicer.env へ書いておく。
"""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

from sekiso_slicer import DEFAULT_ENV_FILE, load_env_file

DEVICE_URL = "https://oauth2.googleapis.com/device/code"
TOKEN_URL = "https://oauth2.googleapis.com/token"
SCOPE = "https://www.googleapis.com/auth/drive.file"


def post(url: str, values: dict) -> dict:
    data = urllib.parse.urlencode(values).encode("utf-8")
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data=data), timeout=30) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        return json.loads(error.read().decode("utf-8"))


def write_value(path: str, key: str, value: str) -> None:
    try:
        with open(path, encoding="utf-8") as handle:
            lines = handle.read().splitlines()
    except FileNotFoundError:
        lines = []
    lines = [line for line in lines if not line.startswith(f"{key}=")] + [f"{key}={value}"]
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines) + "\n")


def main() -> int:
    path = os.path.expanduser(os.environ.get("SLICER_ENV_FILE", DEFAULT_ENV_FILE))
    load_env_file(path)
    client_id = os.environ.get("GOOGLE_OAUTH_CLIENT_ID")
    client_secret = os.environ.get("GOOGLE_OAUTH_CLIENT_SECRET")
    if not client_id or not client_secret:
        print(f"{path} に GOOGLE_OAUTH_CLIENT_ID と GOOGLE_OAUTH_CLIENT_SECRET を書いてください", file=sys.stderr)
        return 2
    code = post(DEVICE_URL, {"client_id": client_id, "scope": SCOPE})
    if "device_code" not in code:
        print(f"認証を始められませんでした: {code.get('error', '不明')}", file=sys.stderr)
        return 1
    print(f"手元の端末で {code['verification_url']} を開き、次のコードを入れてください: {code['user_code']}")
    interval = int(code.get("interval", 5))
    deadline = time.monotonic() + int(code.get("expires_in", 1800))
    while time.monotonic() < deadline:
        time.sleep(interval)
        result = post(TOKEN_URL, {
            "client_id": client_id, "client_secret": client_secret, "device_code": code["device_code"],
            "grant_type": "urn:ietf:params:oauth:grant-type:device_code",
        })
        if "refresh_token" in result:
            write_value(path, "GOOGLE_OAUTH_REFRESH_TOKEN", result["refresh_token"])
            print("認証できました。systemctl --user restart sekiso-slicer.service を実行してください")
            return 0
        if result.get("error") == "slow_down":
            interval += 5
        elif result.get("error") != "authorization_pending":
            print(f"認証できませんでした: {result.get('error', '不明')}", file=sys.stderr)
            return 1
    print("時間切れです。もう一度実行してください", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
