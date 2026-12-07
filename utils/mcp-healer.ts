import type { Page, Frame, Locator } from '@playwright/test';
import { spawn, ChildProcessWithoutNullStreams } from 'child_process';

/**
 * McpHealer — last-resort auto-healing for locators via an MCP (Model Context
 * Protocol) server.
 *
 * When the SelfHealingLocator exhausts ALL of its pre-defined candidate
 * strategies (the element genuinely moved / its attributes changed), it asks
 * this healer to find a NEW selector from the LIVE page. The healer:
 *
 *   1. Captures a compact, interactable-element snapshot of the live DOM
 *      (role, name/text, tag, placeholder, test-id, a stable CSS path).
 *   2. Sends that snapshot + the element's logical description to an MCP server
 *      (via JSON-RPC over stdio) which returns the best-matching selector.
 *   3. Falls back to an in-process heuristic matcher if no MCP server is
 *      configured / reachable — so healing still works offline.
 *
 * The returned selector is handed back to SelfHealingLocator, which verifies it
 * resolves to a visible element and, if so, PERSISTS it as the element's new
 * primary selector (reports/healed-locators.json) for future runs.
 *
 * Configuration (env vars):
 *   MCP_HEAL=1                 enable MCP-backed healing (default: heuristic-only)
 *   MCP_HEAL_CMD="npx"         command to launch the MCP server
 *   MCP_HEAL_ARGS="-y,pkg"     comma-separated args for the MCP server
 *   MCP_HEAL_TOOL="heal_locator"  MCP tool name to call
 */

export interface ElementIntent {
  /** Logical key, e.g. "login.signIn". */
  key: string;
  /** Human description / label, e.g. "Sign In button". */
  description?: string;
  /** Preferred role (button, textbox, link, …) if known. */
  role?: string;
  /** Expected visible text / accessible name, if known. */
  name?: string;
}

/** A healed selector returned by the healer. */
export interface HealedSelector {
  by: 'css' | 'xpath' | 'role' | 'text' | 'placeholder' | 'testid';
  value: string;
  name?: string;
  confidence: number;     // 0..1
  source: 'mcp' | 'heuristic';
}

/** One interactable element captured from the live DOM. */
interface DomCandidate {
  tag: string;
  role: string;
  name: string;          // accessible name / visible text (trimmed)
  text: string;
  placeholder: string;
  testid: string;
  id: string;
  css: string;           // a reasonably-stable CSS selector for this element
}

export class McpHealer {
  private static log: (m: string) => void = (m) => console.log(`[McpHeal] ${m}`);
  static setLogger(fn: (m: string) => void) { this.log = fn; }

  private static enabled(): boolean {
    return process.env.MCP_HEAL === '1' || process.env.MCP_HEAL === 'true';
  }

  /**
   * Try to heal a broken locator. Returns a HealedSelector whose Playwright
   * locator resolves to a VISIBLE element, or null if nothing matched.
   */
  static async heal(
    root: Page | Frame,
    intent: ElementIntent,
  ): Promise<HealedSelector | null> {
    // 1. Capture interactable elements from the live DOM.
    const candidates = await this.snapshot(root).catch(() => [] as DomCandidate[]);
    if (!candidates.length) {
      this.log(`no DOM candidates captured for "${intent.key}"`);
      return null;
    }

    // 2. Ask the MCP server (if enabled) to pick the best selector.
    if (this.enabled()) {
      const viaMcp = await this.askMcp(intent, candidates).catch((e) => {
        this.log(`MCP call failed (${String(e).slice(0, 80)}) — falling back to heuristic`);
        return null;
      });
      if (viaMcp) {
        const ok = await this.verify(root, viaMcp);
        if (ok) { this.log(`✓ MCP healed "${intent.key}" → ${viaMcp.by}=${viaMcp.value}`); return viaMcp; }
        this.log(`MCP suggestion for "${intent.key}" did not resolve — trying heuristic`);
      }
    }

    // 3. Heuristic fallback — rank candidates by similarity to the intent.
    const guess = this.heuristic(intent, candidates);
    if (guess) {
      const ok = await this.verify(root, guess);
      if (ok) { this.log(`✓ heuristic healed "${intent.key}" → ${guess.by}=${guess.value}`); return guess; }
    }

    this.log(`⚠ could not heal "${intent.key}" via MCP or heuristic`);
    return null;
  }

  /** Verify a healed selector resolves to a visible element. */
  private static async verify(root: Page | Frame, sel: HealedSelector): Promise<boolean> {
    const loc = this.build(root, sel);
    return loc.first().waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false);
  }

  /** Build a Playwright Locator from a healed selector. */
  static build(root: Page | Frame, sel: HealedSelector): Locator {
    switch (sel.by) {
      case 'css': return root.locator(sel.value);
      case 'xpath': return root.locator(`xpath=${sel.value}`);
      case 'role': return sel.name
        ? root.getByRole(sel.value as any, { name: sel.name })
        : root.getByRole(sel.value as any);
      case 'text': return root.getByText(sel.value);
      case 'placeholder': return root.getByPlaceholder(sel.value);
      case 'testid': return root.getByTestId(sel.value);
    }
  }

  /**
   * Capture a compact snapshot of interactable elements from the live DOM.
   * Runs entirely in the browser context, returns plain data.
   */
  private static async snapshot(root: Page | Frame): Promise<DomCandidate[]> {
    return await root.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim();

      // Build a short, reasonably-stable CSS selector for an element.
      const cssFor = (el: Element): string => {
        if (el.id) return `#${CSS.escape(el.id)}`;
        const parts: string[] = [];
        let cur: Element | null = el;
        for (let depth = 0; cur && depth < 4; depth++) {
          let part = cur.tagName.toLowerCase();
          const testid = cur.getAttribute('data-testid') || cur.getAttribute('data-test-id');
          if (testid) { parts.unshift(`[data-testid="${testid}"]`); break; }
          const cls = (cur.getAttribute('class') || '')
            .split(/\s+/).filter(Boolean)
            // skip volatile utility/hash classes
            .filter(c => !/^(css-|mui|sc-)/i.test(c) && c.length < 24)
            .slice(0, 2);
          if (cls.length) part += '.' + cls.map(c => CSS.escape(c)).join('.');
          const parent = cur.parentElement;
          if (parent) {
            const sibs = Array.from(parent.children).filter(s => s.tagName === cur!.tagName);
            if (sibs.length > 1) part += `:nth-of-type(${sibs.indexOf(cur) + 1})`;
          }
          parts.unshift(part);
          cur = cur.parentElement;
        }
        return parts.join(' > ');
      };

      const roleOf = (el: Element): string => {
        const explicit = el.getAttribute('role');
        if (explicit) return explicit;
        const t = el.tagName.toLowerCase();
        if (t === 'button') return 'button';
        if (t === 'a') return 'link';
        if (t === 'input') {
          const type = (el.getAttribute('type') || 'text').toLowerCase();
          if (type === 'checkbox') return 'checkbox';
          if (type === 'radio') return 'radio';
          if (type === 'submit' || type === 'button') return 'button';
          return 'textbox';
        }
        if (t === 'textarea' || t === 'select') return 'textbox';
        return t;
      };

      const sel = 'button, a, input, textarea, select, [role="button"], [role="tab"], ' +
        '[role="link"], [role="option"], [role="menuitem"], [onclick], [tabindex]';
      const seen = new Set<Element>();
      const out: any[] = [];
      document.querySelectorAll(sel).forEach((el) => {
        const he = el as HTMLElement;
        if (seen.has(el) || he.offsetWidth === 0 || he.offsetHeight === 0) return;
        seen.add(el);
        out.push({
          tag: el.tagName.toLowerCase(),
          role: roleOf(el),
          name: n(el.getAttribute('aria-label') || he.innerText || el.getAttribute('title') || ''),
          text: n(he.innerText || ''),
          placeholder: n(el.getAttribute('placeholder') || ''),
          testid: el.getAttribute('data-testid') || el.getAttribute('data-test-id') || '',
          id: el.id || '',
          css: cssFor(el),
        });
      });
      // Cap the payload so the MCP prompt stays small.
      return out.slice(0, 120);
    });
  }

  /**
   * Heuristic matcher — scores DOM candidates against the intent by comparing
   * role, accessible name / text, placeholder, and key tokens. Picks the best.
   */
  private static heuristic(intent: ElementIntent, candidates: DomCandidate[]): HealedSelector | null {
    const target = (intent.name || intent.description || intent.key).toLowerCase();
    const tokens = target.split(/[^a-z0-9]+/i).filter(t => t.length > 1);

    const score = (c: DomCandidate): number => {
      let s = 0;
      const hay = `${c.name} ${c.text} ${c.placeholder} ${c.testid} ${c.id}`.toLowerCase();
      if (intent.role && c.role === intent.role) s += 3;
      if (intent.name && (c.name.toLowerCase() === intent.name.toLowerCase())) s += 6;
      if (intent.name && hay.includes(intent.name.toLowerCase())) s += 3;
      for (const tok of tokens) if (hay.includes(tok)) s += 1;
      return s;
    };

    let best: DomCandidate | null = null;
    let bestScore = 0;
    for (const c of candidates) {
      const sc = score(c);
      if (sc > bestScore) { bestScore = sc; best = c; }
    }
    if (!best || bestScore < 2) return null;

    // Prefer the most stable selector the winning element offers.
    if (best.testid) return { by: 'testid', value: best.testid, confidence: 0.8, source: 'heuristic' };
    if (best.role && best.name) return { by: 'role', value: best.role, name: best.name, confidence: 0.75, source: 'heuristic' };
    if (best.placeholder) return { by: 'placeholder', value: best.placeholder, confidence: 0.7, source: 'heuristic' };
    if (best.id) return { by: 'css', value: `#${best.id}`, confidence: 0.7, source: 'heuristic' };
    if (best.text) return { by: 'text', value: best.text.slice(0, 40), confidence: 0.6, source: 'heuristic' };
    return { by: 'css', value: best.css, confidence: 0.5, source: 'heuristic' };
  }

  // ─── MCP (JSON-RPC over stdio) ───────────────────────────────────────────────

  /**
   * Ask a configured MCP server to choose the best selector. Spawns the server,
   * performs the MCP initialize handshake, calls the heal tool with the intent +
   * DOM candidates, and parses the returned selector. Best-effort; throws on
   * failure so the caller falls back to the heuristic.
   */
  private static async askMcp(intent: ElementIntent, candidates: DomCandidate[]): Promise<HealedSelector | null> {
    const cmd = process.env.MCP_HEAL_CMD || 'npx';
    const args = (process.env.MCP_HEAL_ARGS || '').split(',').map(s => s.trim()).filter(Boolean);
    const tool = process.env.MCP_HEAL_TOOL || 'heal_locator';
    if (!args.length) throw new Error('MCP_HEAL_ARGS not set');

    const client = new McpStdioClient(cmd, args);
    try {
      await client.initialize(8000);
      const result = await client.callTool(tool, { intent, candidates }, 15000);
      // Expect the tool to return a JSON selector in its text content.
      const text = this.extractText(result);
      const parsed = JSON.parse(text);
      if (parsed && parsed.by && parsed.value) {
        return { by: parsed.by, value: parsed.value, name: parsed.name, confidence: parsed.confidence ?? 0.9, source: 'mcp' };
      }
      return null;
    } finally {
      client.dispose();
    }
  }

  private static extractText(result: any): string {
    // MCP tool results carry content as [{type:'text', text:'...'}].
    const content = result?.content;
    if (Array.isArray(content)) {
      const t = content.find((c: any) => c.type === 'text');
      if (t?.text) return t.text;
    }
    if (typeof result === 'string') return result;
    return JSON.stringify(result);
  }
}

/**
 * Minimal MCP client that talks JSON-RPC 2.0 over a child process's stdio
 * (the standard MCP stdio transport). Just enough to initialize and call one
 * tool. Not a full SDK — kept dependency-free on purpose.
 */
class McpStdioClient {
  private proc: ChildProcessWithoutNullStreams;
  private buffer = '';
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>();

  constructor(cmd: string, args: string[]) {
    this.proc = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'], shell: process.platform === 'win32' });
    this.proc.stdout.on('data', (d) => this.onData(d.toString()));
    this.proc.on('error', () => { /* surfaced via pending rejections/timeouts */ });
  }

  private onData(chunk: string) {
    this.buffer += chunk;
    // MCP stdio frames are newline-delimited JSON (one JSON object per line).
    let idx: number;
    while ((idx = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, idx).trim();
      this.buffer = this.buffer.slice(idx + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.id != null && this.pending.has(msg.id)) {
          const p = this.pending.get(msg.id)!;
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(msg.error.message || 'mcp error'));
          else p.resolve(msg.result);
        }
      } catch { /* ignore non-JSON log lines from the server */ }
    }
  }

  private send(method: string, params: any, timeoutMs: number): Promise<any> {
    const id = this.nextId++;
    const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP timeout on ${method}`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.proc.stdin.write(payload);
    });
  }

  async initialize(timeoutMs: number): Promise<void> {
    await this.send('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'xmt-self-healer', version: '1.0.0' },
    }, timeoutMs);
    // Notify initialized (no response expected).
    this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  }

  callTool(name: string, args: any, timeoutMs: number): Promise<any> {
    return this.send('tools/call', { name, arguments: args }, timeoutMs);
  }

  dispose(): void {
    try { this.proc.kill(); } catch { /* ignore */ }
  }
}
