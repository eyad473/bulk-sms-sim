#!/usr/bin/env bash
# ينزّل المكتبات الخارجية (SheetJS + خط IBM Plex Sans Arabic) إلى web/vendor
# يُستخدم محليًا، وفي Cloudflare Pages، وفي GitHub Actions.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VENDOR="$ROOT/web/vendor"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

XLSX_VER="0.18.5"
FONT_PKG="@fontsource/ibm-plex-sans-arabic"
FONT_VER="${FONT_VER:-5}"

mkdir -p "$VENDOR/fonts"

echo "› SheetJS xlsx@$XLSX_VER"
( cd "$TMP" && npm pack "xlsx@$XLSX_VER" --silent >/dev/null )
mkdir -p "$TMP/xlsx" && tar -xzf "$TMP"/xlsx-*.tgz -C "$TMP/xlsx"
cp "$TMP/xlsx/package/xlsx.mjs" "$VENDOR/xlsx.mjs"
cp "$TMP/xlsx/package/LICENSE" "$VENDOR/xlsx.LICENSE"

EXCELJS_VER="4.4.0"
echo "› exceljs@$EXCELJS_VER (تقارير Excel منسقة)"
( cd "$TMP" && npm pack "exceljs@$EXCELJS_VER" --silent >/dev/null )
mkdir -p "$TMP/exceljs" && tar -xzf "$TMP"/exceljs-*.tgz -C "$TMP/exceljs"
cp "$TMP/exceljs/package/dist/exceljs.min.js" "$VENDOR/exceljs.min.js"
cp "$TMP/exceljs/package/LICENSE" "$VENDOR/exceljs.LICENSE"

ANIME_VER="5.0.1"
echo "› animejs@$ANIME_VER (حركات شاشة الترحيب، MIT)"
( cd "$TMP" && npm pack "animejs@$ANIME_VER" --silent >/dev/null )
mkdir -p "$TMP/anime" && tar -xzf "$TMP"/animejs-*.tgz -C "$TMP/anime"
cp "$TMP/anime/package/dist/bundles/anime.esm.min.js" "$VENDOR/anime.esm.min.js"
cp "$TMP/anime/package/LICENSE.md" "$VENDOR/anime.LICENSE"

RUQAA_VER="5.3.1"
echo "› @fontsource/aref-ruqaa@$RUQAA_VER (خط اسم أبو عمر البيك، OFL)"
( cd "$TMP" && npm pack "@fontsource/aref-ruqaa@$RUQAA_VER" --silent >/dev/null )
mkdir -p "$TMP/ruqaa" && tar -xzf "$TMP"/fontsource-aref-ruqaa-*.tgz -C "$TMP/ruqaa"
cp "$TMP/ruqaa/package/files/aref-ruqaa-arabic-700-normal.woff2" "$VENDOR/fonts/aref-ruqaa-arabic-700-normal.woff2"
cp "$TMP/ruqaa/package/LICENSE" "$VENDOR/fonts/aref-ruqaa.LICENSE"

echo "› $FONT_PKG@$FONT_VER"
( cd "$TMP" && npm pack "$FONT_PKG@$FONT_VER" --silent >/dev/null )
mkdir -p "$TMP/font" && tar -xzf "$TMP"/fontsource-ibm-plex-sans-arabic-*.tgz -C "$TMP/font"
FDIR="$TMP/font/package/files"

CSS="$VENDOR/fonts/fonts.css"
: > "$CSS"
for W in 300 400 500 600 700; do
  for S in arabic latin; do
    F="ibm-plex-sans-arabic-$S-$W-normal.woff2"
    if [ -f "$FDIR/$F" ]; then
      cp "$FDIR/$F" "$VENDOR/fonts/$F"
      if [ "$S" = "arabic" ]; then
        RANGE="U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0898-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC"
      else
        RANGE="U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+2074,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD"
      fi
      cat >> "$CSS" <<EOF
@font-face{font-family:"IBM Plex Sans Arabic";font-style:normal;font-display:swap;font-weight:$W;src:url("./$F") format("woff2");unicode-range:$RANGE}
EOF
    fi
  done
done
cp "$TMP/font/package/LICENSE" "$VENDOR/fonts/LICENSE" 2>/dev/null || true

# نسخ الملفات التجريبية لتعمل من الواجهة ("جرّب ملفًا تجريبيًا")
mkdir -p "$ROOT/web/samples"
cp "$ROOT"/samples/*.xlsx "$ROOT"/samples/*.csv "$ROOT/web/samples/" 2>/dev/null || true

echo "✓ vendor جاهز في web/vendor"
ls -1 "$VENDOR" "$VENDOR/fonts"
