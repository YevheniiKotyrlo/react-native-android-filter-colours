#!/usr/bin/env bash
# Builds ReproducerApp's release APK with the `filter` list given as the one argument, in React Native's object notation
# as JSON ('[{"invert":1},{"sepia":1}]' when none is given), installs it on the device adb is attached to
# (ANDROID_SERIAL names one of several), launches it, and reads the colour at the centre of its red box from a
# screenshot. read-colour.mjs computes the colour the list gives in the order written, as CSS draws it, and the colours
# it gives in reverse order, for a list of colour functions alone, and without the functions before a blur of 0.5 or
# less, on Android 12 and later.
# Exits 0 when the box shows the colour of the order written, 1 when it shows one of the others, and 2 when a step
# fails, the list draws the same colour either way, or the box shows another colour.
set -Eeuo pipefail
trap 'echo "failed: $BASH_COMMAND" >&2; exit 2' ERR
cd "$(dirname "$0")/ReproducerApp"
filter=${1:-'[{"invert":1},{"sepia":1}]'}
package=com.reproducerapp
rm -rf tmp
mkdir tmp
# Names each long step on stderr as it starts, so a run that stops shows where.
step() { printf '$ %s\n' "$*" >&2; }

node ../read-colour.mjs write "$filter" filter.json
step yarn install --frozen-lockfile
yarn install --frozen-lockfile
abi=$(adb shell getprop ro.product.cpu.abi | tr -d '\r')
step ./gradlew assembleRelease -PreactNativeArchitectures="$abi"
(cd android && ./gradlew --quiet assembleRelease "-PreactNativeArchitectures=$abi")
# Installed over an earlier build, which the debug keystore signs as it signs this one.
step adb install -r -d app-release.apk
timeout 600 adb install -r -d android/app/build/outputs/apk/release/app-release.apk > /dev/null ||
  { echo 'the install failed or did not finish within 600 s' >&2; exit 2; }

adb logcat -c
step adb shell am start -n "$package/.MainActivity"
adb shell am start -W -n "$package/.MainActivity" > /dev/null
timeout 120 adb logcat -m 1 -e 'filter box drawn' 'ReactNativeJS:I' '*:S' > tmp/logcat.txt ||
  { echo 'the app logged no drawn box within 120 s' >&2; exit 2; }
# Screenshots until two in a row show the same colour at the box's centre.
previous=
for _ in 1 2 3 4 5 6 7 8 9 10; do
  adb exec-out screencap > tmp/screen.raw
  current=$(node ../read-colour.mjs centre tmp/screen.raw)
  [ "$current" != "$previous" ] || break
  previous=$current
done
[ "$current" = "$previous" ] || { echo 'the box did not settle on one colour in 10 screenshots' >&2; exit 2; }
adb exec-out screencap -p > tmp/screen.png

version=$(node -p "require('react-native/package.json').version")
device=$(adb shell getprop ro.product.model | tr -d '\r')
android=$(adb shell getprop ro.build.version.release | tr -d '\r')
api=$(adb shell getprop ro.build.version.sdk | tr -d '\r')
echo
echo "react-native $version, release build, $device on Android $android (API $api)"
verdict=0
node ../read-colour.mjs verdict "$filter" tmp/screen.raw "$api" || verdict=$?
exit "$verdict"
