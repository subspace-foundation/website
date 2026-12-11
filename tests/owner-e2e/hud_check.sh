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
# With OWNER_E2E_BUNDLES=local (the walkthrough's --bundles local) it checks the real HUDs instead,
# each layout of Capture the flag's, Escort's and Hold the base's, from what oss-bot --draw-log
# says they draw (layout_check.py).
#
# Either way, each layout is then checked with the real game client too, as a player enters the
# arena: oss-bot has no login screen, and a layout that oss-bot got never reached oss-client, so
# every player saw Classic while this step passed (oss-client#374). oss-client logs the zone's
# settings each pack gets ("pack settings for pack_idx N: revision R, K key(s): feature.layout=…",
# from oss-client#374 on). The check fails unless that line names the layout just set. It needs
# oss-client in OWNER_E2E_BIN and a display; without them it says "SKIP real client", and the step
# isn't ok. Its screenshot is kept beside the logs (hud-<feature>-<layout>.client.png).
#
# Passwords come from files and reach the bot through OSS_BOT_PASSWORD, never the command line.
# oss-client takes one only as --password, so the walkthrough's scratch owner's shows in the
# process list while the client runs, as the test zone's are visible on this machine anyway.
set -euo pipefail
work=$1 zone=$2 arena=$3 owner=$4 owner_pw=$5 ops=$6 jar=$7
bin=${OWNER_E2E_BIN:?OWNER_E2E_BIN: the folder with oss-bot}
origin=${ops%%/api/*}

# client_check <feature> <layout>: the real client must get the layout just set (client_check.sh).
here=${here:-$(cd "$(dirname "$0")" && pwd)}
# shellcheck source=client_check.sh
. "$here/client_check.sh"

# With --bundles local the zone runs the HUDs this checkout builds, which read feature.layout, so
# the check runs the real ones, each layout, and reads what they draw from oss-bot --draw-log.
if [ "${OWNER_E2E_BUNDLES:-public}" = local ]; then
	here=$(cd "$(dirname "$0")" && pwd)
	mate=${OWNER_E2E_MATE:?OWNER_E2E_MATE: the second player} mate_pw=${OWNER_E2E_MATE_PW:?OWNER_E2E_MATE_PW: its password file}
	op() { # <op> <args json> <out>
		curl -s -b "$jar" -H "Origin: $origin" -H 'Content-Type: application/json' \
			-d "{\"op\":\"$1\",\"args\":$2}" "$ops" >"$3"
		python3 -c 'import json,sys; sys.exit(0 if "ok" in json.load(open(sys.argv[1])) else 1)' "$3" 2>/dev/null
	}
	# what features.json says of a feature: its version, its HUD pack and the HUD's layouts
	about() { python3 - "$work/dist/features/features.json" "$1" <<'EOF'
import json, sys
f = next(e for e in json.load(open(sys.argv[1]))["features"] if e["id"] == sys.argv[2])
layout = (f.get("pack_settings") or {}).get("layout") or {}
print(f["version"], f["pack"]["id"], " ".join(c["id"] if isinstance(c, dict) else c for c in layout.get("choices") or []))
EOF
	}
	# Each feature in turn in the owner's arena: Capture the flag as the wizard installed it, then
	# Escort and Hold the base with settings drawn on the same map, each in place of the last.
	features=(foundation.ctf foundation.escort foundation.hold-base)
	extra() {
		case $1 in
		foundation.escort) echo '"Route":"400,400;450,450;500,500","Checkpoints":"1","AttackerSpawns":"rect:380,380,390,390","DefenderSpawns":"rect:510,510,520,520"' ;;
		foundation.hold-base) echo '"Base":"rect:500,500,520,520"' ;;
		esac
	}
	bad=0 last=''
	for id in "${features[@]}"; do
		read -r version hud layouts <<<"$(about "$id")"
		if [ -z "$layouts" ]; then
			echo "FAIL hud $id: features.json gives its HUD no layouts"; bad=1; continue
		fi
		if [ "$id" != foundation.ctf ]; then
			if [ -n "$last" ] && ! op remove_arena_feature "{\"name\":\"$arena\",\"id\":\"$last\"}" "$work/hud-$last.remove.json"; then
				echo "     removing $last failed: $(head -c 400 "$work/hud-$last.remove.json")"
				bad=1
			fi
			if ! op install_arena_feature "{\"name\":\"$arena\",\"id\":\"$id\",\"version\":\"$version\",\"settings\":{$(extra "$id")}}" "$work/hud-$id.install.json"; then
				echo "FAIL hud $id: installing $version failed: $(head -c 400 "$work/hud-$id.install.json") ($work/hud-$id.install.json)"
				bad=1 last=''
				continue
			fi
		fi
		last=$id
		runs=()
		for layout in $layouts; do
			op set_arena_feature_settings "{\"name\":\"$arena\",\"id\":\"$id\",\"settings\":{\"layout\":\"$layout\"}}" "$work/hud-$id-$layout.set.json" \
				|| { echo "     $id layout $layout: the owner op failed ($work/hud-$id-$layout.set.json)"; bad=1; }
			# A second player in a ship, so the round starts: a classic HUD draws nothing until it has.
			OSS_BOT_PASSWORD=$(cat "$mate_pw") "$bin/oss-bot" --server "$zone" --name "$mate" --arena "$arena" --ship 2 \
				--no-extensions --duration 8 >"$work/hud-$id-$layout.mate.log" 2>&1 &
			mate_pid=$!
			sleep 1
			OSS_BOT_PASSWORD=$(cat "$owner_pw") "$bin/oss-bot" --server "$zone" --name "$owner" --arena "$arena" --ship 1 \
				--duration 6 --pack-cache "$work/game-packs" --draw-log "$work/hud-$id-$layout.jsonl" >"$work/hud-$id-$layout.log" 2>&1 || true
			wait "$mate_pid" 2>/dev/null || true
			runs+=("$layout=$work/hud-$id-$layout.jsonl")
			client_check "$id" "$layout" || bad=1
		done
		echo "     $id $version, its HUD $hud:"
		python3 "$here/layout_check.py" "$hud" "${runs[@]}" | sed 's/^ok   /     ok   /; s/^FAIL /     FAIL /' || bad=1
	done
	if [ "$bad" = 1 ]; then
		echo "FAIL hud: not every layout set from the Hub reaches its HUD and draws, in oss-bot and in the real client (lines above)"
		exit 1
	fi
	echo "ok   hud: each layout of the CTF, Escort and Hold the base HUDs set from the Hub reaches oss-bot and the real client, and draws its own HUD"
	exit 0
fi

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
	client_check foundation.ctf "$layout" || bad=1
done
if [ "$bad" = 1 ]; then
	echo "FAIL hud: the layout set on the Hub doesn't reach oss-bot and the real client in $arena (lines above)"
	exit 1
fi
echo "ok   hud: each layout set from the Hub reaches oss-bot and the real client as feature.layout"
