import * as XLSX from 'xlsx';
import * as path from 'path';

const filePath = path.resolve(process.cwd(), 'test-data', 'Subscription data.xlsx');
const workbook = XLSX.readFile(filePath);

console.log('╔══════════════════════════════════════════════════════════════╗');
console.log('║       SUBSCRIPTION DATA.XLSX — FULL ANALYSIS                ║');
console.log('╚══════════════════════════════════════════════════════════════╝');
console.log(`\nSheets: [${workbook.SheetNames.join(', ')}]\n`);

for (const sheetName of workbook.SheetNames) {
  console.log(`\n${'═'.repeat(70)}`);
  console.log(`  SHEET: "${sheetName}"`);
  console.log(`${'═'.repeat(70)}`);

  const worksheet = workbook.Sheets[sheetName];
  
  // Get raw array-of-arrays to see true structure
  const rawRows = XLSX.utils.sheet_to_json<string[]>(worksheet, { header: 1, defval: '', raw: false });
  
  console.log(`\nTotal rows (including headers): ${rawRows.length}`);
  console.log(`Total columns: ${rawRows[0]?.length || 0}`);
  
  // Print header rows (first 2 rows are usually headers in this file)
  console.log(`\n─── ROW 1 (Category Headers) ───`);
  if (rawRows[0]) {
    const row = rawRows[0] as string[];
    row.forEach((cell, i) => {
      if (cell && cell.trim()) {
        console.log(`  Col[${i}]: "${cell.trim()}"`);
      }
    });
  }

  console.log(`\n─── ROW 2 (Sub-Headers / Column Labels) ───`);
  if (rawRows[1]) {
    const row = rawRows[1] as string[];
    row.forEach((cell, i) => {
      if (cell && cell.trim()) {
        console.log(`  Col[${i}]: "${cell.trim().substring(0, 60)}"`);
      }
    });
  }

  // Print data rows
  console.log(`\n─── DATA ROWS ───`);
  for (let r = 2; r < rawRows.length; r++) {
    const row = rawRows[r] as string[];
    // Check if this is a non-empty data row
    const hasData = row.some((cell, i) => i < 5 && cell && cell.trim().length > 0);
    if (!hasData) continue;

    console.log(`\n┌── Row ${r + 1} ──────────────────────────────────────────`);
    row.forEach((cell, i) => {
      if (cell && cell.trim()) {
        const val = cell.trim();
        // Truncate long values but show enough to understand
        const display = val.length > 150 ? val.substring(0, 150) + '...' : val;
        console.log(`│  Col[${i}]: ${display}`);
      }
    });
    console.log(`└${'─'.repeat(55)}`);
  }
}
