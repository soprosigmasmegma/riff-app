#!/bin/sh
# Builds a desktop preview of the app. Then: python3 tools/preview/serve.py /tmp/riff-preview/www &
set -e
cd "$(dirname "$0")/../.."
W=/tmp/riff-preview/www
rm -rf "$W"; mkdir -p "$W/modules" "$W/assets"
cp -r assets/. "$W/assets/" 2>/dev/null || true
cp -r src/renderer/. "$W/"
git fetch -q origin ci-log:refs/remotes/origin/ci-log -f
for f in modules/mobile-bridge.js assets/braccato-element.js assets/braccato.css cordova.js cordova_plugins.js; do
  git show "origin/ci-log:generated/$f" > "$W/$f"
done
python3 - "$W" <<'PY'
import sys, wave, math, struct
from PIL import Image, ImageDraw
W = sys.argv[1]
for n, sec, f in (('a', 40, 220), ('b', 40, 330), ('c', 25, 440)):
    w = wave.open(f'{W}/{n}.wav', 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000)
    w.writeframes(b''.join(struct.pack('<h', int(3000 * math.sin(2 * math.pi * f * i / 8000))) for i in range(8000 * sec))); w.close()
for i, c in enumerate(['#c8283c', '#2850c8', '#28a060', '#c88c28', '#7828b4', '#28a0b4']):
    im = Image.new('RGB', (300, 300), c); ImageDraw.Draw(im).ellipse((75, 60, 225, 210), fill='#3c3'); im.save(f'{W}/cov{i}.png')
PY
# Lets lyrics_flicker.py count how often the word highlight restarts.
sed -i '/logAnimationTiming(engine, "drift-reset"/a (window.__resets=window.__resets||[]).push(1);' "$W/assets/braccato-element.js"
echo "$W ready"
