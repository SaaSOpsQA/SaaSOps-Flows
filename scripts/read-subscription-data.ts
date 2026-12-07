import * as XLSX from 'xlsx';
import * as path from 'path';

const filePath = path.resolve(process.cwd(), 'test-data', 'Subscription data.xlsx');
const workbook = XLSX.readFile(filePath);

console.log('=== SHEET NAMES ===');
console.log(workbook.SheetNames);

for (const sheetName of workbook.SheetNames) {
  console.log(`\n=== SHEET: "${sheetName}" ===`);
  const worksheet = workbook.Sheets[sheetName];
  const data = XLSX.utils.sheet_to_json(worksheet, { defval: '', raw: false });
  console.log(`Row count: ${data.length}`);
  if (data.length > 0) {
    console.log('Headers:', Object.keys(data[0] as object));
    console.log('First row:', JSON.stringify(data[0], null, 2));
    if (data.length > 1) {
      console.log('Second row:', JSON.stringify(data[1], null, 2));
    }
  }
}
