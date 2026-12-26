#!/usr/bin/env bash
# فحص الملف الموقّع public/amlaki.apk بأدوات Google نفسها
set -euo pipefail
apk=public/amlaki.apk
if [ ! -f "$apk" ]; then echo "::warning::$apk is not there yet"; exit 0; fi
bt=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
"$bt/apksigner" verify --verbose --print-certs --min-sdk-version 24 "$apk"
"$bt/zipalign" -c 4 "$apk" && echo "aligned"
got=$("$bt/apksigner" verify --print-certs "$apk" | sed -n 's/.*certificate SHA-256 digest: //p' | head -1)
want=$(node -p "require('./public/assetlinks.json')[0].target.sha256_cert_fingerprints[0].replace(/:/g,'').toLowerCase()")
echo "apk  $got"; echo "site $want"; [ "$got" = "$want" ]
node android/sign.js --check "$apk"
"$bt/aapt2" dump badging "$apk" | grep -E "^(package|minSdk|sdkVersion|targetSdk|uses-permission|application-label|launchable)"
