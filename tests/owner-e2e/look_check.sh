#!/usr/bin/env bash
# look_check.sh - the walkthrough's last steps with --bundles local: after drive.mjs's look step,
# does the look the owner applied reach the zone's store, and the real game client?
#
#   look_check.sh <work> <zone host:port> <arena> <owner> <owner password file>
#
# Needs OWNER_E2E_BIN (oss-client in it) and OWNER_E2E_OSSC (an oss-client checkout, for
# assets/classic), as client_check.sh does. Prints "ok look-zone", "ok look-client" or FAIL lines.
#
# - look-zone: the arena's pack settings store for example.look-hud has look.team_colors and
#   look.banner as drive.json says the page applied them.
# - look-client: oss-client enters the arena, and the fixture pack (look-fixture/), which prints
#   what oss.look() resolves, logs those values and the banner variant's file. The client logs the
#   store's look. keys by name only, so the pack's own line is what shows the values.
set -euo pipefail
work=$1 zone=$2 arena=$3 owner=$4 owner_pw=$5
bin=${OWNER_E2E_BIN:?}
here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=client_check.sh
. "$here/client_check.sh"

want=$(python3 -c 'import json,sys; l=json.load(open(sys.argv[1])).get("look") or {}; print(l.get("team_colors",""), l.get("banner",""))' "$work/drive.json")
read -r colors banner <<<"$want"
if [ -z "${colors:-}" ] || [ -z "${banner:-}" ]; then
	echo "FAIL look-zone: drive.json has no look the page applied"
	exit 0
fi

store=$work/zone/data/packsettings/$arena/example%2elook-hud.settings
got=$(python3 - "$store" <<'EOF'
import re, sys
from pathlib import Path
p = Path(sys.argv[1])
if not p.is_file():
    print("no store"); sys.exit()
b = p.read_bytes()
def val(k):
    m = re.search(re.escape(k).encode() + rb"[\x00-\x1f]+([#0-9A-Za-z;_-]+)", b)
    return m.group(1).decode() if m else "-"
print(val("look.team_colors"), val("look.banner"))
EOF
)
if [ "$got" = "$colors $banner" ]; then
	echo "ok   look-zone: $arena's store for example.look-hud has look.team_colors = $colors, look.banner = $banner"
else
	echo "FAIL look-zone: $arena's store for example.look-hud has (team_colors banner) $got, the page applied $colors $banner ($store)"
fi

log=$work/look.client.log png=$work/look.client.png home=$work/client-home
if [ -n "$client_skip" ]; then
	echo "FAIL look-client: the real client can't run: $client_skip"
	exit 0
fi
mkdir -p "$home"
[ -f "$home/oss-client.ini" ] || : >"$home/oss-client.ini"
rm -f "$png"
HOME=$home XDG_CACHE_HOME=$home/cache XDG_CONFIG_HOME=$home/config RUST_LOG=info \
	"$client" --server "$zone" --name "$owner" --password "$(cat "$owner_pw")" --arena "$arena" \
	--ship 1 --mute --no-intro --config "$home/oss-client.ini" --assets-dir "$OWNER_E2E_OSSC/assets/classic" \
	--screenshot "$png" --screenshot-at 12 --quit-at 20 >"$log" 2>&1 || true
line=$(grep -o '\[example\.look-hud\] look [^:]*: .*' "$log" | tail -n 1 || true)
style=assets/banners/$banner/style.txt
if printf '%s\n' "$line" | grep -qF "team_colors=$colors banner=$banner style=$style"; then
	echo "ok   look-client: oss-client resolves team_colors = $colors, banner = $banner (it draws $style) ($png)"
elif [ -z "$line" ] && refused=$(sed -n 's/.*pack example\.look-hud \([0-9.]* is \)\{0,1\}inactive: //p' "$log" | head -n 1) \
	&& [ -n "$refused" ]; then
	echo "FAIL look-client: oss-client was refused the look fixture's pack: $refused ($log)"
elif [ -z "$line" ] && ! grep -Eq "pack (example\.look-hud [0-9.]+ downloaded|Look race HUD [0-9.]+ ready)" "$log"; then
	echo "FAIL look-client: oss-client never loaded the look fixture's pack. Known: an oss-bot or oss-client built before oss-client#516 offers pack script API 1, so the zone serves it none of the API 2 packs, its HUDs among them: build --bin from oss-client main ($log)"
elif [ -z "$line" ]; then
	echo "FAIL look-client: oss-client loaded the look fixture's pack, but it printed nothing ($log)"
else
	echo "FAIL look-client: oss-client resolves \"${line#*: }\", the page applied team_colors=$colors banner=$banner ($log)"
fi
