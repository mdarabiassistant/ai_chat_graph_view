#!/usr/bin/env bash
# Wraps the Safari build (dist-safari/) in a macOS app, which is how Safari installs extensions.
# Requires macOS with Xcode. Run `node build.mjs --target=safari` first (npm run package does both).
#
# The app is ad-hoc signed, not signed with an Apple Developer ID, so Safari only loads it after
# turning on "Allow unsigned extensions" (see README → Install → Safari).
# Output: release/ai-chat-graph-safari-macos-v<version>.zip
set -euo pipefail
cd "$(dirname "$0")/.."

APP_NAME="AI Chat Graph"
# The converter names the app <prefix>.<App-Name> and the extension <this>.Extension, so this
# must already end in the app name for the extension id to sit under the app id.
BUNDLE_ID="io.github.mdarabiassistant.AI-Chat-Graph"
VERSION="$(node -p "require('./package.json').version")"
WORK="build/safari"
OUT="release/ai-chat-graph-safari-macos-v${VERSION}.zip"

[ -f dist-safari/manifest.json ] || { echo "dist-safari/ is missing; run: node build.mjs --target=safari" >&2; exit 1; }
rm -rf "$WORK"
mkdir -p "$WORK" release

xcrun safari-web-extension-converter dist-safari \
  --project-location "$WORK" --app-name "$APP_NAME" --bundle-identifier "$BUNDLE_ID" \
  --swift --macos-only --copy-resources --no-open --no-prompt --force

xcodebuild \
  -project "$WORK/$APP_NAME/$APP_NAME.xcodeproj" \
  -scheme "$APP_NAME" -configuration Release \
  -destination "generic/platform=macOS" ONLY_ACTIVE_ARCH=NO \
  -derivedDataPath "$WORK/DerivedData" \
  MARKETING_VERSION="$VERSION" CURRENT_PROJECT_VERSION="$VERSION" \
  CODE_SIGN_IDENTITY="-" CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM="" CODE_SIGNING_REQUIRED=NO \
  -quiet build

APP="$WORK/DerivedData/Build/Products/Release/$APP_NAME.app"
codesign --verify --deep "$APP"
rm -f "$OUT"
ditto -c -k --keepParent "$APP" "$OUT"
echo "Safari app: $OUT"
