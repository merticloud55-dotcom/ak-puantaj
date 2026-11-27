#!/usr/bin/env bash
# AK Puantaj APK derleme betiği (Android SDK Gradle'sız, doğrudan araçlarla)
# Gerekenler (Ubuntu/Debian): apt-get install android-sdk-platform-23 aapt zipalign apksigner dalvik-exchange openjdk-17-jdk curl
set -euo pipefail
cd "$(dirname "$0")"
# Kaynak (res) derlemesi için platform jar'ı (aapt), Java derlemesi için güncel API jar'ı
ANDROID_JAR=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
# Android 16 (API 36) sınıfları: Maven Central'dan org.robolectric:android-all:16-robolectric-13921718
COMPILE_JAR=${COMPILE_JAR:-/opt/android-all/android-all-36.jar}
if [ ! -f "$COMPILE_JAR" ]; then
  mkdir -p "$(dirname "$COMPILE_JAR")"
  curl -fL -o "$COMPILE_JAR" https://repo1.maven.org/maven2/org/robolectric/android-all/16-robolectric-13921718/android-all-16-robolectric-13921718.jar
fi
SRC=app/src
OUT=build
KEYSTORE=${KEYSTORE:-release.keystore}
rm -rf "$OUT" && mkdir -p "$OUT/gen" "$OUT/classes"

echo "1) Kaynaklar derleniyor (aapt)"
aapt package -f -m -J "$OUT/gen" -M "$SRC/AndroidManifest.xml" -S "$SRC/res" -I "$ANDROID_JAR" \
  -F "$OUT/app.unsigned.apk" -A "$SRC/assets"

echo "2) Java derleniyor"
CP="$COMPILE_JAR:$ANDROID_JAR"   # önce yeni API (android-all), java.* için android.jar
if ! javac -source 8 -target 8 -nowarn -Xlint:-options -encoding UTF-8 -bootclasspath "$CP" -classpath "$CP" \
  -d "$OUT/classes" $(find "$SRC/java" "$OUT/gen" -name '*.java') > "$OUT/javac.log" 2>&1; then
  cat "$OUT/javac.log"; exit 1
fi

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
