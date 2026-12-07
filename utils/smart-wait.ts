import type { Page, Frame, Locator } from '@playwright/test';

/**
 * SmartWait — condition-based waits that REPLACE fixed `page.waitForTimeout()`.
 *
 * Best practice: never sleep a fixed amount. Instead wait for a concrete
 * condition (element visible/hidden/enabled, network idle, DOM-settled, or a
 * custom predicate). Every method has a bounded timeout and resolves the moment
 * the condition is met, so there is no wasted time.
 */
export class SmartWait {
  /** Wait for a locator to be visible. */
  static async visible(loc: Locator, timeoutMs = 15000): Promise<boolean> {
    return loc.waitFor({ state: 'visible', timeout: timeoutMs }).then(() => true).catch(() => false);
  }

  /** Wait for a locator to be hidden/detached. */
  static async hidden(loc: Locator, timeoutMs = 15000): Promise<boolean> {
    return loc.waitFor({ state: 'hidden', timeout: timeoutMs }).then(() => true).catch(() => false);
  }

  /** Wait for a locator to be visible AND enabled (clickable). */
  static async clickable(loc: Locator, timeoutMs = 15000): Promise<boolean> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const vis = await loc.isVisible().catch(() => false);
      const en = vis ? await loc.isEnabled().catch(() => false) : false;
      if (vis && en) return true;
      await this.poll();
    }
    return false;
  }

  /** Wait for the network to go idle (bounded; never throws). */
  static async networkIdle(page: Page, timeoutMs = 10000): Promise<void> {
    await page.waitForLoadState('networkidle', { timeout: timeoutMs }).catch(() => {});
  }

  /** Wait for the DOM to STOP changing (mutation-settle) — replaces "give it a
   *  moment to render" sleeps. Resolves once no mutations occur for `quietMs`. */
  static async domSettled(root: Page | Frame, quietMs = 400, timeoutMs = 8000): Promise<void> {
    await root.evaluate(({ quiet, max }) => new Promise<void>((resolve) => {
      let timer: any;
      const done = () => { obs.disconnect(); clearTimeout(hard); resolve(); };
      const obs = new MutationObserver(() => {
        clearTimeout(timer);
        timer = setTimeout(done, quiet);
      });
      obs.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
      timer = setTimeout(done, quiet);          // already quiet
      const hard = setTimeout(done, max);       // absolute cap
    }), { quiet: quietMs, max: timeoutMs }).catch(() => {});
  }

  /**
   * Poll a custom predicate until it returns true (or timeout). Replaces loops
   * that used fixed `waitForTimeout` between checks.
   */
  static async until(
    predicate: () => Promise<boolean>,
    opts: { timeoutMs?: number; intervalMs?: number } = {},
  ): Promise<boolean> {
    const { timeoutMs = 30000, intervalMs = 300 } = opts;
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (await predicate().catch(() => false)) return true;
      await new Promise(r => setTimeout(r, intervalMs));
    }
    return false;
  }

  /**
   * Wait for a page-level condition evaluated IN the browser (a JS predicate),
   * e.g. a success toast appearing or a spinner disappearing.
   */
  static async forFunction(
    root: Page | Frame,
    fn: string | ((...a: any[]) => boolean),
    arg?: any,
    timeoutMs = 30000,
  ): Promise<boolean> {
    return root.waitForFunction(fn as any, arg, { timeout: timeoutMs })
      .then(() => true).catch(() => false);
  }

  /** Internal micro-poll used by clickable() — a short, bounded yield (NOT a
   *  fixed business delay). Kept tiny so it only paces the polling loop. */
  private static async poll(): Promise<void> {
    await new Promise(r => setTimeout(r, 200));
  }

  /**
   * Settle helper that replaces `waitForTimeout(n)` after an action: it waits
   * for the network to be idle AND the DOM to stop mutating — i.e. the page has
   * actually finished reacting — with a hard cap. No arbitrary sleep.
   */
  static async afterAction(page: Page, timeoutMs = 10000): Promise<void> {
    await Promise.race([
      (async () => { await this.networkIdle(page, timeoutMs); await this.domSettled(page, 300, Math.min(4000, timeoutMs)); })(),
      new Promise<void>(r => setTimeout(r, timeoutMs)),
    ]);
  }
}
