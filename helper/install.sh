#!/bin/sh
# Installs or removes the optional charge limit helper: sudo ./install.sh [remove]
set -eu
cd "$(dirname "$0")"
[ "$(id -u)" = 0 ] || { echo "Run it with sudo: sudo $0" >&2; exit 1; }
POLICY=io.github.romanbaranovic.wattfi.policy
case "${1:-install}" in
  install)
    install -o root -g root -m 755 wattfi-limit /usr/local/sbin/wattfi-limit
    install -o root -g root -m 644 "$POLICY" "/usr/share/polkit-1/actions/$POLICY"
    install -o root -g root -m 644 wattfi-limit.service /etc/systemd/system/wattfi-limit.service
    systemctl daemon-reload
    systemctl enable wattfi-limit.service
    echo "Done. The charge limit switch appears in the WattFi menu."
    ;;
  remove)
    [ ! -x /usr/local/sbin/wattfi-limit ] || /usr/local/sbin/wattfi-limit 100 || true
    systemctl disable wattfi-limit.service || true
    rm -f /usr/local/sbin/wattfi-limit "/usr/share/polkit-1/actions/$POLICY" \
      /etc/systemd/system/wattfi-limit.service /etc/wattfi-limit
    systemctl daemon-reload
    echo "Removed. The battery charges to 100 % again."
    ;;
  *) echo "Usage: sudo ./install.sh [remove]" >&2; exit 2 ;;
esac
