import * as XLSX from 'xlsx-js-style';
import * as path from 'path';

/**
 * Inserts a "Tenant Lifecycle Plugin" section into the FlowData sheet
 * BEFORE the "Subscription Plan" section — WITHOUT losing existing data.
 *
 * Reads the current sheet as array-of-arrays, splices in the new rows,
 * and re-applies styling to the whole sheet.
 */

const filePath = path.resolve(process.cwd(), 'test-data', 'flow-data.xlsx');
const wb = XLSX.readFile(filePath);

// ─── Styles (must match generator) ─────────────────────────────
const headerStyle = {
  font: { bold: true, color: { rgb: 'FFFFFF' }, sz: 12 },
  fill: { fgColor: { rgb: '1F4E78' } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: thinBorder(),
};
const sectionStyle = {
  font: { bold: true, color: { rgb: '000000' }, sz: 11 },
  fill: { fgColor: { rgb: 'FFC000' } },
  alignment: { horizontal: 'left', vertical: 'center' },
  border: thinBorder(),
};
const fieldNameStyle = {
  font: { bold: true, color: { rgb: '333333' }, sz: 10 },
  fill: { fgColor: { rgb: 'F2F2F2' } },
  border: thinBorder(),
};
const enterValueStyle = {
  fill: { fgColor: { rgb: 'C6EFCE' } },
  border: thinBorder(),
};
const emptyOtherFlowStyle = {
  fill: { fgColor: { rgb: 'FFFFFF' } },
  border: thinBorder(),
};

function thinBorder() {
  const side = { style: 'thin', color: { rgb: 'BFBFBF' } };
  return { top: side, bottom: side, left: side, right: side };
}

// ─── Read FlowData as array-of-arrays ──────────────────────────
const ws = wb.Sheets['FlowData'];
const rows = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1, defval: '' }) as (string | number)[][];

// New rows to insert (Tenant Lifecycle Plugin section)
const newRows: (string | number)[][] = [
  ['▼ Tenant Lifecycle Plugin', '', '', ''],
  ['Plugin Name', '', '', ''],
  ['Plugin Version', '', '', ''],
  ['Plugin Proceed', 'true', '', ''],
];

// Find the index of the "▼ Subscription Plan" section row
const subscriptionIndex = rows.findIndex(r =>
  typeof r[0] === 'string' && r[0].includes('Subscription Plan')
);

if (subscriptionIndex === -1) {
  console.error('Could not find "Subscription Plan" section — aborting to avoid data loss.');
  process.exit(1);
}

// Insert new rows before the Subscription Plan section
rows.splice(subscriptionIndex, 0, ...newRows);

// ─── Rebuild the sheet with styles ─────────────────────────────
const newWs = XLSX.utils.aoa_to_sheet(rows);
newWs['!cols'] = [{ wch: 40 }, { wch: 58 }, { wch: 28 }, { wch: 28 }];

// Fields that are auto-filled (grey italic) — keep list minimal
const autoValueFields = new Set(['Flow Type', 'Sub Flow', 'Activate SaaSOps Service', 'Blueprint Proceed', 'Subscription URL', 'Plugin Proceed']);

const autoValueStyle = {
  font: { italic: true, color: { rgb: '808080' } },
  fill: { fgColor: { rgb: 'D9D9D9' } },
  border: thinBorder(),
};

for (let r = 0; r < rows.length; r++) {
  for (let c = 0; c < 4; c++) {
    const cellRef = XLSX.utils.encode_cell({ r, c });
    if (!newWs[cellRef]) newWs[cellRef] = { t: 's', v: '' };

    if (r === 0) {
      newWs[cellRef].s = headerStyle;
      continue;
    }

    const label = String(rows[r][0] || '');
    const isSection = label.startsWith('▼');

    if (isSection) {
      newWs[cellRef].s = sectionStyle;
    } else {
      if (c === 0) {
        newWs[cellRef].s = fieldNameStyle;
      } else if (c === 1) {
        // XMT column — preserve value; grey if auto-field, green otherwise
        newWs[cellRef].s = autoValueFields.has(label) ? autoValueStyle : enterValueStyle;
      } else {
        newWs[cellRef].s = emptyOtherFlowStyle;
      }
    }
  }
}
newWs['!freeze'] = { xSplit: 0, ySplit: 1 };

// Replace the sheet
wb.Sheets['FlowData'] = newWs;

XLSX.writeFile(wb, filePath, { bookType: 'xlsx' });
console.log(`✓ Inserted "Tenant Lifecycle Plugin" section before "Subscription Plan"`);
console.log(`✓ Existing data preserved. Total rows: ${rows.length}`);
