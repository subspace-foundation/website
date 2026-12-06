#!/usr/bin/env bash
# make-hero.sh <recordings-dir> <out-dir>
# Builds the home page's hero loop from frame captures of the real client
# (--capture-frames: PNG frames + frames.ffconcat per take). Each cut is a
# take, a time range and a crop; cuts are crossfaded together and the end is
# crossfaded into the start, so the loop has no seam. Outputs hero.webm (VP9),
# hero.mp4 (H.264 fallback) and hero.jpg (poster), all 1280x720, silent.
set -euo pipefail
src=$1 out=$2; mkdir -p "$out"
FPS=30 X=0.5            # frame rate, crossfade seconds
W=1280 H=720
# take       start  end   crop w:h:x:y (in the 1920x1080 capture)
CUTS=(
  "lt6         0.2  4.1  960:540:360:0"     # lighting: explosions by the walls
  "ks2         0.9  4.8  960:540:520:200"   # kill streak: Double kill, Triple kill, 4 kills in a row
  "lt6         6.0  9.9  800:450:540:520"   # lighting: explosions in a fight
)
inputs=() fc="" n=${#CUTS[@]}
for i in "${!CUTS[@]}"; do
  read -r take s e crop <<<"${CUTS[$i]}"
  inputs+=(-f concat -safe 0 -i "$src/$take/frames.ffconcat")
  fc+="[$i:v]fps=$FPS,trim=start=$s:end=$e,setpts=PTS-STARTPTS,crop=$crop,scale=$W:$H:flags=lanczos,format=yuv444p,setsar=1[c$i];"
done
# Chain the cuts with crossfades.
prev=c0; acc=0
for ((i=1;i<n;i++)); do
  read -r _ s e _ <<<"${CUTS[$((i-1))]}"
  acc=$(python3 -c "print($acc+($e-$s)-$X)")
  fc+="[$prev][c$i]xfade=transition=fade:duration=$X:offset=$acc[x$i];"; prev=x$i
done
read -r _ s e _ <<<"${CUTS[$((n-1))]}"
T=$(python3 -c "print($acc+($e-$s))")       # length of the chain
L=$(python3 -c "print($T-$X)")              # loop length
# Seam: the chain's last X seconds fade into its first X seconds.
fc+="[$prev]split=3[p][q][r];"
fc+="[p]trim=start=$L:end=$T,setpts=PTS-STARTPTS[tail];"
fc+="[q]trim=start=0:end=$X,setpts=PTS-STARTPTS[head];"
fc+="[r]trim=start=$X:end=$L,setpts=PTS-STARTPTS[body];"
fc+="[tail][head]xfade=transition=fade:duration=$X:offset=0[mix];"
fc+="[mix][body]concat=n=2:v=1[out]"
master=$out/hero.master.mkv
ffmpeg -v error -y "${inputs[@]}" -filter_complex "$fc" -map "[out]" -c:v libx264 -qp 0 -preset ultrafast "$master"
echo "loop ${L}s"
vp9="-c:v libvpx-vp9 -b:v ${VP9_KBPS:-1100}k -maxrate 1400k -bufsize 2000k -row-mt 1 -pix_fmt yuv420p -g 60 -an"
ffmpeg -v error -y -i "$master" $vp9 -pass 1 -passlogfile "$out/vp9" -speed 4 -f webm /dev/null
ffmpeg -v error -y -i "$master" $vp9 -pass 2 -passlogfile "$out/vp9" -speed 1 "$out/hero.webm"
x264="-c:v libx264 -preset slow -tune animation -profile:v high -pix_fmt yuv420p -b:v ${H264_KBPS:-1300}k -maxrate 2000k -bufsize 2600k -g 60 -an"
ffmpeg -v error -y -i "$master" $x264 -pass 1 -passlogfile "$out/x264" -f mp4 /dev/null
ffmpeg -v error -y -i "$master" $x264 -pass 2 -passlogfile "$out/x264" -movflags +faststart "$out/hero.mp4"
ffmpeg -v error -y -ss "${POSTER_AT:-5.2}" -i "$master" -frames:v 1 -q:v 4 "$out/hero.jpg"
rm -f "$out"/vp9* "$out"/x264*
ls -l "$out"/hero.{webm,mp4,jpg} | awk '{print $5, $9}'
