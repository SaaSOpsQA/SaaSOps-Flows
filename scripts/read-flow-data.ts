import * as XLSX from 'xlsx';
import * as path from 'path';

const filePath = path.resolve(process.cwd(), 'test-data', 'flow-data.xlsx');
const wb = XLSX.readFile(filePath);

for (const sheetName of wb.SheetNames) {
  console.log(`\n=== SHEET: ${sheetName} ===`);
  const ws = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1, defval: '' });
  rows.forEach((row, i) => {
    console.log(`[${i}] ${JSON.stringify(row)}`);
  });
}
