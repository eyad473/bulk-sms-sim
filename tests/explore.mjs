import fs from 'fs';
import * as XLSX from '../web/vendor/xlsx.mjs';
import { readWorkbook } from '../web/js/engine/sheet.js';
import { compactGrid, detectHeader, buildTable, analyzeColumns } from '../web/js/engine/table.js';
for (const f of fs.readdirSync('samples')) {
  const buf = fs.readFileSync('samples/'+f);
  const wb = readWorkbook(XLSX, buf, f, {});
  console.log('\n===', f, wb.encoding||'', JSON.stringify(wb.delimiter||''), wb.sheets.map(s=>`${s.name}:${s.rows}r/${s.phones}p`).join(' | '));
  const s = [...wb.sheets].sort((a,b)=>b.phones-a.phones)[0];
  const cg = compactGrid(s.grid);
  const det = detectHeader(cg.rows, {});
  console.log('header', det.headerRow, 'rows', det.headerRows, 'orig', cg.rowIdx[det.headerRow], det.scores.slice(0,8).map(x=>x.score).join(','));
  const t = buildTable(cg, det.headerRow, det.headerRows);
  console.log('headers:', t.headers.join(' | '), ' data:', t.rows.length, 'totals removed', t.removedTotals);
  for (const c of analyzeColumns(t, {})) console.log('  ', c.name.padEnd(22), c.type, c.confidence, c.score, 'h',c.headerScore,'c',c.contentScore, 'fill', c.fill.toFixed(2), c.examples.join(' ; '));
}
