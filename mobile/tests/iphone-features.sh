#!/usr/bin/env bash
# Tries what only works on a phone: the saved jobs with no signal, the Share button and the icon shortcuts.
# Usage: iphone-features.sh <simulator id> <App.app built for the simulator> <folder for pictures>
set -euo pipefail
PHONE=$1; SHOTS=$3; APP=com.spotonbid.app; HERE=$(cd "$(dirname "$0")" && pwd); WORK="$RUNNER_TEMP/features"
rm -rf "$WORK"; mkdir -p "$WORK"; cp -R "$2" "$WORK/App.app"

# A simulator has no airplane mode, so this copy opens an address that never answers.
CONFIG="$WORK/App.app/capacitor.config.json"
python3 - "$CONFIG" <<'P'
import json, sys
config = json.load(open(sys.argv[1])); config['server']['url'] = 'https://localhost:9'; json.dump(config, open(sys.argv[1], 'w'))
P
codesign --force --sign - --preserve-metadata=entitlements "$WORK/App.app"
xcrun simctl uninstall "$PHONE" $APP; xcrun simctl install "$PHONE" "$WORK/App.app"
PREFS="$(xcrun simctl get_app_container "$PHONE" $APP data)/Library/Preferences"; mkdir -p "$PREFS"
python3 - "$HERE/saved-jobs.json" "$PREFS/$APP.plist" <<'P'
import plistlib, sys
plistlib.dump({'CapacitorStorage.saved-jobs': open(sys.argv[1]).read().strip(), 'CapacitorStorage.saved-jobs-lock': 'off'}, open(sys.argv[2], 'wb'))
P
# A photo of its own to share.
cp "$HERE/../../public/preview.png" "$WORK/receipt.png"
xcrun simctl addmedia "$PHONE" "$WORK/receipt.png"

ruby "$HERE/add-ui-tests.rb" "$WORK"
xcodebuild test -project "$WORK/Features.xcodeproj" -scheme Features -destination "id=$PHONE" \
  -derivedDataPath "$WORK/build" -resultBundlePath "$WORK/result.xcresult" CODE_SIGN_IDENTITY=- 2>&1 | tee "$WORK/test.log" | grep -E "^Test Case|error:|ok   |\*\* TEST" || { tail -60 "$WORK/test.log"; exit 1; }
xcrun xcresulttool export attachments --path "$WORK/result.xcresult" --output-path "$SHOTS/iphone-features" || true

GROUP=$(xcrun simctl get_app_container "$PHONE" $APP group.com.spotonbid.app)
COUNT=$(find "$GROUP/SharedFiles" -type f | wc -l | tr -d ' ')
[ "$COUNT" = 1 ] && echo 'ok   the shared photo is waiting in the app, once' || { echo "FAIL $COUNT shared files"; exit 1; }
