// اختبارات إلزامية لمحرك Excel والمتغيرات — تشغيل: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as XLSX from '../web/vendor/xlsx.mjs';
import { readWorkbook } from '../web/js/engine/sheet.js';
import { compactGrid, detectHeader, buildTable, analyzeColumns } from '../web/js/engine/table.js';
import { normalizePhone, splitPhones, buildRecipients } from '../web/js/engine/phone.js';
import { compile, render, formatDate, listVars } from '../web/js/engine/template.js';
import { countSms } from '../web/js/engine/sms.js';
import { decodeText, detectDelimiter } from '../web/js/engine/csv.js';
import { norm, toLatinDigits } from '../web/js/engine/text.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const S = (f) => path.join(ROOT, 'samples', f);

function load(file) {
  const wb = readWorkbook(XLSX, fs.readFileSync(S(file)), file, {});
  const sheet = [...wb.sheets].sort((a, b) => b.phones - a.phones)[0];
  const cg = compactGrid(sheet.grid);
  const det = detectHeader(cg.rows, {});
  const table = buildTable(cg, det.headerRow, det.headerRows);
  const cols = analyzeColumns(table, {});
  return { wb, sheet, cg, det, table, cols, origHeader: det.headerRow < 0 ? -1 : cg.rowIdx[det.headerRow] };
}
const colOf = (cols, type) => cols.filter((c) => c.type === type).map((c) => c.name);

/* ───────── 1) اكتشاف صف العناوين ───────── */
test('ملف 1: العناوين في الصف الأول + اقتراح الورقة التي فيها هواتف', () => {
  const r = load('1-headers-first-row.xlsx');
  assert.equal(r.wb.sheets[0].name, 'ملخص');
  assert.equal(r.sheet.name, 'المستفيدين');
  assert.equal(r.origHeader, 0);
  assert.equal(r.det.headerRows, 1);
  assert.equal(r.table.rows.length, 40, 'صف المجموع يُستبعد');
  assert.equal(r.table.removedTotals, 1);
});

test('ملف 2: تجاهل الشعار والعنوانين، العناوين في الصف 6', () => {
  const r = load('2-logo-and-titles.xlsx');
  assert.equal(r.origHeader, 5);
  assert.equal(r.det.headerRows, 1);
  assert.deepEqual(r.table.headers, ['م', 'اسم رب الأسرة', 'رقم الهوية', 'جوال', 'عدد الأفراد', 'المبلغ (شيكل)', 'المنطقة']);
  assert.equal(r.table.rows.length, 60, 'صف الإجمالي يُستبعد');
});

test('ملف 3: خلايا مدمجة وعناوين من صفين', () => {
  const r = load('3-merged-two-row-headers.xlsx');
  assert.equal(r.origHeader, 1);
  assert.equal(r.det.headerRows, 2);
  assert.ok(r.table.headers.includes('بيانات التواصل - جوال'));
  assert.ok(r.table.headers.includes('بيانات المستفيد - الاسم'));
  assert.equal(r.table.headers[0], 'م', 'عنوان مدموج رأسيًا لا يتكرر');
  assert.equal(r.table.headers.at(-1), 'المنطقة');
  // المنطقة المدمجة رأسيًا تُعبّأ في كل الصفوف
  const ai = r.table.headers.indexOf('المنطقة');
  assert.ok(r.table.rows.every((row) => row[ai]), 'كل الصفوف فيها منطقة بعد فك الدمج');
});

test('ملف 4: CSV بترميز Windows-1256 وفاصل ;', () => {
  const r = load('4-windows-1256.csv');
  assert.equal(r.wb.encoding, 'Windows-1256');
  assert.equal(r.wb.delimiter, ';');
  assert.equal(r.origHeader, 0);
  assert.deepEqual(r.table.headers, ['الاسم', 'رقم الموبايل', 'المبلغ', 'ملاحظات']);
});

test('بدون صف عناوين: أسماء تلقائية', () => {
  const grid = [['0599123456', 'محمد علي', 100], ['0567123456', 'سارة حسن', 200], ['0599000111', 'هدى سعيد', 300]];
  const cg = compactGrid(grid);
  const det = detectHeader(cg.rows, {});
  assert.equal(det.headerRow, -1);
  const t = buildTable(cg, -1);
  assert.deepEqual(t.headers, ['عمود 1', 'عمود 2', 'عمود 3']);
  assert.equal(t.rows.length, 3);
});

/* ───────── 2) اكتشاف عمود الهاتف والاسم ───────── */
test('اكتشاف أعمدة الهاتف والاسم في كل الملفات', () => {
  const exp = {
    '1-headers-first-row.xlsx': { phone: ['رقم الجوال'], name: ['الاسم'] },
    '2-logo-and-titles.xlsx': { phone: ['جوال'], name: ['اسم رب الأسرة'] },
    '3-merged-two-row-headers.xlsx': { phone: ['بيانات التواصل - جوال', 'بيانات التواصل - جوال بديل'], name: ['بيانات المستفيد - الاسم'] },
    '4-windows-1256.csv': { phone: ['رقم الموبايل'], name: ['الاسم'] },
  };
  for (const [f, e] of Object.entries(exp)) {
    const { cols } = load(f);
    assert.deepEqual(colOf(cols, 'phone'), e.phone, f);
    assert.deepEqual(colOf(cols, 'name'), e.name, f);
    for (const c of cols.filter((c) => c.type === 'phone')) assert.equal(c.confidence, 'high', `${f}: ${c.name}`);
  }
  const { cols } = load('1-headers-first-row.xlsx');
  assert.deepEqual(colOf(cols, 'id'), ['رقم الهوية']);
  assert.deepEqual(colOf(cols, 'amount'), ['المبلغ']);
  assert.deepEqual(colOf(cols, 'date'), ['تاريخ الصرف']);
  assert.deepEqual(colOf(cols, 'notes'), ['ملاحظات']);
});

test('إحصائيات العمود: الامتلاء والتكرار والأمثلة', () => {
  const { cols } = load('1-headers-first-row.xlsx');
  const p = cols.find((c) => c.type === 'phone');
  assert.equal(p.fill, 1);
  assert.equal(p.duplicates, 1);
  assert.equal(p.examples.length, 3);
  const a = cols.find((c) => c.type === 'amount');
  assert.ok(a.fill < 1 && a.fill > 0.8);
});

/* ───────── 3) تنظيف الأرقام ───────── */
test('تطبيع أرقام الهواتف', () => {
  const ok = (v, local, intl) => {
    const r = normalizePhone(v);
    assert.ok(r.ok, `${v}: ${r.reason}`);
    assert.equal(r.local, local, String(v));
    if (intl) assert.equal(r.intl, intl);
  };
  ok('0599123456', '0599123456', '+970599123456');
  ok(599123457, '0599123457');
  ok('+970 56 712 3456', '0567123456', '+970567123456');
  ok('٠٥٩٩١٢٣٤٥٨', '0599123458');
  ok('۰۵۶۹۸۷۶۵۴۳', '0569876543');
  ok('972-59-912-3459', '0599123459', '+972599123459');
  ok('00970599123460', '0599123460');
  ok(970599123460, '0599123460');
  ok('9.70599123461E+11', '0599123461');
  ok('(059) 912-3462', '0599123462');
  const bad = (v, reasonPart) => {
    const r = normalizePhone(v);
    assert.equal(r.ok, false, String(v));
    if (reasonPart) assert.match(r.reason, reasonPart);
  };
  bad('12345', /قصير/);
  bad('082345678', /أرضي/);
  bad('9.70599E+11', /علمية/);
  bad('05991234567890', /طويل|مفتاح/);
  bad('', /فارغة/);
  bad('abc', /حروف/);
  bad('+1 202 555 0143', /مفتاح/);
  // صيغة الإرسال الدولية
  assert.equal(normalizePhone('0599123456', { format: 'intl' }).send, '+970599123456');
  assert.equal(normalizePhone('0599123456', { format: 'local' }).send, '0599123456');
});

test('خلية فيها رقمان تُقسم تلقائيًا', () => {
  assert.deepEqual(splitPhones('0599111222 / 0567333444'), ['0599111222', '0567333444']);
  assert.deepEqual(splitPhones('0599111222 - 0567333444').length, 2);
  assert.deepEqual(splitPhones('0599111222,0567333444').length, 2);
  assert.deepEqual(splitPhones('0599111222 و 0567333444').length, 2);
  assert.deepEqual(splitPhones('05991112220567333444'), ['0599111222', '0567333444']);
  assert.deepEqual(splitPhones('059-911-1222'), ['059-911-1222']);
});

test('تقرير المستلمين: صالح، غير صالح، مكرر، قائمة سوداء', () => {
  const { table, cols } = load('1-headers-first-row.xlsx');
  const pc = cols.filter((c) => c.type === 'phone').map((c) => c.index);
  const res = buildRecipients(table.rows, pc, 'both', {}, new Set(['599123459']));
  // الخلية ذات الرقمين تنتج مستلمين اثنين
  assert.ok(res.valid.some((v) => v.phone === '0599111222'));
  assert.ok(res.valid.some((v) => v.phone === '0567333444'));
  assert.equal(res.duplicates.length, 1);
  assert.equal(res.duplicates[0].phone, '0599123456');
  assert.equal(res.blocked.length, 1);
  assert.equal(res.invalid.length, 3); // 12345 + أرضي + صيغة علمية فاقدة للدقة
  // الافتراضي: المكرر يبقى (عدة عائلات على نفس الرقم) مع تنبيه فقط
  assert.equal(res.duplicates[0].kept, true);
  assert.equal(res.valid.filter((v) => v.phone === '0599123456').length, 2, 'الرقم المكرر يُرسل لكل صف');
  assert.ok(res.valid.filter((v) => v.phone === '0599123456').every((v) => v.shared === 2));
  assert.equal(res.duplicates[0].shared, 2);
  assert.equal(res.sharedGroups, 1);
  assert.equal(res.valid.length + res.invalid.length + res.blocked.length, 41);
  // وضع "مرة واحدة لكل رقم"
  const skip = buildRecipients(table.rows, pc, 'both', {}, new Set(['599123459']), 'skip');
  assert.equal(skip.duplicates[0].kept, false);
  assert.equal(skip.valid.length, res.valid.length - 1);
  assert.equal(skip.valid.length + skip.invalid.length + skip.duplicates.length + skip.blocked.length, 41);
});

test('عدة عائلات على نفس الرقم: كلهم يبقون، ونفس الرقم في نفس الصف مرة واحدة', () => {
  const rows = [
    ['أحمد', '0599000001', ''],
    ['محمود', '0599000001', ''],
    ['سعيد', '+970599000001', ''],
    ['خالد', '0599000001', '0599000001'],
    ['علي', '0599000002', '0599000001'],
  ];
  const r = buildRecipients(rows, [1, 2], 'both');
  assert.equal(r.valid.length, 6); // 4 صفوف للرقم 1 + علي برقميه
  assert.equal(r.valid.filter((v) => v.row === 3).length, 1, 'خالد مرة واحدة رغم تكرار الرقم في صفه');
  assert.equal(r.valid.find((v) => v.row === 0).shared, 5);
  assert.equal(r.valid.find((v) => v.phone === '0599000002').shared, 1);
  assert.equal(r.sharedGroups, 1);
  assert.equal(r.invalid.length, 0);
  const single = buildRecipients(rows, [1], 'single');
  assert.equal(single.valid.length, 5);
  assert.equal(single.duplicates.length, 3);
});

test('أكثر من عمود هاتف: الأول المتوفر / الإرسال للاثنين', () => {
  const { table, cols } = load('3-merged-two-row-headers.xlsx');
  const pc = cols.filter((c) => c.type === 'phone').map((c) => c.index);
  const first = buildRecipients(table.rows, pc, 'first');
  const both = buildRecipients(table.rows, pc, 'both');
  const single = buildRecipients(table.rows, pc, 'single');
  assert.ok(first.valid.length > single.valid.length, 'الأول المتوفر يغطي صفوفًا بلا جوال أساسي');
  assert.ok(both.valid.length > first.valid.length);
  assert.equal(new Set(first.valid.map((v) => v.row)).size, first.valid.length, 'رقم واحد لكل صف');
  const noPhone = table.rows.filter((r) => pc.every((c) => r[c] == null)).length;
  assert.ok(noPhone >= 1);
  assert.equal(first.invalid.length, noPhone, 'خطأ واحد لكل صف بلا أي رقم');
});

/* ───────── 4) المتغيرات والصيغ المتقدمة ───────── */
test('تعويض المتغيرات بالصيغ المتقدمة', () => {
  const headers = ['الاسم الرباعي', 'المبلغ', 'تاريخ الصرف', 'العنوان'];
  const row = ['عبد الله محمد أحمد النجار', 1250.5, 46371, null];
  const now = new Date(2026, 11, 11, 9, 5);
  const t = '{{الاسم الرباعي|الأول}} مبلغ {{المبلغ|رقم}} بتاريخ {{تاريخ الصرف|تاريخ}} في {{العنوان|افتراضي:مقر الجمعية}} #{{رقم_الصف}} {{التاريخ_اليوم}} {{الوقت}}';
  const r = render(t, headers, row, 7, now);
  assert.equal(r.text, 'عبد الله مبلغ 1,250.5 بتاريخ 15/12/2026 في مقر الجمعية #7 11/12/2026 09:05');
  assert.deepEqual(r.empty, []);
  // مطابقة مرنة للأسماء (همزات/تاء مربوطة/مسافات)
  const r2 = render('مرحبا {{ الأسم الرباعى | الاول }}', headers, row, 1, now);
  assert.equal(r2.text, 'مرحبا عبد الله');
  // قيمة فارغة بدون افتراضي
  const r3 = render('{{العنوان}}', headers, row, 1, now);
  assert.deepEqual(r3.empty, ['العنوان']);
  // متغير غير موجود + اقتراح أقرب عمود
  const c = compile('{{المبلع}} {{مجهول تماما}}', headers);
  assert.equal(c.unknown.length, 2);
  assert.equal(c.unknown[0].suggest, 'المبلغ');
  // تاريخ Date و نصي
  assert.equal(formatDate(new Date(Date.UTC(2026, 0, 5))), '05/01/2026');
  assert.equal(formatDate('2026-03-09'), '09/03/2026');
  assert.equal(formatDate('9/3/2026'), '09/03/2026');
  assert.equal(listVars('{{a|رقم}} و {{b}}').length, 2);
});

test('المتغيرات على ملف حقيقي (تاريخ Excel + مبلغ)', () => {
  const { table } = load('1-headers-first-row.xlsx');
  const c = compile('السيد/ة {{الاسم|الأول}}، صرف {{المبلغ|رقم|افتراضي:—}} شيكل يوم {{تاريخ الصرف|تاريخ}}', table.headers);
  assert.equal(c.unknown.length, 0);
  const r = c.render(table.rows[0], 1);
  assert.match(r.text, /^السيد\/ة محمد، صرف [\d,.]+ شيكل يوم 15\/12\/2026$/);
  const emptyAmt = table.rows.findIndex((x) => x[3] == null);
  assert.match(c.render(table.rows[emptyAmt], 1).text, /صرف — شيكل/);
});

/* ───────── 5) حساب الأجزاء ───────── */
test('حساب الأحرف والأجزاء GSM-7 / UCS-2', () => {
  assert.deepEqual([countSms('a'.repeat(160)).segments, countSms('a'.repeat(160)).encoding], [1, 'GSM-7']);
  assert.equal(countSms('a'.repeat(161)).segments, 2);
  assert.equal(countSms('a'.repeat(306)).segments, 2);
  assert.equal(countSms('a'.repeat(307)).segments, 3);
  assert.equal(countSms('€'.repeat(80)).units, 160);
  assert.equal(countSms('€'.repeat(80)).segments, 1);
  assert.equal(countSms('€'.repeat(81)).segments, 2);
  // رموز موسعة لا تنقسم بين جزأين
  assert.equal(countSms('a'.repeat(152) + '€').segments, 1);
  assert.equal(countSms('a'.repeat(159) + '€').segments, 2);
  assert.equal(countSms('a'.repeat(152) + '€' + 'a'.repeat(10)).segments, 2);
  assert.equal(countSms('ب'.repeat(70)).segments, 1);
  assert.equal(countSms('ب'.repeat(70)).encoding, 'UCS-2');
  assert.equal(countSms('ب'.repeat(71)).segments, 2);
  assert.equal(countSms('ب'.repeat(134)).segments, 2);
  assert.equal(countSms('ب'.repeat(135)).segments, 3);
  assert.equal(countSms('hello ب').encoding, 'UCS-2');
  assert.equal(countSms('').segments, 0);
});

test('إجمالي الأجزاء = مجموع أجزاء كل رسالة بعد التعويض', () => {
  const headers = ['الاسم'];
  const rows = [['أ'], ['ب'.repeat(80)], ['ج'.repeat(200)]];
  const c = compile('مرحبا {{الاسم}}', headers);
  const total = rows.reduce((s, r) => s + countSms(c.render(r).text).segments, 0);
  assert.equal(total, 1 + 2 + 4);
});

/* ───────── أدوات ───────── */
test('تطبيع النصوص العربية للمقارنة', () => {
  assert.equal(norm('  الإسْمُ   الرُّباعيّ '), 'الاسم الرباعي');
  assert.equal(norm('رقم الهويـــة'), 'رقم الهويه');
  assert.equal(toLatinDigits('٠١٢٣٤٥٦٧٨٩ ۰۱۲۳'), '0123456789 0123');
});

test('اكتشاف الترميز والفاصل', () => {
  assert.equal(decodeText(new TextEncoder().encode('اسم,جوال')).encoding, 'UTF-8');
  assert.equal(decodeText(new Uint8Array([0xc7, 0xd3, 0xe3])).text, 'اسم');
  assert.equal(detectDelimiter('a\tb\tc\n1\t2\t3'), '\t');
  assert.equal(detectDelimiter('a;b;c\n"1,5";2;3'), ';');
  assert.equal(detectDelimiter('a,b,c\n1,2,3'), ',');
});

test('أداء: 50,000 صف (تحليل + تعويض + عدّ أجزاء)', () => {
  const grid = [['#', 'الاسم', 'الجوال', 'المبلغ']];
  for (let i = 0; i < 50000; i++) grid.push([i + 1, `محمد أحمد ${i}`, `059${String(1000000 + i)}`, 100 + i]);
  const t0 = Date.now();
  const cg = compactGrid(grid);
  const det = detectHeader(cg.rows, {});
  const table = buildTable(cg, det.headerRow, det.headerRows);
  const cols = analyzeColumns(table, {});
  const rec = buildRecipients(table.rows, [2], 'single');
  const c = compile('مرحبا {{الاسم|الأول}} رصيدك {{المبلغ|رقم}}', table.headers);
  let seg = 0;
  for (const v of rec.valid) seg += countSms(c.render(table.rows[v.row]).text).segments;
  const ms = Date.now() - t0;
  assert.equal(det.headerRow, 0);
  assert.equal(cols[2].type, 'phone');
  assert.equal(rec.valid.length, 50000);
  assert.equal(seg, 50000);
  assert.ok(ms < 8000, `took ${ms}ms`);
  console.log(`    50k rows processed in ${ms}ms`);
});
