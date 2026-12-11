#!/usr/bin/env bash
# hud_check.sh - does the layout an owner picks reach the CTF HUD in game?
#
#   hud_check.sh <work> <zone host:port> <arena> <owner name> <owner pw file> <ops url> <cookie jar>
#
# For each of the CTF HUD's layouts it sets the arena's layout with the owner op the Hub's picker
# uses (set_arena_feature_settings). Then a bot enters the arena running a probe in place of the
# CTF HUD: a pack with the CTF HUD's pack id, so it gets the zone's settings for that pack, that
# draws 1, 2 or 3 calls for classic, minimal or big-score (and 5 for no layout), from
# oss.settings()["feature.layout"], as the CTF HUD 1.1.2 reads it. The bot logs only how many
# calls a pack draws (draft E2), so the probe makes the count the answer. A layout that reaches
# the client draws its own count, whatever the round is doing.
#
# Whether the real HUD reads that key is down to its version: 1.1.2 does (oss-client#358), and
# its unit tests check what each layout draws. The walkthrough reports which version the zone serves.
#
# Passwords come from files and reach the bot through OSS_BOT_PASSWORD, never the command line.
set -euo pipefail
work=$1 zone=$2 arena=$3 owner=$4 owner_pw=$5 ops=$6 jar=$7
bin=${OWNER_E2E_BIN:?OWNER_E2E_BIN: the folder with oss-bot}
origin=${ops%%/api/*}

probe=$work/hud-probe
mkdir -p "$probe/scripts"
cat >"$probe/scripts/main.lua" <<'EOF'
-- The owner walkthrough's probe: draws one call per step of the layout the zone picked.
local N = { classic = 1, minimal = 2, ['big-score'] = 3 }
function on_draw_hud(ui)
  local s = oss.settings()
  local n = N[s and s['feature.layout']] or 5
  for i = 1, n do ui.text(8, 8 + 12 * i, 'probe') end
end
EOF
sum=$( (command -v sha256sum >/dev/null && sha256sum "$probe/scripts/main.lua" || shasum -a 256 "$probe/scripts/main.lua") | cut -d' ' -f1)
cat >"$probe/manifest.toml" <<EOF
pack_id = "foundation.ctf-hud"
version = "9.9.9"
api_version = 2
name = "CTF HUD layout probe"
description = "The owner walkthrough's probe for the zone's feature.layout. Not for play."
authors = ["Open SubSpace contributors"]
license = "GPL-2.0-or-later"

[files]
"scripts/main.lua" = "$sum"
EOF

want=(1 2 3) layouts=(classic minimal big-score) bad=0
for i in 0 1 2; do
	layout=${layouts[$i]}
	curl -sf -b "$jar" -H "Origin: $origin" -H 'Content-Type: application/json' \
		-d "{\"op\":\"set_arena_feature_settings\",\"args\":{\"name\":\"$arena\",\"id\":\"foundation.ctf\",\"settings\":{\"layout\":\"$layout\"}}}" \
		"$ops" >"$work/hud-$layout.set.json" || { echo "FAIL hud: the owner op setting layout $layout failed"; exit 1; }
	log=$work/hud-$layout.log
	OSS_BOT_PASSWORD=$(cat "$owner_pw") RUST_LOG=debug "$bin/oss-bot" --server "$zone" --name "$owner" --arena "$arena" \
		--pack "$probe" --duration 4 >"$log" 2>&1 || true
	n=$(sed -n 's/.*pack foundation\.ctf-hud draws \([0-9]*\) call(s) on the Hud layer.*/\1/p' "$log" | tail -n 1)
	if [ "${n:-}" = "${want[$i]}" ]; then
		echo "     layout $layout: the client gets feature.layout = $layout"
	else
		echo "     layout $layout: the probe drew ${n:-nothing} (wanted ${want[$i]}; 5 is no layout) ($log)"
		bad=1
	fi
done
if [ "$bad" = 1 ]; then
	echo "FAIL hud: the layout set on the Hub doesn't reach the client in $arena"
	exit 1
fi
echo "ok   hud: each layout set from the Hub reaches the client as feature.layout"
