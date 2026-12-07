import * as XLSX from 'xlsx';
import * as path from 'path';

const filePath = path.resolve(process.cwd(), 'test-data', 'Subscription data.xlsx');
const workbook = XLSX.readFile(filePath);
const worksheet = workbook.Sheets['AtlasIQ'];
const rawRows = XLSX.utils.sheet_to_json<string[]>(worksheet, { header: 1, defval: '', raw: false });

console.log('╔══════════════════════════════════════════════════════════════╗');
console.log('║           SHEET: "AtlasIQ" — FULL DATA DUMP                 ║');
console.log('╚══════════════════════════════════════════════════════════════╝');
console.log(`\nTotal rows: ${rawRows.length}, Columns: ${rawRows[0]?.length || 0}\n`);

// Row 1 = category headers
console.log(`─── ROW 1 (Category Headers) ───`);
const row1 = rawRows[0] as string[];
row1.forEach((cell, i) => { if (cell?.trim()) console.log(`  Col[${i}]: "${cell.trim()}"`) });

// Row 2 = sub-headers
console.log(`\n─── ROW 2 (Column Labels) ───`);
const row2 = rawRows[1] as string[];
row2.forEach((cell, i) => { if (cell?.trim()) console.log(`  Col[${i}]: "${cell.trim().substring(0, 80)}"`) });

// Data rows
for (let r = 2; r < rawRows.length; r++) {
  const row = rawRows[r] as string[];
  const hasContent = row.some(c => c?.trim().length > 0);
  if (!hasContent) continue;

  console.log(`\n┌── Row ${r + 1} ──────────────────────────────────────`);
  row.forEach((cell, i) => {
    if (cell?.trim()) {
      const val = cell.trim();
      const display = val.length > 200 ? val.substring(0, 200) + '...[TRUNCATED]' : val;
      console.log(`│  Col[${i}]: ${display}`);
    }
  });
  console.log(`└${'─'.repeat(50)}`);
}
