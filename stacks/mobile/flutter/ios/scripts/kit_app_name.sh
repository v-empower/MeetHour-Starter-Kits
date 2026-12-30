#!/bin/sh
# Xcode build phase "Kit app name": puts the kit's app name (kit_app_name.js) into the built app's Info.plist as
# CFBundleDisplayName, so a Dental kit installs as "Dental". Without the kit files it keeps the Info.plist name.
set -e
PLIST="${TARGET_BUILD_DIR}/${INFOPLIST_PATH}"
[ -f "$PLIST" ] || exit 0
NAME=$(/usr/bin/osascript -l JavaScript "${SRCROOT}/scripts/kit_app_name.js" "${SRCROOT}/.." 2>/dev/null || true)
if [ -n "$NAME" ]; then
  /usr/bin/plutil -replace CFBundleDisplayName -string "$NAME" "$PLIST"
  echo "Kit app name: $NAME"
fi
