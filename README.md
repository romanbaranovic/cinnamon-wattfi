# WattFi

A battery applet for the Cinnamon desktop. It shows how many watts are flowing right now and can stop charging at 80 %, or any limit you choose, so the battery ages more slowly.

![WattFi in the panel with its menu open](screenshot.png)

In the panel:

- `↑ 57 W` the battery is charging
- `→ 23 W` plugged in, but the battery is not charging, for example at the limit
- `78 %` running on battery; the settings can show the power used (`↓ 9.5 W`) instead, or both

The menu shows the power going into the battery, the power from the charger and its maximum, what the computer uses, time left, temperature, remaining capacity and charge cycles. It is also a quick way to compare chargers and cables.

## What works on your laptop

WattFi reads the standard Linux `/sys/class/power_supply` files and hides anything your laptop does not report.

| | Needs |
|---|---|
| Battery power, time left | almost any laptop |
| Power from the charger, computer use while charging | a driver that reports the charger's power, such as `macsmc` on Macs |
| Charge limit | a driver with `charge_control_end_threshold` |

Tested on a MacBook Pro 15,1 (2019, T2) with Linux Mint 22.3, Cinnamon 6.6 and the t2linux kernel 7.4. Other laptops are only covered by automated tests with made-up values, so reports are welcome. To check for charge limit support:

```sh
ls /sys/class/power_supply/*/charge_control_end_threshold
```

## Install

```sh
git clone https://github.com/romanbaranovic/cinnamon-wattfi.git
cd cinnamon-wattfi
./install.sh
```

Then add WattFi in **System Settings > Applets**.

## Charge limit

Only root can change the limit, so this part is optional and installed separately:

```sh
sudo ./helper/install.sh
```

It installs:

- `/usr/local/sbin/wattfi-limit`, a short script that accepts only numbers from 50 to 100
- a polkit rule that lets the user sitting at the computer run that script without a password
- a systemd service that restores the limit after boot

If you already limit charging with TLP or a similar tool, use only one of them.

To remove it and charge to 100 % again: `sudo ./helper/install.sh remove`

## Tests

```sh
cjs tests/power.test.js
sh tests/helper.test.sh
```

## Credits

Inspired by [BatFi](https://github.com/rurza/BatFi) for macOS. WattFi is a separate project and shares no code with it.

If WattFi is good to your battery, you can [buy me a coffee](https://buymeacoffee.com/rombaran). ☕

MIT license.
