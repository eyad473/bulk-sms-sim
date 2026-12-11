#!/usr/bin/env bash
# يجهّز ملفات التحديث الداخلي لكل إصدار:
#   web.zip      حزمة الواجهة (تُطبّق داخل التطبيق بدون إعادة تثبيت)
#   update.json  البيان: النسخة، روابط الملفات، البصمات، توقيع الحزمة، وما الجديد
# التوقيع بمفتاح توقيع التطبيق نفسه (RSA/SHA-256)؛ التطبيق يرفض أي حزمة لا يطابق توقيعها شهادته.
#
# المتغيرات: RUN (رقم الإصدار) REPO (owner/name) APK (مسار rasael.apk)
#            KEYSTORE_FILE KEYSTORE_PASSWORD [KEY_ALIAS]
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="${OUT:-$ROOT/dist}"
mkdir -p "$OUT"
: "${RUN:?}" "${REPO:?}" "${APK:?}" "${KEYSTORE_FILE:?}" "${KEYSTORE_PASSWORD:?}"
OUT="$(cd "$OUT" && pwd)"                                  # مسارات مطلقة (نغيّر المجلد أثناء الضغط)
APK="$(cd "$(dirname "$APK")" && pwd)/$(basename "$APK")"
TAG="v1.0.$RUN"
BRIDGE=$(grep -oP 'BRIDGE_API = \K[0-9]+' "$ROOT/android/app/src/main/java/ps/rasael/sms/Updater.java")

# 1) حزمة الواجهة (version.json كُتب مسبقًا بنفس رقم الإصدار)
rm -f "$OUT/web.zip"
( cd "$ROOT/web" && zip -q -r -X "$OUT/web.zip" . -x '*.DS_Store' )

# 2) التوقيع بالمفتاح الخاص من مخزن المفاتيح
KEY="$(mktemp)"
trap 'rm -f "$KEY"' EXIT
openssl pkcs12 -in "$KEYSTORE_FILE" -nocerts -nodes -passin env:KEYSTORE_PASSWORD -out "$KEY" 2>/dev/null \
  || openssl pkcs12 -legacy -in "$KEYSTORE_FILE" -nocerts -nodes -passin env:KEYSTORE_PASSWORD -out "$KEY"
openssl dgst -sha256 -sign "$KEY" -out "$OUT/web.zip.sig" "$OUT/web.zip"
# تحقق ذاتي بالشهادة العامة قبل النشر
openssl pkcs12 -in "$KEYSTORE_FILE" -nokeys -passin env:KEYSTORE_PASSWORD 2>/dev/null | openssl x509 -pubkey -noout > "$OUT/pub.pem" \
  || openssl pkcs12 -legacy -in "$KEYSTORE_FILE" -nokeys -passin env:KEYSTORE_PASSWORD | openssl x509 -pubkey -noout > "$OUT/pub.pem"
openssl dgst -sha256 -verify "$OUT/pub.pem" -signature "$OUT/web.zip.sig" "$OUT/web.zip"

# 3) البيان
NOTES="$(git -C "$ROOT" log -1 --format=%B | grep -v -E '^(Co-Authored-By|Claude-Session):' || true)"
export NOTES TAG BRIDGE OUT APK RUN REPO
python3 - <<'PY'
import hashlib, json, os, base64, time
out, apk = os.environ['OUT'], os.environ['APK']
def sha(p): return hashlib.sha256(open(p, 'rb').read()).hexdigest()
base = f"https://github.com/{os.environ['REPO']}/releases/download/{os.environ['TAG']}"
lines = [l.strip() for l in os.environ.get('NOTES', '').splitlines()]
title = next((l for l in lines if l), '')
notes = [l[2:].strip() for l in lines[1:] if l.startswith('- ')]
m = {
    'versionCode': int(os.environ['RUN']),
    'versionName': os.environ['TAG'][1:],
    'published': int(time.time() * 1000),
    'title': title,
    'notes': notes,
    'apk': {'url': f'{base}/rasael.apk', 'sha256': sha(apk), 'size': os.path.getsize(apk)},
    'web': {
        'version': int(os.environ['RUN']),
        'bridge': int(os.environ['BRIDGE']),
        'url': f'{base}/web.zip',
        'sha256': sha(f'{out}/web.zip'),
        'size': os.path.getsize(f'{out}/web.zip'),
        'sig': base64.b64encode(open(f'{out}/web.zip.sig', 'rb').read()).decode(),
    },
}
json.dump(m, open(f'{out}/update.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps({k: m[k] for k in ('versionCode', 'versionName', 'title')}, ensure_ascii=False), len(notes), 'notes')
PY
rm -f "$OUT/pub.pem" "$OUT/web.zip.sig"
ls -la "$OUT"
