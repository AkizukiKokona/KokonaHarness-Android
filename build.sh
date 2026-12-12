#!/usr/bin/env bash
# Builds KokonaHarness.apk with the plain Android SDK toolchain (no Gradle).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
SDK="${ANDROID_SDK_ROOT:-/opt/android-sdk}"
BUILD="${BUILD_DIR:-/workspace/build}"
JAVA_HOME="${JAVA_HOME:-/root/.local/share/mise/installs/java/17.0.20+101}"

# Windows 原生工具(zip 的 Python shim、aapt2/javac/d8/apksigner) 不识别
# MSYS 的 /d/... 路径，统一转成混合风格 D:/...；Linux 原环境无 cygpath 时原样返回。
to_win() { cygpath -m "$1" 2>/dev/null || printf '%s' "$1"; }
ROOT="$(to_win "$ROOT")"
SDK="$(to_win "$SDK")"
BUILD="$(to_win "$BUILD")"

# Windows 盘符 "D:" 会与 Linux 的 classpath 分隔符 ":" 冲突，javac 的 -cp
# 在 Windows/MSYS 下必须用 ';'；Linux 原环境仍用 ':'。
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) CP_SEP=';' ;;
  *)                    CP_SEP=':' ;;
esac

BT="${ANDROID_BUILD_TOOLS:-$SDK/build-tools/35.0.0}"
PLATFORM="${ANDROID_PLATFORM:-$SDK/platforms/android-35/android.jar}"
OUT="$BUILD/apk"

# Windows 的 build-tools 只发 .exe / .bat，而 MSYS 只会替 .exe 自动补后缀，
# 所以 d8 与 apksigner 必须显式指向 .bat，否则报 "No such file or directory"。
pick_tool() { if [ -f "$BT/$1" ]; then printf '%s' "$BT/$1"; else printf '%s' "$BT/$1.bat"; fi; }
D8="$(pick_tool d8)"
APKSIGNER="$(pick_tool apksigner)"

# Git Bash 只带 zipinfo / zipgrep，没有 zip，打包步骤会直接失败。机器上装了
# Python 时用 tools/zip.py 顶上，让构建不再依赖外部 zip 二进制。
if ! command -v zip >/dev/null 2>&1; then
  ZIP_PY="${PYTHON:-python}"
  zip() { "$ZIP_PY" "$ROOT/tools/zip.py" "$@"; }
fi

[ -f "$PLATFORM" ] || { echo "missing $PLATFORM" >&2; exit 1; }
[ -f "$ROOT/app/assets/runtime.tar.zst" ] || { echo "run build-runtime.sh first" >&2; exit 1; }

rm -rf "$OUT"
mkdir -p "$OUT/gen" "$OUT/classes" "$OUT/dex"

# The WebView shim is a single concatenated Java string literal; one missing
# quote turns the whole script into a syntax error and evaluateJavascript()
# then fails silently — every CSS fix and the sidebar brand vanish with no log
# line. Gate the build on the same check the repo ships.
if command -v node >/dev/null 2>&1; then
  ( cd "$ROOT" && node tools/check-shim.cjs ) || { echo "shim syntax check failed" >&2; exit 1; }
  ( cd "$ROOT" && node tools/check-onboarding-navigation.cjs ) || { echo "auth navigation check failed" >&2; exit 1; }
  # The CSS lives inside that same JS string. A stray quote keeps the JS valid
  # while turning a rule into garbage, and unbalanced braces silently swallow
  # every rule that follows — both look like "the style I wrote had no effect".
  ( cd "$ROOT" && node tools/check-css.cjs ) || { echo "injected CSS check failed" >&2; exit 1; }
fi

echo "[1/6] resources"
"$BT/aapt2" compile --dir "$ROOT/app/res" -o "$OUT/res.zip"

echo "[2/6] link"
"$BT/aapt2" link -o "$OUT/base.apk" \
  -I "$PLATFORM" \
  --manifest "$ROOT/app/AndroidManifest.xml" \
  -R "$OUT/res.zip" \
  --java "$OUT/gen" \
  --auto-add-overlay

echo "[3/6] javac"
SHIZUKU="$ROOT/app/libs/shizuku"
LIBS="$SHIZUKU/api/classes.jar${CP_SEP}$SHIZUKU/aidl/classes.jar${CP_SEP}$SHIZUKU/shared/classes.jar${CP_SEP}$SHIZUKU/provider/classes.jar"
find "$ROOT/app/java" "$OUT/gen" -name '*.java' > "$OUT/sources.txt"
# Windows JDK 默认按 GBK 解码源码，而仓库里的中文字符串是 UTF-8，必须显式指定。
"$JAVA_HOME/bin/javac" --release 8 -nowarn -encoding UTF-8 \
  -cp "$PLATFORM${CP_SEP}$LIBS" \
  -d "$OUT/classes" @"$OUT/sources.txt"

echo "[4/6] dex"
(cd "$OUT/classes" && "$JAVA_HOME/bin/jar" cf "$OUT/classes.jar" .)
"$D8" --release --min-api 28 --lib "$PLATFORM" \
  --output "$OUT/dex" "$OUT/classes.jar" \
  "$SHIZUKU/api/classes.jar" "$SHIZUKU/aidl/classes.jar" \
  "$SHIZUKU/shared/classes.jar" "$SHIZUKU/provider/classes.jar"

echo "[5/6] package"
cp "$OUT/base.apk" "$OUT/app.apk"
(cd "$OUT/dex" && zip -q -X "$OUT/app.apk" classes.dex)
(cd "$ROOT/app" && zip -q -X "$OUT/app.apk" assets/runtime.size assets/runtime.bytes assets/seed/cordis.patch.yml assets/seed/node-addon-require-builtin-android.js assets/brand.svg assets/kokona-bg.jpg assets/kha-node-patch.cjs assets/official-settings-client.js assets/kha-setthings/package.json assets/kha-setthings/cordis.patch.yml assets/kha-setthings/lib/index.js assets/kha-setthings/lib/client.js assets/kunzstd)
(cd "$ROOT/app" && zip -0 -q -X "$OUT/app.apk" assets/runtime.tar.zst)

echo "[6/6] align + sign"
"$BT/zipalign" -f -p 4 "$OUT/app.apk" "$OUT/aligned.apk"
KEYSTORE="$BUILD/kokona.keystore"
if [ ! -f "$KEYSTORE" ]; then
  "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$KEYSTORE" -alias kokona \
    -storepass kokona -keypass kokona -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=KokonaHarness, OU=Kokona, O=Kokona, L=Tokyo, S=Tokyo, C=JP" >/dev/null 2>&1
fi
"$APKSIGNER" sign --ks "$KEYSTORE" --ks-pass pass:kokona --key-pass pass:kokona \
  --v1-signing-enabled true --v2-signing-enabled true \
  --out "$ROOT/KokonaHarness.apk" "$OUT/aligned.apk"

"$APKSIGNER" verify "$ROOT/KokonaHarness.apk"
ls -lh "$ROOT/KokonaHarness.apk"
