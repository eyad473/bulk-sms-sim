// قراءة CSV/TSV: اكتشاف الترميز (UTF-8 / UTF-16 / Windows-1256) والفاصل

export function decodeText(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8[0] === 0xef && u8[1] === 0xbb && u8[2] === 0xbf) return { text: new TextDecoder('utf-8').decode(u8.subarray(3)), encoding: 'UTF-8' };
  if (u8[0] === 0xff && u8[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(u8.subarray(2)), encoding: 'UTF-16LE' };
  if (u8[0] === 0xfe && u8[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(u8.subarray(2)), encoding: 'UTF-16BE' };
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(u8), encoding: 'UTF-8' };
  } catch {
    try {
      return { text: new TextDecoder('windows-1256').decode(u8), encoding: 'Windows-1256' };
    } catch {
      return { text: decode1256(u8), encoding: 'Windows-1256' };
    }
  }
}

// جدول احتياطي لـ Windows-1256 (للمتصفحات التي لا تدعمه في TextDecoder)
const CP1256_HIGH = "€پ‚ƒ„…†‡ˆ‰ٹ‹Œچژڈگ‘’“”•–—ک™ڑ›œ‌‍ں ،¢£¤¥¦§¨©ھ«¬­®¯°±²³´µ¶·¸¹؛»¼½¾؟ہءآأؤإئابةتثجحخدذرزسشصض×طظعغـفقكàلâمنهوçèéêëىيîïًٌٍَôُِ÷ّùْûü‎‏ے";
function decode1256(u8) {
  let s = '';
  for (const b of u8) s += b < 0x80 ? String.fromCharCode(b) : CP1256_HIGH[b - 0x80] || '�';
  return s;
}

export function detectDelimiter(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 30);
  const cands = [',', ';', '\t', '|'];
  let best = ',', bestScore = -1;
  for (const d of cands) {
    const counts = lines.map((l) => countOutsideQuotes(l, d));
    const nonZero = counts.filter((c) => c > 0);
    if (!nonZero.length) continue;
    // تفضيل الفاصل الذي يظهر بعدد ثابت في أغلب الأسطر
    const freq = {};
    nonZero.forEach((c) => (freq[c] = (freq[c] || 0) + 1));
    const [mode, modeCount] = Object.entries(freq).sort((a, b) => b[1] - a[1])[0];
    const score = (modeCount / lines.length) * 10 + Math.min(+mode, 20) * 0.1 + nonZero.length / lines.length;
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}

function countOutsideQuotes(line, d) {
  let q = false, n = 0;
  for (const ch of line) { if (ch === '"') q = !q; else if (ch === d && !q) n++; }
  return n;
}

/** محلل CSV متوافق مع RFC 4180 */
export function parseCsv(text, delim) {
  const rows = [];
  let row = [], field = '', q = false, i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        q = false; i++; continue;
      }
      field += ch; i++; continue;
    }
    if (ch === '"' && field === '') { q = true; i++; continue; }
    if (ch === delim) { row.push(field); field = ''; i++; continue; }
    if (ch === '\r') { i++; continue; }
    if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    field += ch; i++;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.map((r) => r.map((c) => (c.trim() === '' ? null : c.trim())));
}

export function readCsv(bytes, nameHint = '') {
  const { text, encoding } = decodeText(bytes);
  const delim = /\.tsv$/i.test(nameHint) ? '\t' : detectDelimiter(text);
  return { rows: parseCsv(text, delim), encoding, delimiter: delim };
}
