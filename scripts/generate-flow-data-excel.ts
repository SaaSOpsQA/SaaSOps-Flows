import * as XLSX from 'xlsx-js-style';
import * as path from 'path';

/**
 * Generates a styled flow test data Excel: test-data/flow-data.xlsx
 *
 * Legend:
 * - Row 1 (Header): dark blue background, white bold text
 * - SECTION rows: orange/yellow background, bold text (spans the row)
 * - Field rows: column A bold (field name), column B (XMT) highlighted light-green = ENTER VALUE HERE
 * - Pre-filled cells (Flow Type/Sub Flow/booleans): grey = already set
 */

interface FieldRow {
  field: string;
  xmt?: string;      // pre-filled value (grey) — leave undefined for user-entry (green)
  isSection?: boolean;
  autoValue?: boolean; // true = pre-filled (grey), false/undefined = user must fill (green)
}

const data: FieldRow[] = [
  { field: 'Flow Selection', isSection: true },
  { field: 'Flow Type', xmt: 'Onboard Existing Multi-Tenant SaaS Application & Operations', autoValue: true },
  { field: 'Sub Flow', xmt: 'Onboard Existing SaaS Application with Cloud Operations Management', autoValue: true },

  { field: 'Profile Creation', isSection: true },
  { field: 'Group Name' },
  { field: 'Application Name' },

  { field: 'Register Cloud Account (VM Selection)', isSection: true },
  { field: 'VM Name' },
  { field: 'VM Instance ID' },

  { field: 'Setup SaaSOps Service', isSection: true },
  { field: 'Activate SaaSOps Service', xmt: 'true', autoValue: true },

  { field: 'Blueprint & Config Variant', isSection: true },
  { field: 'Blueprint Proceed', xmt: 'true', autoValue: true },

  { field: 'Add Scripts/Config Files', isSection: true },
  { field: 'Script File Name' },

  { field: 'Create Snapshot', isSection: true },
  { field: 'Snapshot Name' },

  { field: 'SaaSBox', isSection: true },
  { field: 'SaaSBox Name' },
  { field: 'SaaSBox Version' },
  { field: 'Application Port' },
  { field: 'Application Context' },

  { field: 'Subscription Plan', isSection: true },
  { field: 'Subscription Plan Name' },
  { field: 'Plan Description' },
  { field: 'Marketplace Category' },
  { field: 'Billing Method' },
  { field: 'Payment Gateway' },
  { field: 'Currency' },
  { field: 'Setup Fee' },
  { field: 'Recurring Period' },
  { field: 'Recurring Cost' },
  { field: 'Billing Period End Date' },
  { field: 'Refund Policy' },
  { field: 'Subscription Validity' },
  { field: 'Manage Auto-Renewal' },

  { field: 'Create Tenant', isSection: true },
  { field: 'Subscription URL', xmt: '(auto-captured from summary)', autoValue: true },
  { field: 'Tenant Name' },
  { field: 'Tenant Email' },
  { field: 'Tenant Company' },
  { field: 'Tenant First Name' },
  { field: 'Tenant Last Name' },
];

// ─── Style definitions ─────────────────────────────────────────
const headerStyle = {
  font: { bold: true, color: { rgb: 'FFFFFF' }, sz: 12 },
  fill: { fgColor: { rgb: '1F4E78' } }, // dark blue
  alignment: { horizontal: 'center', vertical: 'center' },
  border: thinBorder(),
};

const sectionStyle = {
  font: { bold: true, color: { rgb: '000000' }, sz: 11 },
  fill: { fgColor: { rgb: 'FFC000' } }, // orange/gold
  alignment: { horizontal: 'left', vertical: 'center' },
  border: thinBorder(),
};

const fieldNameStyle = {
  font: { bold: true, color: { rgb: '333333' }, sz: 10 },
  fill: { fgColor: { rgb: 'F2F2F2' } }, // light grey
  border: thinBorder(),
};

const enterValueStyle = {
  fill: { fgColor: { rgb: 'C6EFCE' } }, // light green = FILL HERE
  border: thinBorder(),
};

const autoValueStyle = {
  font: { italic: true, color: { rgb: '808080' } },
  fill: { fgColor: { rgb: 'D9D9D9' } }, // grey = auto/pre-filled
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

// ─── Register Cloud Account (common sheet — shared across all flows) ─────────
const cloudAccountData: FieldRow[] = [
  { field: 'Register Cloud Account', isSection: true },
  { field: 'Cloud Provider' },
  { field: 'Cloud Account Name' },
  { field: 'Cloud Access Key / Client ID' },
  { field: 'Cloud Secret Key / Client Secret' },
  { field: 'Tenant ID / Subscription ID' },
  { field: 'Region' },
];

/**
 * Build and style a 2-column worksheet (Field Name + Value only).
 */
function buildStyledSheet(rows: FieldRow[]): XLSX.WorkSheet {
  const aoa: string[][] = [['Field Name', 'Value']];
  for (const row of rows) {
    aoa.push(row.isSection ? [row.field, ''] : [row.field, row.xmt ?? '']);
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{ wch: 40 }, { wch: 58 }];

  for (let r = 0; r < aoa.length; r++) {
    for (let c = 0; c < 2; c++) {
      const cellRef = XLSX.utils.encode_cell({ r, c });
      if (!ws[cellRef]) ws[cellRef] = { t: 's', v: '' };

      if (r === 0) {
        ws[cellRef].s = headerStyle;
        continue;
      }

      const rowData = rows[r - 1];
      if (rowData.isSection) {
        ws[cellRef].s = sectionStyle;
        if (c === 0) ws[cellRef].v = `▼ ${rowData.field}`;
      } else {
        if (c === 0) ws[cellRef].s = fieldNameStyle;
        else ws[cellRef].s = rowData.autoValue ? autoValueStyle : enterValueStyle;
      }
    }
  }
  ws['!freeze'] = { xSplit: 0, ySplit: 1 };
  return ws;
}

/**
 * Build the main FlowData sheet with per-flow columns (XMT / VT / ServiceNode).
 */
function buildFlowSheet(rows: FieldRow[]): XLSX.WorkSheet {
  const aoa: string[][] = [['Field Name', 'XMT', 'VT', 'ServiceNode']];
  for (const row of rows) {
    aoa.push(row.isSection ? [row.field, '', '', ''] : [row.field, row.xmt ?? '', '', '']);
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{ wch: 40 }, { wch: 58 }, { wch: 28 }, { wch: 28 }];

  for (let r = 0; r < aoa.length; r++) {
    for (let c = 0; c < 4; c++) {
      const cellRef = XLSX.utils.encode_cell({ r, c });
      if (!ws[cellRef]) ws[cellRef] = { t: 's', v: '' };

      if (r === 0) {
        ws[cellRef].s = headerStyle;
        continue;
      }

      const rowData = rows[r - 1];
      if (rowData.isSection) {
        ws[cellRef].s = sectionStyle;
        if (c === 0) ws[cellRef].v = `▼ ${rowData.field}`;
      } else {
        if (c === 0) ws[cellRef].s = fieldNameStyle;
        else if (c === 1) ws[cellRef].s = rowData.autoValue ? autoValueStyle : enterValueStyle;
        else ws[cellRef].s = emptyOtherFlowStyle;
      }
    }
  }
  ws['!freeze'] = { xSplit: 0, ySplit: 1 };
  return ws;
}

// ─── Assemble workbook with 2 sheets ───────────────────────────
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, buildFlowSheet(data), 'FlowData');
XLSX.utils.book_append_sheet(wb, buildStyledSheet(cloudAccountData), 'CloudAccount');

const outputPath = path.resolve(process.cwd(), 'test-data', 'flow-data.xlsx');
XLSX.writeFile(wb, outputPath, { bookType: 'xlsx' });

console.log(`✓ Created styled flow data Excel: ${outputPath}`);
console.log(`\n── Sheets ──`);
console.log(`  1. FlowData     = Per-flow fields (XMT / VT / ServiceNode columns)`);
console.log(`  2. CloudAccount = Register Cloud Account (common for all flows)`);
console.log(`\n── Color Legend ──`);
console.log(`  Dark Blue header  = Column titles`);
console.log(`  Orange/Gold rows  = SECTION headers (▼)`);
console.log(`  Light Grey col A  = Field names (bold)`);
console.log(`  LIGHT GREEN cells = ★ ENTER YOUR VALUE HERE`);
console.log(`  Grey cells        = Auto/pre-filled (no action needed)`);
