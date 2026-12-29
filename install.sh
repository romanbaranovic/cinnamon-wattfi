#!/bin/sh
# Installs the applet for the current user, no root needed
set -eu
cd "$(dirname "$0")"
UUID=wattfi@romanbaranovic
DATA=${XDG_DATA_HOME:-$HOME/.local/share}
mkdir -p "$DATA/cinnamon/applets"
rm -rf "$DATA/cinnamon/applets/$UUID"
cp -r "$UUID" "$DATA/cinnamon/applets/"
if command -v msgfmt >/dev/null; then
  for po in "$UUID"/po/*.po; do
    lang=$(basename "$po" .po)
    mkdir -p "$DATA/locale/$lang/LC_MESSAGES"
    msgfmt -o "$DATA/locale/$lang/LC_MESSAGES/$UUID.mo" "$po"
  done
fi
echo "Installed. Add WattFi in System Settings > Applets."
