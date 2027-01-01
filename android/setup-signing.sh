#!/usr/bin/env bash
# One-time setup of the Android release key. Run it on your own machine:
#   - creates android/release.keystore (gitignored) with a random password
#   - writes its fingerprint to client/public/.well-known/assetlinks.json
#   - stores the key as GitHub Actions secrets if `gh` is logged in
set -euo pipefail
cd "$(dirname "$0")"

package=$(sed -n 's/.*applicationId = "\(.*\)".*/\1/p' app/build.gradle.kts)
keystore=release.keystore
assetlinks=../client/public/.well-known/assetlinks.json

if [ -e "$keystore" ]; then
  echo "android/$keystore already exists; refusing to replace the release key." >&2
  exit 1
fi

ANDROID_KEYSTORE_PASSWORD=$(openssl rand -hex 24)
export ANDROID_KEYSTORE_PASSWORD
keytool -genkeypair -keystore "$keystore" -storetype PKCS12 -alias ekorrhjulet \
  -storepass:env ANDROID_KEYSTORE_PASSWORD -dname "CN=Ekorrhjulet" \
  -keyalg RSA -keysize 4096 -validity 10000

fingerprint=$(keytool -list -v -keystore "$keystore" -alias ekorrhjulet \
  -storepass:env ANDROID_KEYSTORE_PASSWORD | sed -n 's/.*SHA256: //p' | head -n 1)

mkdir -p "$(dirname "$assetlinks")"
cat > "$assetlinks" <<JSON
[
  {
    "relation": ["delegate_permission/common.handle_all_urls"],
    "target": {
      "namespace": "android_app",
      "package_name": "$package",
      "sha256_cert_fingerprints": [
        "$fingerprint"
      ]
    }
  }
]
JSON

if command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then
  base64 < "$keystore" | gh secret set ANDROID_KEYSTORE_BASE64
  printf %s "$ANDROID_KEYSTORE_PASSWORD" | gh secret set ANDROID_KEYSTORE_PASSWORD
  echo "Stored ANDROID_KEYSTORE_BASE64 and ANDROID_KEYSTORE_PASSWORD as GitHub secrets."
else
  echo "gh is not logged in. Add these GitHub Actions secrets yourself:"
  echo "  ANDROID_KEYSTORE_BASE64    output of: base64 < android/$keystore"
  echo "  ANDROID_KEYSTORE_PASSWORD  the password below"
fi

cat <<TXT

Keystore password: $ANDROID_KEYSTORE_PASSWORD
Back up android/$keystore and this password. Without them you cannot update
an app that people installed from an APK.

Next: commit client/public/.well-known/assetlinks.json and push it to main.
TXT
