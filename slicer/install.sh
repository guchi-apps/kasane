#!/usr/bin/env bash
# Bambu Studio を ~/opt へ展開し、スライサーの常駐を登録する（DeskMini。sudo は使わない）。
# apt のパッケージは guchi-apps/subpc の setup.sh が入れる。
set -euo pipefail

VERSION=v02.09.02.65
ASSET=BambuStudio_ubuntu24.04-v02.09.02.65-20261208142859.AppImage
SHA256=7a94fed5e851157dd6ec18877a7657dd6d6407284c592736d3144555ed5bc04c
TARGET="$HOME/opt/bambu-studio-$VERSION"
SOURCE_DIR=$(cd "$(dirname "$0")" && pwd)

if [[ ! -x "$TARGET/bin/bambu-studio" ]]; then
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  curl -fL -o "$work/studio.AppImage" \
    "https://github.com/bambulab/BambuStudio/releases/download/$VERSION/$ASSET"
  echo "$SHA256  $work/studio.AppImage" | sha256sum -c -
  chmod +x "$work/studio.AppImage"
  (cd "$work" && ./studio.AppImage --appimage-extract >/dev/null)
  mkdir -p "$HOME/opt"
  mv "$work/squashfs-root" "$TARGET"
fi
ln -sfn "$TARGET" "$HOME/opt/bambu-studio"

# 足りないライブラリと道具を先に知らせる
missing=$(LD_LIBRARY_PATH="$TARGET/bin" ldd "$TARGET/bin/bambu-studio" | grep "not found" || true)
if [[ -n "$missing" ]]; then
  echo "不足しているライブラリがあります（guchi-apps/subpc の setup.sh で入れます）:" >&2
  echo "$missing" >&2
  exit 1
fi
command -v gmsh >/dev/null || { echo "gmsh がありません（STEPのスライスに要ります）" >&2; exit 1; }

mkdir -p "$HOME/.config/sekiso" "$HOME/.config/systemd/user"
if [[ ! -e "$HOME/.config/sekiso/slicer.env" ]]; then
  install -m 600 "$SOURCE_DIR/slicer.env.example" "$HOME/.config/sekiso/slicer.env"
fi
cp "$SOURCE_DIR/sekiso-slicer.service" "$HOME/.config/systemd/user/"
systemctl --user daemon-reload
echo "次に: ~/.config/sekiso/slicer.env へ値を入れ、python3 slicer/auth.py を実行してから"
echo "      systemctl --user enable --now sekiso-slicer.service"
