#!/bin/sh
# Tests the helper on made-up files, no root needed: sh tests/helper.test.sh
set -eu
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
sed "s#^SUPPLIES=.*#SUPPLIES=$T/sys#; s#^SAVED=.*#SAVED=$T/saved#; s/sleep 1/:/" "$(dirname "$0")/../helper/wattfi-limit" > "$T/helper"
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: '$2' instead of '$3'"; exit 1; fi; }
run() { sh "$T/helper" "$@" 2>/dev/null && echo 0 || echo $?; }
mkdir -p "$T/sys/AC"; echo Mains > "$T/sys/AC/type"
check "no battery" "$(run 80)" 1
mkdir "$T/sys/BAT0"; echo Battery > "$T/sys/BAT0/type"
echo 100 > "$T/sys/BAT0/charge_control_end_threshold"; echo 95 > "$T/sys/BAT0/charge_control_start_threshold"
check "limit set" "$(run 80) $(cat "$T/sys/BAT0/charge_control_end_threshold") $(cat "$T/sys/BAT0/charge_control_start_threshold") $(cat "$T/saved")" "0 80 75 80"
for bad in 49 101 1000 -5 80x '80;id' '' '8 0'; do check "refuses '$bad'" "$(run "$bad")" 2; done
check "unchanged" "$(cat "$T/sys/BAT0/charge_control_end_threshold")" 80
echo 100 > "$T/sys/BAT0/charge_control_end_threshold"
check "restore" "$(run restore) $(cat "$T/sys/BAT0/charge_control_end_threshold")" "0 80"
echo nonsense > "$T/saved"; check "damaged saved file" "$(run restore)" 1
