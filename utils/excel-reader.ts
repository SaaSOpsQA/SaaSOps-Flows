import * as XLSX from 'xlsx';
import * as path from 'path';
import * as fs from 'fs';

// ─── Types ─────────────────────────────────────────────────────────────────────

/** Supported cell value types after automatic parsing */
export type CellValue = string | number | boolean;

/** A single row of test data represented as key-value pairs */
export type TestDataRow = Record<string, CellValue>;

/** Options for reading Excel data */
export interface ExcelReadOptions {
  /** Specific sheet name to read. Defaults to the first sheet. */
  sheetName?: string;
  /** Whether to skip empty rows. Defaults to true. */
  skipEmptyRows?: boolean;
}

// ─── ExcelReader Class ─────────────────────────────────────────────────────────

/**
 * ExcelReader — Test Data Provider
 *
 * Reads and parses `.xlsx` files from the `test-data/` directory.
 * Supports sheet selection, automatic type coercion, and produces
 * clear error messages when files or sheets are not found.
 *
 * Usage:
 *   import { ExcelReader } from '../utils';
 *   const data = ExcelReader.readTestData('login-data', { sheetName: 'ValidCreds' });
 */
export class ExcelReader {
  private static readonly TEST_DATA_DIR = path.resolve(process.cwd(), 'test-data');

  // ─── Public API ────────────────────────────────────────────────────────────

  /**
   * Read all rows from an Excel file as typed objects.
   *
   * @param fileName - File name with or without `.xlsx` extension
   * @param options  - Optional configuration (sheet name, skip empty rows)
   * @returns Array of row objects keyed by header column names
   *
   * @throws Error if the file does not exist
   * @throws Error if the specified sheet is not found
   *
   * @example
   * const rows = ExcelReader.readTestData('login-data', { sheetName: 'InvalidCreds' });
   * // rows => [{ username: 'bad@user.com', password: 'wrong', expectedError: 'Invalid credentials' }]
   */
  static readTestData(fileName: string, options: ExcelReadOptions = {}): TestDataRow[] {
    const filePath = this.resolveFilePath(fileName);
    this.assertFileExists(filePath);

    const workbook = XLSX.readFile(filePath);
    const sheetName = this.resolveSheetName(workbook, options.sheetName, filePath);
    const worksheet = workbook.Sheets[sheetName];

    const skipEmpty = options.skipEmptyRows !== false;
    return this.parseWorksheet(worksheet, skipEmpty);
  }

  /**
   * Read a single row by index (0-based, excluding header).
   *
   * @param fileName  - File name with or without `.xlsx` extension
   * @param rowIndex  - 0-based row index (first data row = 0)
   * @param options   - Optional sheet selection
   * @returns Single row object or undefined if index is out of range
   */
  static readRow(fileName: string, rowIndex: number, options: ExcelReadOptions = {}): TestDataRow | undefined {
    const allRows = this.readTestData(fileName, options);
    return allRows[rowIndex];
  }

  /**
   * Get the number of data rows (excluding header) in a sheet.
   *
   * @param fileName - File name with or without `.xlsx` extension
   * @param options  - Optional sheet selection
   */
  static getRowCount(fileName: string, options: ExcelReadOptions = {}): number {
    return this.readTestData(fileName, options).length;
  }

  /**
   * Get all sheet names from an Excel file.
   *
   * @param fileName - File name with or without `.xlsx` extension
   * @returns Array of available sheet names
   */
  static getSheetNames(fileName: string): string[] {
    const filePath = this.resolveFilePath(fileName);
    this.assertFileExists(filePath);

    const workbook = XLSX.readFile(filePath);
    return [...workbook.SheetNames];
  }

  /**
   * Get the column headers from a sheet.
   *
   * @param fileName - File name with or without `.xlsx` extension
   * @param options  - Optional sheet selection
   * @returns Array of non-empty header strings
   */
  static getHeaders(fileName: string, options: ExcelReadOptions = {}): string[] {
    const filePath = this.resolveFilePath(fileName);
    this.assertFileExists(filePath);

    const workbook = XLSX.readFile(filePath);
    const sheetName = this.resolveSheetName(workbook, options.sheetName, filePath);
    const worksheet = workbook.Sheets[sheetName];

    const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
      header: 1,
    }) as unknown[][];

    if (!rawRows.length) return [];

    const headerRow = rawRows[0] as (string | undefined)[];
    return headerRow.filter((h): h is string => !!h && h.toString().trim() !== '');
  }

  // ─── Private Helpers ───────────────────────────────────────────────────────

  /**
   * Resolves file path ensuring `.xlsx` extension is present.
   */
  private static resolveFilePath(fileName: string): string {
    const normalized = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
    return path.resolve(this.TEST_DATA_DIR, normalized);
  }

  /**
   * Asserts the Excel file exists at the resolved path.
   * Throws a descriptive error with the expected location.
   */
  private static assertFileExists(filePath: string): void {
    if (!fs.existsSync(filePath)) {
      const availableFiles = this.listAvailableDataFiles();
      throw new Error(
        `[ExcelReader] File not found: "${path.basename(filePath)}"\n` +
        `  Expected path: ${filePath}\n` +
        `  Available files in test-data/: [${availableFiles.join(', ') || 'none'}]\n` +
        `  Ensure the .xlsx file exists in the "test-data/" directory.`
      );
    }
  }

  /**
   * Lists .xlsx files available in the test-data directory (for error messages).
   */
  private static listAvailableDataFiles(): string[] {
    try {
      return fs.readdirSync(this.TEST_DATA_DIR)
        .filter((f) => f.endsWith('.xlsx'));
    } catch {
      return [];
    }
  }

  /**
   * Resolves the sheet name — uses first sheet if none specified.
   * Throws a descriptive error if the requested sheet doesn't exist.
   */
  private static resolveSheetName(
    workbook: XLSX.WorkBook,
    requestedSheet: string | undefined,
    filePath: string
  ): string {
    // Default to first sheet
    if (!requestedSheet) {
      if (workbook.SheetNames.length === 0) {
        throw new Error(
          `[ExcelReader] Workbook "${path.basename(filePath)}" contains no sheets.`
        );
      }
      return workbook.SheetNames[0];
    }

    // Validate requested sheet exists
    if (!workbook.SheetNames.includes(requestedSheet)) {
      throw new Error(
        `[ExcelReader] Sheet "${requestedSheet}" not found in "${path.basename(filePath)}".\n` +
        `  Available sheets: [${workbook.SheetNames.join(', ')}]\n` +
        `  Check for typos or use ExcelReader.getSheetNames() to list available sheets.`
      );
    }

    return requestedSheet;
  }

  /**
   * Parses a worksheet into an array of typed row objects.
   * Skips columns with empty headers. Applies automatic type coercion.
   */
  private static parseWorksheet(worksheet: XLSX.WorkSheet, skipEmpty: boolean): TestDataRow[] {
    const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
      defval: '',
      raw: false,
    });

    const parsed: TestDataRow[] = [];

    for (const rawRow of rawRows) {
      if (skipEmpty && this.isEmptyRow(rawRow)) {
        continue;
      }

      const typedRow = this.convertRowTypes(rawRow);

      // Only include if the row has at least one valid key
      if (Object.keys(typedRow).length > 0) {
        parsed.push(typedRow);
      }
    }

    return parsed;
  }

  /**
   * Determines whether a row is empty (all values are blank).
   */
  private static isEmptyRow(row: Record<string, unknown>): boolean {
    return Object.entries(row).every(([key, value]) => {
      if (!key || key.trim() === '') return true;
      return value === '' || value === null || value === undefined;
    });
  }

  /**
   * Converts raw row values to properly typed CellValues.
   * Skips columns with empty/blank header names.
   */
  private static convertRowTypes(rawRow: Record<string, unknown>): TestDataRow {
    const typedRow: TestDataRow = {};

    for (const [key, value] of Object.entries(rawRow)) {
      // Skip empty column headers
      if (!key || key.trim() === '') continue;

      typedRow[key] = this.parseCell(value);
    }

    return typedRow;
  }

  /**
   * Automatically parses a cell value into the appropriate TypeScript type.
   *
   * Priority order:
   * 1. Empty/null/undefined → empty string
   * 2. Boolean strings ('true'/'false') → boolean
   * 3. Numeric strings → number
   * 4. Everything else → trimmed string
   */
  private static parseCell(value: unknown): CellValue {
    // Null/undefined/empty
    if (value === null || value === undefined || value === '') {
      return '';
    }

    const trimmed = String(value).trim();

    // Boolean detection (case-insensitive)
    const lower = trimmed.toLowerCase();
    if (lower === 'true') return true;
    if (lower === 'false') return false;

    // Numeric detection (must not be empty after trim)
    if (trimmed !== '') {
      const numericValue = Number(trimmed);
      if (!Number.isNaN(numericValue)) {
        return numericValue;
      }
    }

    // Default: return as string
    return trimmed;
  }
}
