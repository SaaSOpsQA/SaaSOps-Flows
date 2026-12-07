import * as fs from 'fs';
import * as path from 'path';
import type { Page, Frame, Locator } from '@playwright/test';
import { McpHealer, HealedSelector } from './mcp-healer';

/**
 * A candidate strategy for locating an element. Strategies are tried in order
 * until one resolves to a visible element. The FIRST one is the "primary"; the
 * rest are fallbacks used for self-healing when the primary breaks.
 */
export type HealCandidate =
  | { by: 'css'; value: string }
  | { by: 'xpath'; value: string }
  | { by: 'text'; value: string; exact?: boolean }
  | { by: 'role'; value: string; name?: string }
  | { by: 'placeholder'; value: string }
  | { by: 'label'; value: string }
  | { by: 'testid'; value: string }
  | { by: 'altText'; value: string }
  | { by: 'title'; value: string };

export interface HealResult {
  locator: Locator;
  usedCandidate: HealCandidate;
  healed: boolean;       // true when a NON-primary candidate was used
  index: number;         // index of the candidate that worked
}

/**
 * SelfHealingLocator — resolves an element from an ORDERED list of candidate
 * strategies. If the primary (index 0) no longer matches a visible element, it
 * automatically tries the fallbacks. When a fallback succeeds, the working
 * strategy is PERSISTED to a JSON store (reports/healed-locators.json) and
 * promoted to primary for future runs — i.e. the flow repairs the broken
 * locator itself.
 *
 * Usage (in a Page Object):
 *   const { locator } = await this.heal('loginButton', [
 *     { by: 'css', value: 'button#login' },        // primary
 *     { by: 'role', value: 'button', name: 'Sign In' },
 *     { by: 'text', value: 'Sign In' },
 *     { by: 'testid', value: 'login-btn' },
 *   ]);
 *   await locator.click();
 *
 * The `key` is a stable logical name for the element (used as the store key).
 */
export class SelfHealingLocator {
  private static storePath = path.resolve(process.cwd(), 'reports/healed-locators.json');
  private static store: Record<string, { by: string; value: string; name?: string; healedAt: string }> = {};
  private static loaded = false;
  private static log: (m: string) => void = (m) => console.log(`[Heal] ${m}`);

  /** Allow a custom logger (e.g. the page's log). */
  static setLogger(fn: (m: string) => void) { this.log = fn; }

  private static load(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      if (fs.existsSync(this.storePath)) {
        this.store = JSON.parse(fs.readFileSync(this.storePath, 'utf-8'));
      }
    } catch { this.store = {}; }
  }

  private static persist(): void {
    try {
      fs.mkdirSync(path.dirname(this.storePath), { recursive: true });
      fs.writeFileSync(this.storePath, JSON.stringify(this.store, null, 2));
    } catch { /* best effort */ }
  }

  /** Build a Playwright Locator from a candidate on a page/frame root. */
  private static build(root: Page | Frame, c: HealCandidate): Locator {
    switch (c.by) {
      case 'css': return root.locator(c.value);
      case 'xpath': return root.locator(`xpath=${c.value}`);
      case 'text': return root.getByText(c.value, { exact: c.exact ?? false });
      case 'role': return c.name
        ? root.getByRole(c.value as any, { name: c.name })
        : root.getByRole(c.value as any);
      case 'placeholder': return root.getByPlaceholder(c.value);
      case 'label': return root.getByLabel(c.value);
      case 'testid': return root.getByTestId(c.value);
      case 'altText': return root.getByAltText(c.value);
      case 'title': return root.getByTitle(c.value);
    }
  }

  private static describe(c: HealCandidate): string {
    return c.by === 'role' && c.name ? `role=${c.value}[name="${c.name}"]`
      : `${c.by}=${(c as any).value}`;
  }

  /** Convert a persisted store entry back into a HealCandidate. */
  private static fromStore(e: { by: string; value: string; name?: string }): HealCandidate {
    return { by: e.by as any, value: e.value, name: e.name } as HealCandidate;
  }

  /** Save a healed selector to the persistent store under `key`. */
  private static persistHealed(key: string, by: string, value: string, name?: string): void {
    this.store[key] = { by, value, name, healedAt: new Date().toISOString() };
    this.persist();
  }

  /**
   * Convert an MCP/heuristic HealedSelector into a HealCandidate so it can be
   * built + persisted with the same machinery as the static candidates.
   */
  private static healedToCandidate(h: HealedSelector): HealCandidate {
    switch (h.by) {
      case 'role': return { by: 'role', value: h.value, name: h.name };
      case 'testid': return { by: 'testid', value: h.value };
      case 'placeholder': return { by: 'placeholder', value: h.value };
      case 'text': return { by: 'text', value: h.value };
      case 'xpath': return { by: 'xpath', value: h.value };
      case 'css':
      default: return { by: 'css', value: h.value };
    }
  }

  /**
   * Resolve an element from ordered candidates with self-healing.
   *
   * @param key        logical element name (store key)
   * @param candidates ordered strategies (index 0 = primary)
   * @param root       the page or frame to search in
   * @param timeoutMs  per-candidate visibility wait
   * @param intent     optional semantic hint (role/name/description) used by the
   *                   MCP healer as a LAST RESORT when every candidate fails.
   */
  static async resolve(
    key: string,
    candidates: HealCandidate[],
    root: Page | Frame,
    timeoutMs = 8000,
    intent?: { description?: string; role?: string; name?: string },
  ): Promise<HealResult> {
    this.load();

    // If we've healed this key before, try the SAVED candidate FIRST so prior
    // repairs persist across runs.
    const ordered: HealCandidate[] = [...candidates];
    const saved = this.store[key];
    if (saved) {
      const savedCand = this.fromStore(saved);
      // Move saved to front (dedupe if already present).
      const idx = ordered.findIndex(c => this.describe(c) === this.describe(savedCand));
      if (idx > 0) ordered.splice(idx, 1);
      if (idx !== 0) ordered.unshift(savedCand);
    }

    // Short per-candidate timeout so fallbacks are reached quickly; the primary
    // gets the full timeout, fallbacks a shorter one.
    for (let i = 0; i < ordered.length; i++) {
      const cand = ordered[i];
      const loc = this.build(root, cand).first();
      const perTimeout = i === 0 ? timeoutMs : Math.min(3000, timeoutMs);
      const ok = await loc.waitFor({ state: 'visible', timeout: perTimeout })
        .then(() => true).catch(() => false);
      if (ok) {
        const healed = i > 0;
        if (healed) {
          this.log(`✓ HEALED "${key}": primary failed, using ${this.describe(cand)}`);
          // Persist the working candidate as the new primary for this key.
          this.persistHealed(key, cand.by, (cand as any).value, (cand as any).name);
        }
        return { locator: loc, usedCandidate: cand, healed, index: i };
      }
    }

    // LAST RESORT — every pre-defined candidate failed (the element genuinely
    // changed). Ask the MCP healer to find a NEW selector from the LIVE DOM.
    this.log(`All ${ordered.length} candidate(s) failed for "${key}" — invoking MCP auto-healer`);
    McpHealer.setLogger(this.log);
    const healedSel = await McpHealer.heal(root, {
      key,
      description: intent?.description,
      role: intent?.role,
      name: intent?.name,
    }).catch(() => null);

    if (healedSel) {
      const cand = this.healedToCandidate(healedSel);
      const loc = this.build(root, cand).first();
      const ok = await loc.waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false);
      if (ok) {
        this.log(`✓ MCP-HEALED "${key}" via ${healedSel.source}: ${this.describe(cand)} (conf ${healedSel.confidence})`);
        // Persist so future runs use the MCP-discovered selector directly.
        this.persistHealed(key, cand.by, (cand as any).value, (cand as any).name);
        return { locator: loc, usedCandidate: cand, healed: true, index: ordered.length };
      }
    }

    // Nothing matched — return the primary locator so the caller gets a clear
    // Playwright error (and logs the failure for diagnosis).
    this.log(`⚠ Could not resolve "${key}" with any candidate OR the MCP healer`);
    return { locator: this.build(root, ordered[0]).first(), usedCandidate: ordered[0], healed: false, index: -1 };
  }
}
