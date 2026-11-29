#!/bin/sh
# Seeds the local test stack (compose.yml next to this file): the admin account, three short test
# clips made with ffmpeg, and an album holding them. Prints an editor link per clip.
set -eu

apk add --no-cache ffmpeg font-dejavu curl jq >/dev/null

API="$IMMICH_URL/api"
EMAIL=admin@example.com
PASSWORD=video-editor-local
OPEN="http://localhost:${LOCAL_PORT:-8089}"

until curl -fs "$API/server/ping" >/dev/null; do sleep 2; done

curl -s -o /dev/null -X POST "$API/auth/admin-sign-up" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\",\"name\":\"Admin\"}"
TOKEN=$(curl -fs -X POST "$API/auth/login" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" | jq -r .accessToken)
AUTH="Authorization: Bearer $TOKEN"
curl -s -o /dev/null -X POST "$API/system-metadata/admin-onboarding" -H "$AUTH" \
  -H 'Content-Type: application/json' -d '{"isOnboarded":true}'
curl -s -o /dev/null -X PUT "$API/users/me/onboarding" -H "$AUTH" \
  -H 'Content-Type: application/json' -d '{"isOnboarded":true}'

# Three clips that are easy to tell apart at a cut: different pictures, tones and a running
# timestamp. One is portrait, one is 60 fps.
mkdir -p /clips && cd /clips
FONT=/usr/share/fonts/dejavu/DejaVuSans.ttf
encode() { # name size rate tone source filter
  ffmpeg -loglevel error -y \
    -f lavfi -i "$5=size=$2:rate=$3:duration=8" \
    -f lavfi -i "sine=frequency=$4:duration=8:sample_rate=48000" \
    -vf "$6" -c:v libx264 -pix_fmt yuv420p -preset veryfast -c:a aac -b:a 128k -shortest "$1.mp4"
}
clip() { # name size rate tone source; the label falls back to none if drawtext isn't available
  [ -f "$1.mp4" ] && return
  encode "$@" "drawtext=fontfile=$FONT:text='$1 %{pts\\:hms}':fontsize=48:fontcolor=white:box=1:boxcolor=black@0.6:x=20:y=20" \
    || encode "$@" null
}
clip clip-a 1280x720 30 440 testsrc2
clip clip-b 1280x720 60 660 smptebars
clip clip-c 720x1280 30 880 rgbtestsrc

IDS=""
for f in clip-a clip-b clip-c; do
  DATE=$(date -u +%Y-%m-%dT%H:%M:%S.000Z)
  ID=$(curl -fs -X POST "$API/assets" -H "$AUTH" \
    -F "assetData=@$f.mp4;filename=$f.mp4" \
    --form-string "fileCreatedAt=$DATE" --form-string "fileModifiedAt=$DATE" \
    --form-string "filename=$f.mp4" | jq -r .id)
  echo "$f  $ID  $OPEN/immich-video/?asset=$ID"
  IDS="$IDS\"$ID\","
done

ALBUM=$(curl -fs "$API/albums" -H "$AUTH" | jq -r '.[] | select(.albumName=="immich-video samples") | .id' | head -1)
if [ -z "$ALBUM" ]; then
  ALBUM=$(curl -fs -X POST "$API/albums" -H "$AUTH" -H 'Content-Type: application/json' \
    -d '{"albumName":"immich-video samples"}' | jq -r .id)
fi
curl -s -o /dev/null -X PUT "$API/albums/$ALBUM/assets" -H "$AUTH" -H 'Content-Type: application/json' \
  -d "{\"ids\":[${IDS%,}]}"

echo
echo "Open $OPEN and log in as $EMAIL / $PASSWORD"
echo "Probe this browser's codecs: $OPEN/immich-video/?probe"
