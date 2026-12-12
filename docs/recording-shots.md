# Recording a pack's clip

How `static/shots/name-fx.{mp4,webm,jpg}` and `name-fx-thumb.jpg` were recorded (website#281, from
Name Effects 1.4.1), so the next clip can be made the same way. The other recordings in
`static/shots/` predate this page; record any new one like this.

The clip is real game output. It is never drawn by hand and never scaled except by whole pixels:
640x360 game pixels, each one doubled, so 1280x720. It is recorded on a local zone on your own
machine, never on a public zone.

## What you need

- Rust (cargo), Python 3 and ffmpeg (with libx264 and libvpx-vp9).
- The three source trees side by side, at the revisions you mean to show. oss-client and oss-server
  both build against `../oss-core`:

```sh
WORK=$(mktemp -d)
for r in oss-core oss-server oss-client; do
  git clone --depth 1 https://github.com/subspace-foundation/$r "$WORK/$r"
done
(cd "$WORK/oss-server" && cargo build --release -p oss-server)
(cd "$WORK/oss-client" && cargo build --release -p oss-client)
SERVER="$WORK/oss-server/target/release/oss-server"
CLIENT="$WORK/oss-client/target/release/oss-client"
ASSETS="$WORK/oss-client/assets/classic"
```

## A local zone that offers the pack

Start from the zone oss-server ships with (`zone/`), and change these in your copy only:

- `conf/modules.conf`: uncomment `grants` and `nameeffects`.
- `conf/global.conf`:
  - `[Net] Port = 5070` (any free port).
  - `[Packs] Directory = packs`, `Optional = foundation.name-fx 1.4.1`.
  - `[NameEffects]`:
    - `Pack = foundation.name-fx`, and `Effect1` to `Effect6` uncommented.
    - `Free = 1 2 3 4 5 6`, so any name may wear every effect.
- `conf/passwd.conf`: `[General] AllowAnyLogin = 1`, so the two clients log in with no account. The
  zone warns about this at start. It is for a zone only you can reach: never leave it on a zone
  others can reach.
- `arenas/(default)/arena.conf`: `[Packs] Optional = foundation.name-fx 1.4.1`.
- The pack's zip, named as the zone expects:

```sh
cp -r "$WORK/oss-server/zone" "$WORK/zone"    # then make the changes above
mkdir -p "$WORK/zone/packs"
cp "$WORK/oss-client/examples/name-fx.zip" "$WORK/zone/packs/foundation.name-fx-1.4.1.zip"
(cd "$WORK" && "$SERVER" --zone "$WORK/zone" > "$WORK/zone.log" 2>&1 &)
```

Its log says `pack loaded pack=foundation.name-fx version=1.4.1` and `name effects loaded effects=6`.

## Two clients: one wears the effects, one films

Name effects are drawn on other players' names, so it takes two clients:
- **Nova** sits in a ship and types `?nameeffect <name>` every 3 s.
- **Cam** spectates Nova and presses the screenshot key every 80 ms. That is the pack's step, so each
  frame is a new one.

Each client keeps its own settings file, and the screenshots go beside it.

The window is 1280x800 at `--scale 2`. On a 2x (Retina) display, that saves 2560x1600 screenshots:
the game at 1280x800 game pixels, each pixel 2x2.

```sh
mkdir -p "$WORK/nova" "$WORK/cam"
touch "$WORK/nova/oss-client.ini" "$WORK/cam/oss-client.ini"
SEND=(); t=14
for e in flames electric frost orbit sparkles smoke; do SEND+=(--send "$t:?nameeffect $e"); t=$((t+3)); done
PRESS=(); for i in $(seq 0 299); do PRESS+=(--press "$(python3 -c "print(f'{10+$i*0.08:.2f}')"):PrintScreen"); done
(cd "$WORK/nova" && "$CLIENT" --config "$WORK/nova/oss-client.ini" --assets-dir "$ASSETS" \
  --server 127.0.0.1:5070 --name Nova --password x --ship 1 --mute --no-intro --scale 2 \
  "${SEND[@]}" --quit-at 55 > "$WORK/nova.log" 2>&1 &)
sleep 2
(cd "$WORK/cam" && "$CLIENT" --config "$WORK/cam/oss-client.ini" --assets-dir "$ASSETS" \
  --server 127.0.0.1:5070 --name Cam --password x --ship spec --follow Nova --mute --no-intro --scale 2 \
  "${PRESS[@]}" --quit-at 50 > "$WORK/cam.log" 2>&1)
ls "$WORK/cam/screenshots" | wc -l      # 300
```

If Cam leaves early (fewer than 300 frames), run both again, after the last run's Nova has quit (`--quit-at`): a second Nova on the zone keeps Cam from recording. Nova starts in a different place each time; if a station or prizes fill the frame, run both again for a quieter background.

## The 18 seconds from flames on

The zone's log has when each `?nameeffect` arrived (`cmd=nameeffect params="flames"`). Each frame
is taken when its file is written. This links the 225 frames from flames on, 18 s at 12.5 a second,
as `seq/f0000.png` onwards:

```sh
python3 - "$WORK" <<'EOF'
import datetime, glob, os, shutil, sys
work = sys.argv[1]
line = [l for l in open(f"{work}/zone.log") if 'params="flames"' in l][-1]
t0 = datetime.datetime.fromisoformat(line[:26]).replace(tzinfo=datetime.UTC).timestamp()
frames = sorted(glob.glob(f"{work}/cam/screenshots/*.png"), key=lambda f: os.stat(f).st_mtime_ns)
picked = [f for f in frames if t0 + 0.15 <= os.stat(f).st_mtime < t0 + 18.15]
seq = f"{work}/seq"
shutil.rmtree(seq, ignore_errors=True)
os.makedirs(seq)
for i, f in enumerate(picked):
    os.symlink(f, f"{seq}/f{i:04d}.png")
print(len(picked), "frames")   # 225
EOF
```

## Encoding

The crop is 1280x720 of the 2560x1600 screenshot: 640x360 game pixels. It starts at x 736, y 476,
which puts the ship a little left of and above the middle, the name to its right, and leaves out the
HUD and the chat. The video runs at 30 frames a second; each game frame is held for its 80 ms.

```sh
SHOTS=path/to/website/static/shots
VF="crop=1280:720:736:476,fps=30"
cd "$WORK/seq"
ffmpeg -framerate 12.5 -i f%04d.png -vf "$VF" -c:v libx264 -preset veryslow -crf 22 -tune animation \
  -pix_fmt yuv420p -movflags +faststart -an "$SHOTS/name-fx.mp4"
ffmpeg -framerate 12.5 -i f%04d.png -vf "$VF" -c:v libvpx-vp9 -b:v 0 -crf 36 -row-mt 1 \
  -pix_fmt yuv420p -an "$SHOTS/name-fx.webm"
# the poster and the thumbnail: a flames frame, 1.5 s in
ffmpeg -i f0019.png -vf "crop=1280:720:736:476" -q:v 3 "$SHOTS/name-fx.jpg"
ffmpeg -i f0019.png -vf "crop=1280:720:736:476,scale=160:90:flags=area" -q:v 4 "$SHOTS/name-fx-thumb.jpg"
```

Check the result:
- `ffprobe` gives 1280x720 at 30 frames a second, 18.0 s.
- The six effects come in the order flames, electric, frost, orbit, sparkles, smoke.

Then stop the zone, and delete `$WORK` with its build folders.
