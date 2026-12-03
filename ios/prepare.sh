#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -d Vendor/MobileVLCKit.xcframework ]; then
  archive=$(mktemp)
  stage=$(mktemp -d)
  trap 'rm -rf "$archive" "$stage"' EXIT
  curl -fsSL --retry 3 https://download.videolan.org/pub/cocoapods/prod/MobileVLCKit-3.7.3-319ed2c0-79128878.tar.xz -o "$archive"
  echo "0d04059906962ddc9a7bd1ebaa12e1f9ae85eb2466116a97a2f46886dd27a0a9  $archive" | shasum -a 256 -c -
  tar -xf "$archive" -C "$stage"
  framework=$(find "$stage" -type d -name MobileVLCKit.xcframework -print -quit)
  license=$(find "$stage" -iname COPYING.txt -print -quit)
  test -n "$framework" && test -f "$license"
  mkdir -p Vendor
  cp "$license" Resources/MobileVLCKit-LICENSE.txt
  mv "$framework" Vendor/
fi
test -f Resources/MobileVLCKit-LICENSE.txt
xcodegen generate

