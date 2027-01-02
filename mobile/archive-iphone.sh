#!/bin/bash
# Makes the iPhone app that goes to Apple: mobile/archive-iphone.sh <where to put it> <build number>
# Apple's own signature is added when it is uploaded. Until then it is signed with none, only so that
# what the app is allowed to do (phone alerts, and the folder it shares with its Share button) is written into it. Without that the upload drops it.
set -euo pipefail
ARCHIVE="$1"
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' \
  -archivePath "$ARCHIVE" CURRENT_PROJECT_VERSION="$2" CODE_SIGNING_ALLOWED=NO -quiet archive
APP="$ARCHIVE/Products/Applications/App.app"
find "$APP" -name '*.framework' -prune -exec codesign --force --sign - {} \;
SHARE="$APP/PlugIns/ShareExtension.appex"
codesign --force --sign - --entitlements ios/App/ShareExtension/ShareExtension.entitlements --generate-entitlement-der "$SHARE"
codesign --force --sign - --entitlements ios/App/App/App.entitlements --generate-entitlement-der "$APP"
codesign --display --entitlements - --xml "$APP" | grep -q aps-environment
for part in "$APP" "$SHARE"; do codesign --display --entitlements - --xml "$part" | grep -q group.com.spotonbid.app; done
plutil -p "$APP/Info.plist" | grep -E 'CFBundleIdentifier|CFBundleVersion|ShortVersion|DTSDKName'
