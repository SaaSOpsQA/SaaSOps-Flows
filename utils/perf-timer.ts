import * as fs from 'fs';
import * as path from 'path';
import type { Page } from '@playwright/test';

/**
 * PerfTimer — lightweight performance profiler + pause/resume controller for
 * the test suite.
 *
 * TIMING
 *   Wrap any action with `PerfTimer.measure(label, fn)` to record how long it
 *   took. A running table of every measured action is kept, and a summary
 *   (slowest-first) can be printed/written at the end of the run.
 *
 * PAUSE / RESUME
 *   Two independent mechanisms, controlled by environment variables:
 *
 *   1. STEP PAUSE (interactive): set `PAUSE=1` to pause BEFORE/AFTER each
 *      labelled step via Playwright's Inspector (`page.pause()`), which gives
 *      you a Resume button. Or set `PAUSE_AT=<label substring>` to pause only
 *      at a specific step (e.g. `PAUSE_AT="Step 10"`).
 *
 *   2. These do NOT affect timing — pauses are excluded from measured durations.
 *
 * Usage:
 *   import { PerfTimer } from '../utils/perf-timer';
 *   await PerfTimer.measure('open Stream node', () => xmt.clickFlowNodeSetup(...));
 *   await PerfTimer.maybePause(page, 'Step 10: Create Snapshot', 'before');
 *   PerfTimer.report();                  // print summary table
 *   PerfTimer.writeReport('reports/perf.json');
 */
export class PerfTimer {
  private static entries: { label: string; ms: number; ts: number }[] = [];

  /** True when any pause mode is enabled via env vars. */
  private static pauseEnabled(): boolean {
    return !!process.env.PAUSE || !!process.env.PAUSE_AT;
  }

  /**
   * Measure how long `fn` takes, record it, and return its result.
   * Logs: `[PERF] <label>: <ms> ms`.
   */
  static async measure<T>(label: string, fn: () => Promise<T>): Promise<T> {
    const start = Date.now();
    try {
      return await fn();
    } finally {
      const ms = Date.now() - start;
      this.entries.push({ label, ms, ts: start });
      console.log(`[PERF] ${label}: ${ms} ms`);
    }
  }

  /** Record a duration you measured yourself. */
  static record(label: string, ms: number): void {
    this.entries.push({ label, ms, ts: Date.now() });
    console.log(`[PERF] ${label}: ${ms} ms`);
  }

  /**
   * Pause execution if pausing is enabled for this step. `when` is "before" or
   * "after" (used only for logging). Resume by clicking "Resume" in the
   * Playwright Inspector window that opens.
   *
   *   PAUSE=1                → pause at EVERY maybePause call
   *   PAUSE_AT="Step 10"     → pause only when `label` contains "Step 10"
   */
  static async maybePause(page: Page, label: string, when: 'before' | 'after' = 'before'): Promise<void> {
    if (!this.pauseEnabled()) return;
    const only = process.env.PAUSE_AT;
    if (only && !label.toLowerCase().includes(only.toLowerCase())) return;
    console.log(`[PERF] ⏸ PAUSED ${when} "${label}" — click Resume in the Playwright Inspector to continue`);
    await page.pause(); // opens the Inspector; blocks until Resume is clicked
    console.log(`[PERF] ▶ RESUMED ${when} "${label}"`);
  }

  /** Print a slowest-first summary of all measured actions. */
  static report(): void {
    if (this.entries.length === 0) {
      console.log('[PERF] No measurements recorded.');
      return;
    }
    const sorted = [...this.entries].sort((a, b) => b.ms - a.ms);
    const total = this.entries.reduce((s, e) => s + e.ms, 0);
    console.log('\n[PERF] ───────── PERFORMANCE SUMMARY (slowest first) ─────────');
    for (const e of sorted) {
      console.log(`[PERF]   ${String(e.ms).padStart(7)} ms  ${e.label}`);
    }
    console.log(`[PERF]   ${String(total).padStart(7)} ms  TOTAL (${this.entries.length} actions)`);
    console.log('[PERF] ──────────────────────────────────────────────────────\n');
  }

  /** Write the raw timing data to a JSON file for later analysis. */
  static writeReport(file = 'reports/perf-report.json'): void {
    try {
      const out = path.resolve(process.cwd(), file);
      const sorted = [...this.entries].sort((a, b) => b.ms - a.ms);
      fs.writeFileSync(out, JSON.stringify({
        generatedAt: new Date().toISOString(),
        totalMs: this.entries.reduce((s, e) => s + e.ms, 0),
        count: this.entries.length,
        slowest: sorted.slice(0, 20),
        all: this.entries,
      }, null, 2));
      console.log(`[PERF] Report written to ${file}`);
    } catch (e) {
      console.log(`[PERF] Could not write report: ${String(e).slice(0, 80)}`);
    }
  }

  /** Clear all recorded measurements (e.g. between runs). */
  static reset(): void {
    this.entries = [];
  }
}
