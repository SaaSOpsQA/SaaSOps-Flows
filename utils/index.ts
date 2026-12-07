/**
 * Barrel File — Utility Exports
 *
 * Central export point for all framework utilities.
 * Import everything from here:
 *
 *   import { ExcelReader, WaitHelper, StringHelper, DateHelper } from '../utils';
 */

// ─── Excel Data Provider ─────────────────────────────────────────────────────
export { ExcelReader } from './excel-reader';
export type { TestDataRow, CellValue, ExcelReadOptions } from './excel-reader';

// ─── Wait Utilities ──────────────────────────────────────────────────────────
export { WaitHelper } from './wait-helper';

// ─── String Utilities ────────────────────────────────────────────────────────
export { StringHelper } from './string-helper';

// ─── Date Utilities ──────────────────────────────────────────────────────────
export { DateHelper } from './date-helper';

// ─── Subscription Data Reader ────────────────────────────────────────────────
export { SubscriptionDataReader } from './subscription-data-reader';
export type { SubscriptionPlanData } from './subscription-data-reader';

// ─── Flow Data Reader ────────────────────────────────────────────────────────
export { FlowDataReader } from './flow-data-reader';
export type { FlowData, CloudAccountData, FlowColumn } from './flow-data-reader';

// ─── Performance Timer + Pause/Resume ────────────────────────────────────────
export { PerfTimer } from './perf-timer';

// ─── Smart (condition-based) waits — NO fixed sleeps ─────────────────────────
export { SmartWait } from './smart-wait';

// ─── Self-healing locators ───────────────────────────────────────────────────
export { SelfHealingLocator } from './self-healing-locator';
export type { HealCandidate, HealResult } from './self-healing-locator';

// ─── MCP-backed auto-healer (last-resort locator recovery) ───────────────────
export { McpHealer } from './mcp-healer';
export type { ElementIntent, HealedSelector } from './mcp-healer';
