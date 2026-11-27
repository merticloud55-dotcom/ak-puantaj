#!/usr/bin/env bash
# AK Puantaj APK derleme betiği (Android SDK Gradle'sız, doğrudan araçlarla)
# Gerekenler (Ubuntu/Debian): apt-get install android-sdk-platform-23 aapt zipalign apksigner dalvik-exchange openjdk-17-jdk
set -euo pipefail
cd "$(dirname "$0")"
ANDROID_JAR=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
SRC=app/src
OUT=build
KEYSTORE=${KEYSTORE:-release.keystore}
rm -rf "$OUT" && mkdir -p "$OUT/gen" "$OUT/classes"

echo "1) Kaynaklar derleniyor (aapt)"
aapt package -f -m -J "$OUT/gen" -M "$SRC/AndroidManifest.xml" -S "$SRC/res" -I "$ANDROID_JAR" \
  -F "$OUT/app.unsigned.apk" -A "$SRC/assets"

echo "2) Java derleniyor"
javac -source 8 -target 8 -nowarn -encoding UTF-8 -bootclasspath "$ANDROID_JAR" -classpath "$ANDROID_JAR" \
  -d "$OUT/classes" $(find "$SRC/java" "$OUT/gen" -name '*.java') 2>&1 | grep -v "warning: \[options\]" | grep -v "^[0-9] warning" || true

echo "3) DEX oluşturuluyor"
dalvik-exchange --dex --min-sdk-version=21 --output="$OUT/classes.dex" "$OUT/classes"
(cd "$OUT" && aapt add app.unsigned.apk classes.dex >/dev/null)

echo "4) Hizalama ve imzalama"
zipalign -f -p 4 "$OUT/app.unsigned.apk" "$OUT/app.aligned.apk"
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -keystore "$KEYSTORE" -alias akpuantaj -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "${KS_PASS:-akpuantaj}" -keypass "${KS_PASS:-akpuantaj}" -dname "CN=AK Puantaj, O=AK, C=TR"
fi
apksigner sign --ks "$KEYSTORE" --ks-pass "pass:${KS_PASS:-akpuantaj}" --ks-key-alias akpuantaj \
  --out "$OUT/AK-Puantaj.apk" "$OUT/app.aligned.apk"
apksigner verify "$OUT/AK-Puantaj.apk"
mkdir -p dist && cp "$OUT/AK-Puantaj.apk" dist/AK-Puantaj.apk
echo "Tamam: dist/AK-Puantaj.apk ($(du -h dist/AK-Puantaj.apk | cut -f1))"
