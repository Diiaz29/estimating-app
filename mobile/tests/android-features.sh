#!/usr/bin/env bash
# Tries what only works on a phone, with a test copy of the app installed: sharing a PDF into it,
# the icon shortcuts, and the saved jobs with no signal. Usage: android-features.sh <folder for pictures>
set -euo pipefail
SHOTS=$1; APP=com.spotonbid.app; HERE=$(cd "$(dirname "$0")" && pwd)
in_app() { adb shell "run-as $APP sh -c '$1'"; }
kept() { in_app "ls files/shared-files 2>/dev/null | wc -l" | tr -d '[:space:]'; }
expect() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted $3, got $2"; adb logcat -d | grep -iE 'Capacitor|AndroidRuntime|UriGrants|MediaProvider' | tail -40; in_app 'ls -la files'; exit 1; fi; }

# A share, both when the app is closed and when it is already open. Each must be kept exactly once.
printf '%%PDF-1.4\n%%%%EOF\n' > "$RUNNER_TEMP/receipt.pdf"
adb push "$RUNNER_TEMP/receipt.pdf" /sdcard/Download/receipt.pdf
adb shell content call --uri content://media --method scan_volume --arg external_primary > /dev/null
ID=$(adb shell "content query --uri content://media/external/file --projection _id --where \"_display_name='receipt.pdf'\"" | sed -n 's/.*_id=\([0-9]*\).*/\1/p' | head -1)
[ -n "$ID" ] || { echo 'FAIL the phone did not list receipt.pdf'; exit 1; }
# The Share button lends the file to the app. This command only lends the intent's own address (-d), so it is given there too.
share() { adb shell am start -W -a android.intent.action.SEND -d "content://media/external/file/$ID" -t application/pdf --eu android.intent.extra.STREAM "content://media/external/file/$ID" --grant-read-uri-permission -n $APP/.MainActivity; sleep 6; }
adb shell am force-stop $APP; share
expect 'a PDF shared while the app is closed is kept once' "$(kept)" 1
share
expect 'and one shared while it is open' "$(kept)" 2

adb shell dumpsys shortcut $APP > "$RUNNER_TEMP/shortcuts.txt"
for page in receipts calendar today; do
  grep -q "ShortcutInfo {id=$page," "$RUNNER_TEMP/shortcuts.txt" || { echo "FAIL no $page shortcut"; cat "$RUNNER_TEMP/shortcuts.txt"; exit 1; }
  echo "ok   the icon has a $page shortcut"
  adb shell am start -W -a android.intent.action.VIEW -d "spotonbid://open/$page" -n $APP/.MainActivity > /dev/null
  adb shell pidof $APP > /dev/null
done

# No signal, with a saved copy on the phone and Face ID off.
adb shell am force-stop $APP
python3 - "$HERE/saved-jobs.json" > "$RUNNER_TEMP/CapacitorStorage.xml" <<'P'
import sys
from xml.sax.saxutils import escape
print("<?xml version='1.0' encoding='utf-8' standalone='yes' ?>\n<map><string name=\"saved-jobs\">%s</string><string name=\"saved-jobs-lock\">off</string></map>" % escape(open(sys.argv[1]).read().strip()))
P
adb push "$RUNNER_TEMP/CapacitorStorage.xml" /data/local/tmp/saved.xml && adb shell chmod 644 /data/local/tmp/saved.xml
in_app 'mkdir -p shared_prefs && cp /data/local/tmp/saved.xml shared_prefs/CapacitorStorage.xml'
adb shell cmd connectivity airplane-mode enable; sleep 5
adb shell am start -W -n $APP/.MainActivity; sleep 12
adb exec-out screencap -p > "$SHOTS/android-no-signal.png"
adb shell uiautomator dump /sdcard/screen.xml > /dev/null; adb pull /sdcard/screen.xml "$SHOTS/android-no-signal.xml" > /dev/null
adb shell cmd connectivity airplane-mode disable
for words in 'No signal' 'Willow Creek Library' 'Alex Rivera'; do
  grep -q "$words" "$SHOTS/android-no-signal.xml" && echo "ok   with no signal it shows $words" || { echo "FAIL no $words"; head -c 3000 "$SHOTS/android-no-signal.xml"; exit 1; }
done
