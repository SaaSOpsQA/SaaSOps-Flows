import { Page, Locator } from '@playwright/test';
import { FormPage } from './form.page';
import { FlowStepDef } from './flow.types';

interface FlowStatusState { cache: Record<string, string> | null; at: number }
/** Status cache shared by all page objects that drive the same browser Page. */
const FLOW_STATUS_STATE = new WeakMap<Page, FlowStatusState>();

/**
 * FlowPage — Flow-diagram engine: node status, resume-point analysis, opening/closing node sections. Driven by an injected FlowStepDef[] so ANY flow can reuse it.
 */
export class FlowPage extends FormPage {
  constructor(page: Page, protected readonly flowSteps: FlowStepDef[]) {
    super(page);
  }

  /**
   * Detect which screen the flow is currently on.
   * Returns one of: 'register-cloud' | 'setup-saasops' | 'blueprint' |
   * 'flow-diagram' | 'unknown'
   */
  /**
   * Ensure we're viewing the flow diagram (not a sub-panel). Waits for the
   * React Flow nodes to be present. Returns true if the diagram is visible.
   */
  async ensureOnFlowDiagram(timeoutMs: number = 60000): Promise<boolean> {
    const node = this.page.locator('[data-id^="node-"]').first();
    await node.waitFor({ state: 'visible', timeout: timeoutMs }).catch(() => {});
    const visible = await node.isVisible().catch(() => false);
    this.log(`On flow diagram: ${visible}`);
    if (visible) await this.fitFlowView();
    return visible;
  }

  /**
   * Zoom the React Flow canvas to "fit view" so ALL nodes are visible. Clicks
   * the React Flow fit-view control (bottom-left controls) if present; falls
   * back to pressing the fit-view button by its title/aria-label. Safe no-op if
   * the control isn't found. Throttled so it doesn't fire on every poll.
   */
  protected _lastFitTs = 0;

  protected async fitFlowView(): Promise<void> {
    // Throttle: only fit at most once every 4s (ensureOnFlowDiagram is called
    // frequently during polling loops).
    if (Date.now() - this._lastFitTs < 4000) return;
    this._lastFitTs = Date.now();

    const clicked = await this.page.evaluate(() => {
      // React Flow fit-view control button. Common selectors:
      //   .react-flow__controls-fitview  (default Controls component)
      //   button[title="fit view" i], [aria-label*="fit" i]
      const sel = [
        '.react-flow__controls-fitview',
        'button[title*="fit" i]',
        'button[aria-label*="fit" i]',
        '.react-flow__controls button:nth-child(3)',
      ];
      for (const s of sel) {
        const el = document.querySelector(s) as HTMLElement | null;
        if (el && el.offsetWidth > 0) { el.click(); return s; }
      }
      return '';
    }).catch(() => '');
    if (clicked) {
      await this.waitDomSettled(200, 500);
    }
  }

  async detectCurrentScreen(): Promise<string> {
    const screen = await this.page.evaluate(() => {
      const body = document.body.innerText;

      // Register Cloud Account screen — has the VM table / Add New Cloud Account
      if (body.includes('Select Application VMs') || body.includes('Add New Cloud Account')) {
        return 'register-cloud';
      }
      // Setup SaaSOps screen — has the Activate button (NOT just the node label)
      if (body.includes('Activate SaaSOps Service') || body.includes('Activate SaaSOps')) {
        return 'setup-saasops';
      }
      // Blueprint detail screen
      if (body.includes('Config Variant') && !document.querySelector('[data-id^="node-"]')) {
        return 'blueprint';
      }
      // Flow diagram — React Flow nodes present (check LAST so node labels
      // don't trigger the screens above)
      if (document.querySelector('[data-id^="node-"]')) {
        return 'flow-diagram';
      }
      return 'unknown';
    });
    this.log(`Current screen detected: "${screen}"`);
    return screen;
  }

  /**
   * Get the status of a flow node: 'completed' | 'in-progress' | 'enabled' | 'not-started' | 'unknown'
   */
  async getNodeStatus(nodeDataId: string): Promise<string> {
    const text = (await this.page.locator(`[data-id="${nodeDataId}"]`).first().textContent().catch(() => '')) ?? '';
    const status = this.classifyNodeStatus(text);
    this.log(`getNodeStatus("${nodeDataId}") = ${status} | text="${text.replace(/\s+/g, ' ').trim().slice(0, 80)}"`);
    return status;
  }

  /**
   * Classify a node's status from its text. Order matters: the MORE SPECIFIC
   * "yet to start" / "not started" / "in progress" / "enabled" are checked
   * BEFORE "completed", so a not-yet-started node is never misread as completed
   * (its text may contain the word "complete" elsewhere, e.g. "complete setup").
   *
   * We also require "completed" to be a whole-word match, not a substring of
   * "complete setup" / "to complete".
   */
  protected classifyNodeStatus(rawText: string): string {
    const lower = (rawText || '').toLowerCase();

    // Most specific states first. Note: badge text is glued to the label with
    // no space, e.g. "Register Cloud AccountCompleted" or "Tenant Lifecycle
    // PluginYet to Start", so we match on substrings (NOT word boundaries).
    if (lower.includes('yet to start') || lower.includes('not started') || lower.includes('not-started')) {
      return 'not-started';
    }
    if (lower.includes('in progress') || lower.includes('in-progress') || lower.includes('processing')) {
      return 'in-progress';
    }
    // "completed" (past tense with 'd') — safe as a plain substring since the
    // label words don't contain it ("complete"/"complete setup" lack the 'd').
    if (lower.includes('completed')) {
      return 'completed';
    }
    if (lower.includes('enabled')) {
      return 'enabled';
    }
    return 'unknown';
  }

  /**
   * DIAGNOSTIC: dump each node's data-id, visible label, and full inner text so
   * we can see exactly what the status badges say and how data-ids map to steps.
   */
  async dumpNodeTexts(): Promise<void> {
    const dump = await this.page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll('[data-id^="node-"]'));
      return nodes.map(n => ({
        id: n.getAttribute('data-id') || '',
        text: (n.textContent || '').replace(/\s+/g, ' ').trim(),
      }));
    }).catch(() => []);
    this.log('── NODE TEXT DUMP ──');
    for (const d of dump) {
      this.log(`   [${d.id}] "${d.text}"`);
    }
    this.log('── END NODE DUMP ──');
  }

  /**
   * Read the status of ALL flow diagram nodes at once.
   * Returns a map: { "node-1": "completed", "node-2": "enabled", ... }
   */
  async getAllNodeStatuses(): Promise<Record<string, string>> {
    await this.waitDomSettled(200, 500);
    const statuses = await this.page.evaluate(() => {
      const classify = (raw: string): string => {
        const t = (raw || '').toLowerCase();
        // Badge text is glued to the label (e.g. "AccountCompleted"), so match
        // on substrings. Most specific states first.
        if (t.includes('yet to start') || t.includes('not started') || t.includes('not-started')) return 'not-started';
        if (t.includes('in progress') || t.includes('in-progress') || t.includes('processing')) return 'in-progress';
        if (t.includes('completed')) return 'completed';
        if (t.includes('enabled')) return 'enabled';
        return 'unknown';
      };
      const result: Record<string, string> = {};
      const nodes = document.querySelectorAll('[data-id^="node-"]');
      nodes.forEach(n => {
        const id = n.getAttribute('data-id') || '';
        const text = (n.textContent || '');
        if (id) result[id] = classify(text);
      });
      return result;
    });
    this.log(`Flow node statuses: ${JSON.stringify(statuses)}`);
    return statuses;
  }

  /**
   * Resolve the flow-diagram data-id for a given step name (from the sheet's
   * step order). Matches by the FLOW_STEPS keyword list (case/space tolerant),
   * then falls back to scanning the live node texts on the diagram.
   * Returns '' if not found.
   */
  async getNodeDataIdByLabel(stepName: string): Promise<string> {
    const norm = (s: string) => s.replace(/[\s&/_-]+/g, ' ').trim().toLowerCase();
    const want = norm(stepName);

    // 1. Match against the known FLOW_STEPS keywords/labels
    for (const step of this.flowSteps) {
      if (norm(step.label) === want) return step.dataId;
      if (step.keywords.some(k => norm(k) === want || want.includes(norm(k)) || norm(k).includes(want))) {
        return step.dataId;
      }
    }

    // 2. Fall back to scanning the actual node texts on the diagram
    const dataId = await this.page.evaluate((w) => {
      const normJs = (s: string) => s.replace(/[\s&/_-]+/g, ' ').trim().toLowerCase();
      const nodes = Array.from(document.querySelectorAll('[data-id^="node-"]'));
      for (const n of nodes) {
        const t = normJs(n.textContent || '');
        if (t.includes(w)) return n.getAttribute('data-id') || '';
      }
      return '';
    }, want).catch(() => '');

    return dataId;
  }

  /**
   * Read each flow step's status by matching the step LABEL inside a node,
   * then classifying that node's text. Returns the status keyed by data-id in
   * canonical step order. This is robust to data-id numbering that doesn't
   * follow visual order.
   */
  /**
   * Cached node statuses + the time they were read. A single flow-diagram scan
   * is reused across rapid successive calls (e.g. multiple shouldProcessNode
   * calls within the same step) instead of re-reading the DOM and re-waiting
   * every time. This makes the flow far faster than scanning per step.
   */
  // The cache lives in a per-Page store (not on the instance) so every step page
  // object sharing one browser page also shares ONE cache and one invalidation.
  private get statusState(): FlowStatusState {
    let s = FLOW_STATUS_STATE.get(this.page);
    if (!s) { s = { cache: null, at: 0 }; FLOW_STATUS_STATE.set(this.page, s); }
    return s;
  }
  protected get statusCache(): Record<string, string> | null { return this.statusState.cache; }
  protected set statusCache(v: Record<string, string> | null) { this.statusState.cache = v; }
  protected get statusCacheAt(): number { return this.statusState.at; }
  protected set statusCacheAt(v: number) { this.statusState.at = v; }

  protected static readonly STATUS_CACHE_TTL_MS = 4000;

  /** Invalidate the status cache (call after an action changes node state). */
  invalidateStatusCache(): void {
    this.statusCache = null;
    this.statusCacheAt = 0;
  }

  /**
   * Read every node's status in ONE fast DOM scan and map it to the canonical
   * steps. Results are cached for a short TTL so repeated calls in the same
   * step don't re-scan. Pass force=true to bypass the cache.
   *
   * Speed: a single page.evaluate reads all nodes at once (parallel in-DOM),
   * with NO per-step waits. Only retries (briefly) if badges haven't painted.
   */
  async getStatusByLabels(force = false): Promise<Record<string, string>> {
    // Serve from cache when fresh.
    if (!force && this.statusCache && (Date.now() - this.statusCacheAt) < FlowPage.STATUS_CACHE_TTL_MS) {
      return this.statusCache;
    }

    await this.ensureOnFlowDiagram(20000).catch(() => {});

    // Read ALL node texts in a single DOM pass, retrying only until badges
    // have painted (so we don't return all-"unknown"). Max ~4.5s.
    let result: Record<string, string> = {};
    for (let attempt = 0; attempt < 3; attempt++) {
      const nodeData = await this.page.evaluate(() => {
        return Array.from(document.querySelectorAll('[data-id^="node-"]')).map(n => ({
          id: n.getAttribute('data-id') || '',
          text: (n.textContent || '').replace(/\s+/g, ' ').trim(),
        }));
      }).catch(() => [] as { id: string; text: string }[]);

      result = {};
      for (const step of this.flowSteps) {
        const match = nodeData.find(nd =>
          step.keywords.some(k => nd.text.toLowerCase().includes(k))
        );
        result[step.dataId] = match ? this.classifyNodeStatus(match.text) : 'unknown';
      }

      if (Object.values(result).some(s => s !== 'unknown')) break;
      await this.waitDomSettled(300, 1200);
    }

    this.statusCache = result;
    this.statusCacheAt = Date.now();
    this.log(`Status by labels: ${JSON.stringify(result)}`);
    return result;
  }

  /**
   * Analyze the whole flow ONCE after opening a profile:
   *  - read every node's status (waiting for badges to render),
   *  - find the last Completed node,
   *  - find the first "Yet to Start"/Enabled node AFTER it (the resume point).
   *
   * Returns a summary used to decide where to continue from.
   */
  async analyzeFlow(): Promise<{
    statuses: Record<string, string>;
    lastCompletedNode: string;
    resumeNode: string;
  }> {
    this.log('── Analyzing flow completion ──');
    // Fresh read (force) — this is the authoritative scan right after opening
    // the profile; it also primes the cache for the per-step checks that follow.
    const statuses = await this.getStatusByLabels(true);

    // Canonical step order from FLOW_STEPS (NOT data-id numeric sort)
    const ids = this.flowSteps.map(s => s.dataId);

    // Last completed step in canonical order
    let lastCompletedNode = '';
    for (const id of ids) {
      if (statuses[id] === 'completed') lastCompletedNode = id;
    }

    // First non-completed step AFTER the last completed one (the resume point)
    let resumeNode = '';
    const startIdx = lastCompletedNode ? ids.indexOf(lastCompletedNode) + 1 : 0;
    for (let i = startIdx; i < ids.length; i++) {
      if (statuses[ids[i]] !== 'completed') { resumeNode = ids[i]; break; }
    }

    // Pretty log of the analysis
    for (const id of ids) {
      this.log(`   ${id}: ${statuses[id]}`);
    }
    this.log(`── Last completed: "${lastCompletedNode || 'none'}" | Resume from: "${resumeNode || 'all done'}" ──`);

    return { statuses, lastCompletedNode, resumeNode };
  }

  /**
   * Find the first actionable node AFTER the LAST completed node.
   *
   * Rationale: optional steps (e.g. Add Scripts) always show "Enabled" even
   * after we've done them, so scanning from node-1 would re-open them. Instead
   * we find the highest-numbered Completed node and return the first
   * non-completed node that comes AFTER it. Falls back to findFirstPendingNode
   * if nothing is completed yet.
   *
   * Returns the data-id (e.g. "node-6") or '' if nothing actionable remains.
   */
  async findNextNodeAfterLastCompleted(): Promise<string> {
    const statuses = await this.getAllNodeStatuses();
    const ids = Object.keys(statuses).sort((a, b) => {
      const na = parseInt(a.replace('node-', '')) || 0;
      const nb = parseInt(b.replace('node-', '')) || 0;
      return na - nb;
    });

    // Index of the last completed node
    let lastCompletedIdx = -1;
    for (let i = 0; i < ids.length; i++) {
      if (statuses[ids[i]] === 'completed') lastCompletedIdx = i;
    }

    // First non-completed node AFTER the last completed one
    for (let i = lastCompletedIdx + 1; i < ids.length; i++) {
      if (statuses[ids[i]] !== 'completed') {
        this.log(`Next node after last completed (${lastCompletedIdx >= 0 ? ids[lastCompletedIdx] : 'none'}): "${ids[i]}" (${statuses[ids[i]]})`);
        return ids[i];
      }
    }
    this.log('No actionable node after last completed');
    return '';
  }

  /**
   * Find the first node (in order node-1, node-2, ...) that is NOT completed.
   * Returns the data-id (e.g. "node-2") or '' if all completed.
   */
  async findFirstPendingNode(): Promise<string> {
    const statuses = await this.getAllNodeStatuses();
    // Sort node ids by numeric order
    const ids = Object.keys(statuses).sort((a, b) => {
      const na = parseInt(a.replace('node-', '')) || 0;
      const nb = parseInt(b.replace('node-', '')) || 0;
      return na - nb;
    });
    for (const id of ids) {
      if (statuses[id] !== 'completed') {
        this.log(`First pending node: "${id}" (${statuses[id]})`);
        return id;
      }
    }
    this.log('All nodes completed');
    return '';
  }

  /**
   * A node is "actionable" if it's NOT completed and NOT unknown — i.e. it's
   * enabled / yet-to-start / in-progress and ready to be worked on.
   */
  async isNodeActionable(nodeDataId: string): Promise<boolean> {
    const status = await this.getNodeStatus(nodeDataId);
    return status === 'enabled' || status === 'not-started' || status === 'in-progress';
  }

  /**
   * Returns true if the node should be SKIPPED (already completed).
   */
  async shouldSkipNode(nodeDataId: string): Promise<boolean> {
    const status = await this.getNodeStatus(nodeDataId);
    this.log(`Node "${nodeDataId}" status: ${status}`);
    return status === 'completed';
  }

  /**
   * Decide whether a step should process its target node.
   *
   * SKIP the node (return false) if EITHER:
   *   - the node itself is already Completed, OR
   *   - the node comes BEFORE the last Completed node (the flow has already
   *     moved past it — e.g. an optional Add Scripts step that still shows
   *     "Enabled" even though we're already further along).
   *
   * PROCESS the node (return true) only if it is at/after the last completed
   * node AND is not itself completed — i.e. it's the next real work item.
   */
  async shouldProcessNode(nodeDataId: string): Promise<boolean> {
    // Read status by STEP LABEL in canonical order (robust to data-id numbering).
    // Uses the short-lived status cache so repeated checks don't re-scan.
    const statuses = await this.getStatusByLabels();

    // Canonical order index for each step
    const order = this.flowSteps.map(s => s.dataId);
    const targetIdx = order.indexOf(nodeDataId);
    const targetStatus = statuses[nodeDataId] ?? 'unknown';

    // Index of the last completed step in canonical order
    let lastCompletedIdx = -1;
    for (let i = 0; i < order.length; i++) {
      if (statuses[order[i]] === 'completed') lastCompletedIdx = i;
    }

    if (targetStatus === 'completed') {
      this.log(`shouldProcessNode("${nodeDataId}") → false (completed)`);
      return false;
    }
    if (targetIdx >= 0 && lastCompletedIdx >= 0 && targetIdx <= lastCompletedIdx) {
      this.log(`shouldProcessNode("${nodeDataId}") → false (step #${targetIdx} ≤ last completed #${lastCompletedIdx})`);
      return false;
    }
    this.log(`shouldProcessNode("${nodeDataId}") → true (step #${targetIdx}, last completed #${lastCompletedIdx}, status ${targetStatus})`);
    return true;
  }

  /**
   * Read node statuses, waiting until the status badges have actually rendered
   * (i.e. at least one node reports a concrete status other than "unknown").
   * Prevents reading all-"unknown" during the brief window after the diagram
   * appears but before the per-node status badges paint.
   */
  protected async readStatusesWhenReady(maxWaitMs: number = 20000): Promise<Record<string, string>> {
    await this.ensureOnFlowDiagram(maxWaitMs).catch(() => {});
    const start = Date.now();
    let statuses: Record<string, string> = {};
    while (Date.now() - start < maxWaitMs) {
      statuses = await this.getAllNodeStatuses();
      const values = Object.values(statuses);
      const anyConcrete = values.some(s => s !== 'unknown');
      if (values.length > 0 && anyConcrete) {
        return statuses;
      }
      this.log('  node statuses not ready yet (all unknown) — waiting');
      await this.waitDomSettled(400, 2000);
    }
    this.log('⚠ Node statuses still not fully ready — using last read');
    return statuses;
  }

  /**
   * Check if a flow diagram node is already Completed.
   * @param nodeDataId - e.g. "node-1"
   */
  async isNodeCompleted(nodeDataId: string): Promise<boolean> {
    const nodeText = await this.page.locator(`[data-id="${nodeDataId}"]`).first().textContent().catch(() => '');
    // Use the same classification as getNodeStatus so a "Yet to Start" node is
    // never misread as completed.
    const completed = this.classifyNodeStatus(nodeText ?? '') === 'completed';
    this.log(`Node "${nodeDataId}" status: ${completed ? 'Completed' : 'Not Completed'}`);
    return completed;
  }

  /**
   * Wait for a "Proceed"/"Next" button to become visible AND enabled, then click it.
   * Polls every 5s up to the given timeout. Returns true if clicked.
   */
  async clickProceedWhenReady(timeoutMs: number = 120000): Promise<boolean> {
    this.log('Waiting for Proceed/Next button to become ready');
    const proceedBtn = this.page.locator('button:has-text("Proceed"), button:has-text("Next")').last();
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const visible = await proceedBtn.isVisible().catch(() => false);
      const enabled = visible ? await proceedBtn.isEnabled().catch(() => false) : false;
      if (visible && enabled) {
        await proceedBtn.scrollIntoViewIfNeeded().catch(() => {});
        await proceedBtn.click({ force: true });
        this.log('✓ Proceed clicked');
        await this.page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
        await this.waitDomSettled(300, 800);
        return true;
      }
      await this.waitDomSettled(500, 5000);
    }
    this.log('⚠ Proceed button did not become ready');
    return false;
  }

  /**
   * Click the "Setup" button on a flow diagram node by its data-id.
   * Flow nodes are React Flow turbo nodes:
   *   node-1 = Register Cloud Account
   *   node-2 = Setup SaaSOps Service
   *   node-3 = Generate Blueprint & Config Variant
   *   node-4 = Add Scripts/Config Files
   *   node-5 = Create Snapshot
   *   node-6 = SaaSBox
   * @param nodeDataId - e.g. "node-1"
   * @param nodeLabel - human label for logging
   */
  /**
   * Public condition-based settle for use by the spec — waits for network idle
   * and the DOM to stop mutating (NO fixed sleep). Replaces spec-level
   * `page.waitForTimeout(...)` calls after navigation/section open.
   */
  async settleNow(timeoutMs = 10000): Promise<void> {
    await this.settle(timeoutMs);
  }

  /**
   * Page markers that UNIQUELY identify each section's detail page. Used by
   * ensureOnSection to VERIFY we're on the right page before acting.
   * Keyed by node data-id.
   */
  // Each section is verified PRIMARILY by its PANEL TITLE (the heading shown at
  // the top of the right-side detail panel, e.g. "Setup SaaSOps™ Service").
  // `titles` are accepted heading texts (normalized, ™/punct-insensitive).
  // `isOn` is a secondary body-marker fallback (panel-only text; NEVER the bare
  // flow-diagram node label).
  protected readonly SECTION_MARKERS: Record<string, { label: string; titles: string[]; isOn: (body: string) => boolean }> = {
    'node-1': {
      label: 'Register Cloud Account',
      titles: ['Register Cloud Account'],
      isOn: (b) => /select application vms|add new cloud account|cloud provider & account|select a provider|new deployment/i.test(b),
    },
    'node-2': {
      label: 'Setup SaaSOps™ Service',
      titles: ['Setup SaaSOps™ Service', 'Setup SaaSOps Service'],
      isOn: (b) => /activate saasops|prerequisites|set up and activate saasops/i.test(b),
    },
    'node-3': {
      label: 'Generate Blueprint & Config Variant',
      titles: ['Generate Blueprint & Config Variant'],
      // The Blueprint detail panel shows the heading "Generate Blueprint &
      // Config Variant" plus config-variant fields. panelBodyText() includes the
      // heading (it lives outside the node cards), so match that too.
      isOn: (b) => /generate blueprint & config variant|available config variant|config variant name|saas\/marketplace blueprint name|generate the blueprint and configuration variant|blueprint name/i.test(b),
    },
    'node-4': {
      label: 'Add Scripts/Config Files',
      titles: ['Add Scripts/Config Files', 'Add Scripts/Config Files (Optional)', 'Add Scripts'],
      isOn: (b) => /add script|upload script|script description|script type|script name/i.test(b),
    },
    'node-5': {
      label: 'Create Snapshot',
      titles: ['Create Snapshot'],
      isOn: (b) => /snapshot name|create a snapshot|vm snapshot details/i.test(b),
    },
    'node-6': {
      label: 'Tenant Lifecycle Plugin',
      titles: ['Tenant Lifecycle Plugin'],
      isOn: (b) => /upload plugin|lifecycle plugin management|download template|tenant create.*tenant delete/i.test(b),
    },
    'node-8': {
      label: 'Subscription Plan',
      titles: ['Subscription Plan'],
      isOn: (b) => /create subscription plan|marketplace category|billing method|publish in marketplace/i.test(b),
    },
  };

  /**
   * Read the CURRENT detail-panel TITLE (the heading at the top of the right
   * panel). The panel header is the title + a subtitle next to an icon; we read
   * the most prominent heading-like element that is NOT a flow-diagram node.
   * Returns '' when on the bare diagram (no panel open).
   */
  async readPanelTitle(): Promise<string> {
    return await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
      const inFlowNode = (el: Element) => !!el.closest('[data-id^="node-"], .react-flow');
      const candidates = Array.from(document.querySelectorAll(
        'h1, h2, h3, h4, [class*="title" i], [class*="heading" i]'
      )) as HTMLElement[];

      // The EXACT section panel titles (most specific first) — prefer a FULL
      // match so a sub-section like "Available Config Variant" is NOT mistaken
      // for the panel title "Generate Blueprint & Config Variant".
      const KNOWN_TITLES = [
        'Generate Blueprint & Config Variant',
        'Register Cloud Account',
        'Setup SaaSOps™ Service',
        'Setup SaaSOps Service',
        'Add Scripts/Config Files (Optional)',
        'Add Scripts/Config Files',
        'Create Snapshot',
        'Tenant Lifecycle Plugin',
        'Subscription Plan',
      ];
      const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
      // PASS 1: return a heading whose text EXACTLY equals a known panel title.
      for (const el of candidates) {
        if (el.offsetWidth === 0 || el.offsetHeight === 0 || inFlowNode(el)) continue;
        const t = n(el.textContent || '');
        if (KNOWN_TITLES.some(k => norm(k) === norm(t))) return t;
      }
      // PASS 2: a heading that looks like a section name (loose contains).
      for (const el of candidates) {
        if (el.offsetWidth === 0 || el.offsetHeight === 0) continue;
        if (inFlowNode(el)) continue;
        const t = n(el.textContent || '');
        if (t.length >= 3 && t.length <= 60
          && !/^(customer|name|type|application name|set default|search)$/i.test(t)) {
          if (/register cloud|saasops|blueprint|config variant|add scripts|snapshot|lifecycle plugin|subscription plan|stream|saasbox|reseller|observability|tenant/i.test(t)) {
            return t;
          }
        }
      }
      // Fallback: the first prominent non-node heading, if any.
      for (const el of candidates) {
        if (el.offsetWidth === 0) continue;
        if (inFlowNode(el)) continue;
        const t = n(el.textContent || '');
        if (t.length >= 3 && t.length <= 60) return t;
      }
      return '';
    }).catch(() => '');
  }

  /**
   * VERIFY-THEN-ACT guard: ensure the UI is actually on the expected section's
   * detail page BEFORE the caller performs that section's actions.
   *
   * Flow:
   *   1. Check if the current page matches the section's unique markers.
   *   2. If NOT, open the section's node (clickFlowNodeSetup) and re-check.
   *   3. Retry open+verify up to `maxTries`.
   *
   * Returns true when the correct page is confirmed; false otherwise (caller
   * should then stop so the log stays in sync with the UI).
   *
   * @param nodeDataId  e.g. "node-1"
   * @param label       human label (defaults to the marker's label)
   */
  async ensureOnSection(nodeDataId: string, label?: string, maxTries = 3): Promise<boolean> {
    const marker = this.SECTION_MARKERS[nodeDataId];
    const name = label || marker?.label || nodeDataId;
    if (!marker) {
      this.log(`ensureOnSection: no markers for ${nodeDataId} — opening node and continuing`);
      await this.clickFlowNodeSetup(nodeDataId, name).catch(() => {});
      return true;
    }

    // Normalize for title comparison: lowercase, strip ™ and non-alphanumerics.
    const norm = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const wantTitles = (marker.titles || [name]).map(norm);

    const onPage = async (): Promise<boolean> => {
      // GUARD: a detail panel must actually be OPEN. If we're on the bare flow
      // diagram (no panel), the section page is NOT open — return false so the
      // caller clicks the node. This prevents a false "verified" from a node
      // LABEL on the diagram (e.g. "Add Scripts/Config Files") matching markers.
      const panelOpen = await this.isAnySectionPanelOpen();
      if (!panelOpen) {
        this.log('  No detail panel open (on bare diagram) — section page NOT confirmed');
        return false;
      }

      // Detail-panel text EXCLUDING the React Flow diagram — used for the
      // section's OWN unique markers (so a node LABEL can never false-match).
      const body = await this.panelBodyText();

      // Confirm by EITHER the panel TITLE matching this section OR this
      // section's OWN unique body markers. The title reader can be imprecise
      // (it may pick a sub-heading), so the section-specific body markers are a
      // valid second confirmation — and they can't false-match other sections
      // because they are unique panel text (and node labels are stripped above).
      const title = await this.readPanelTitle();
      const t = norm(title);
      const titleMatch = !!title && wantTitles.some(w => t === w || t.startsWith(w) || w.startsWith(t) || t.includes(w));
      const bodyMatch = marker.isOn(body);

      if (titleMatch) {
        this.log(`  Page title confirmed: "${title}"`);
        return true;
      }
      if (bodyMatch) {
        this.log(`  Page confirmed via body markers (title read: "${title || '(none)'}")`);
        return true;
      }
      this.log(`  Not on "${name}" — title: "${title || '(none)'}", body markers: no match`);
      return false;
    };

    for (let attempt = 1; attempt <= maxTries; attempt++) {
      if (await onPage()) {
        this.log(`✓ Verified on "${name}" page (attempt ${attempt})`);
        return true;
      }
      this.log(`Not on "${name}" page yet — opening node ${nodeDataId} (attempt ${attempt}/${maxTries})`);
      // Close any lingering panel, return to the diagram, then open the node.
      await this.returnToFlowDiagram(60000).catch(() => {});
      await this.clickFlowNodeSetup(nodeDataId, name).catch(() => {});
      await this.settle(8000).catch(() => {});
      // Give the detail page a moment to render its markers.
      await this.waitUntil(onPage, 8000, 400).catch(() => false);
    }

    const ok = await onPage();
    this.log(ok ? `✓ Verified on "${name}" page` : `⚠ Could NOT confirm the "${name}" page after ${maxTries} attempts`);
    return ok;
  }

  /**
   * True if ANY section detail panel is currently open (Register Cloud, Setup
   * SaaSOps, Blueprint, Add Scripts, Snapshot, Lifecycle Plugin, Subscription
   * Plan). Detected by panel-only markers that never appear on the bare diagram.
   */
  /**
   * Collect visible text from the page EXCLUDING the React Flow diagram (its
   * nodes). This is the "detail panel" text — used for section markers so a node
   * LABEL on the bare diagram can never be mistaken for an open panel.
   * Reliable because it walks the DOM and skips the .react-flow subtree, rather
   * than string-stripping concatenated node text from body.innerText.
   */
  protected async panelBodyText(): Promise<string> {
    return await this.page.evaluate(() => {
      // Collect VISIBLE text from every element that is NOT part of the React
      // Flow diagram (its container or node cards). We iterate visible elements
      // and read their OWN direct text (childNodes that are text), skipping any
      // element inside `.react-flow` or inside a `[data-id^="node-"]` card.
      //
      // Why not a tree-walk that prunes `.react-flow`? The Blueprint/section
      // detail panel can be a SIBLING that shares a layout container with the
      // diagram; pruning a shared ancestor would drop the panel too. Iterating
      // all elements and filtering each one individually avoids that.
      const parts: string[] = [];
      const all = Array.from(document.querySelectorAll('body *')) as HTMLElement[];
      for (const el of all) {
        // Skip the diagram container and anything inside it / inside a node card.
        if (el.classList && el.classList.contains('react-flow')) continue;
        if (el.closest('.react-flow')) continue;
        if (el.closest('[data-id^="node-"]')) continue;
        if (el.closest('.wf-node-card, .wf-node-card--clickable')) continue;
        // Must be visible.
        if (el.offsetWidth === 0 && el.offsetHeight === 0) continue;
        // Read ONLY this element's direct text nodes (avoid duplicating text
        // from descendants, which are visited separately).
        for (const child of Array.from(el.childNodes)) {
          if (child.nodeType === Node.TEXT_NODE) {
            const t = (child.textContent || '').replace(/\s+/g, ' ').trim();
            if (t) parts.push(t);
          }
        }
      }
      return parts.join(' ');
    }).catch(() => '');
  }

  protected async isAnySectionPanelOpen(): Promise<boolean> {
    const b = (await this.panelBodyText()).toLowerCase();
    return (
      /select application vms|add new cloud account|cloud provider & account/.test(b) ||  // Register Cloud
      /activate saasops|saasops.{0,3} service status|prerequisites/.test(b) ||             // Setup SaaSOps
      /generate blueprint & config variant|available config variant|config variant name|saas\/marketplace blueprint name|blueprint name/.test(b) || // Blueprint
      /add script|upload script|script description|script type/.test(b) ||                 // Add Scripts
      /snapshot name|vm snapshot details/.test(b) ||                                       // Snapshot
      /upload plugin|lifecycle plugin management|download template/.test(b) ||             // Lifecycle Plugin
      /create subscription plan|marketplace category|billing method/.test(b)               // Subscription Plan
    );
  }

  /**
   * Close the currently-open section detail panel (its Close/Back/X control, or
   * Escape) and wait until the panel markers are gone (back to the diagram).
   */
  protected async closeOpenSectionPanel(): Promise<void> {
    const closeBtn = this.page.locator(
      'button[aria-label="close" i], button[aria-label="Close" i], button[aria-label="back" i], ' +
      'button:has-text("Close"), button:has-text("Back"), .MuiDrawer-root button:has-text("×"), ' +
      'svg[data-testid="CloseIcon"], [class*="close" i] button'
    ).first();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click({ force: true }).catch(() => {});
    } else {
      await this.page.keyboard.press('Escape').catch(() => {});
    }
    // Wait until no panel markers remain (bounded) so the diagram is clear.
    await this.waitUntil(async () => !(await this.isAnySectionPanelOpen()), 8000, 300).catch(() => false);
    await this.waitDomSettled(200, 500);
  }

  async clickFlowNodeSetup(nodeDataId: string, nodeLabel: string): Promise<void> {
    this.log(`Opening flow node "${nodeLabel}" (${nodeDataId})`);
    // CLOSE any OPEN detail panel first — otherwise clicking a node card in the
    // left diagram won't navigate (the open panel stays), and the node-open
    // "detection" would falsely match the OPEN panel's markers (e.g. clicking
    // "Create Snapshot" while the Setup SaaSOps panel is still showing).
    if (await this.isAnySectionPanelOpen()) {
      this.log('  A section panel is open — closing it before opening the node');
      await this.closeOpenSectionPanel();
    }
    await this.ensureOnFlowDiagram(30000).catch(() => {});
    await this.waitDomSettled(200, 500);

    const node = this.page.locator(`[data-id="${nodeDataId}"]`).first();
    await node.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});

    // NEW React Flow "workflowNode" structure (from live DOM):
    //   .react-flow__node .react-flow__node-workflowNode .selectable  [data-id]
    //     > div   (the card, cursor:pointer)   ← click target (FIRST CHILD div)
    //         span[title="Tenant Lifecycle Plugin"]   ← node title
    //         div (absolute, top) → status badge (Completed / Yet to Start ...)
    //   Disabled/locked card: the child div has aria-disabled="true",
    //   cursor:not-allowed, opacity:0.75, filter:grayscale(1).
    // The clickable element is the node's FIRST CHILD div (the styled card).
    const cardLocator = node.locator('> div').first();

    // STRONGEST target: the clickable card addressed by its own aria-label, e.g.
    //   div.wf-node-card--clickable[aria-label="Add Scripts/Config Files (Optional)"]
    // This is the real click target in the current UI and does not depend on the
    // React Flow wrapper's data-id.
    //
    // IMPORTANT: node titles may contain special glyphs like the trademark "™"
    // (e.g. aria-label="Setup SaaSOps™ Service") that the passed label lacks
    // ("Setup SaaSOps Service"). So we match TOLERANTLY: mark the card whose
    // NORMALIZED aria-label (lowercased, non-alphanumerics stripped) EQUALS or
    // CONTAINS the normalized wanted label. Falls back to exact/starts-with CSS.
    await this.page.evaluate((want) => {
      const norm = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const wn = norm(want);
      document.querySelectorAll('[data-xmt-nodecard]').forEach(e => e.removeAttribute('data-xmt-nodecard'));
      const cards = Array.from(document.querySelectorAll('div.wf-node-card--clickable, [aria-label].wf-node-card--clickable'));
      const match = cards.find(c => {
        const al = norm(c.getAttribute('aria-label') || '');
        return al === wn || al.startsWith(wn) || al.includes(wn) || wn.includes(al);
      });
      if (match) match.setAttribute('data-xmt-nodecard', 'true');
    }, nodeLabel).catch(() => {});

    const esc = nodeLabel.replace(/"/g, '\\"');
    const ariaCard = this.page.locator(
      `[data-xmt-nodecard="true"], ` +
      `div.wf-node-card--clickable[aria-label="${esc}"], ` +
      `div.wf-node-card--clickable[aria-label^="${esc}"], ` +
      `[aria-label="${esc}"].wf-node-card--clickable`
    ).first();

    // Mouse-coordinate click on a card's center — best mimics a real user and is
    // most reliable for React Flow nodes.
    const mouseClickBox = async (loc: Locator, what: string) => {
      const box = await loc.boundingBox().catch(() => null);
      if (!box) throw new Error(`no box (${what})`);
      await this.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await this.page.waitForTimeout(150);
      await this.page.mouse.down();
      await this.page.waitForTimeout(80);
      await this.page.mouse.up();
    };
    const mouseClickCard = () => mouseClickBox(cardLocator, 'card first-child');

    const strategies: { name: string; run: () => Promise<void> }[] = [
      {
        name: 'wf-node-card[aria-label] mouse-coord click',
        run: async () => {
          if (!(await ariaCard.isVisible().catch(() => false))) throw new Error('no aria card');
          await ariaCard.scrollIntoViewIfNeeded().catch(() => {});
          await mouseClickBox(ariaCard, 'aria card');
        },
      },
      {
        name: 'wf-node-card[aria-label] (real click)',
        run: async () => {
          if (await ariaCard.isVisible().catch(() => false)) await ariaCard.click();
          else throw new Error('no aria card');
        },
      },
      {
        name: 'wf-node-card[aria-label] (force click)',
        run: async () => {
          if (await ariaCard.isVisible().catch(() => false)) await ariaCard.click({ force: true });
          else throw new Error('no aria card');
        },
      },
      { name: 'card first-child div mouse-coord click', run: mouseClickCard },
      {
        name: 'card first-child div (real click)',
        run: async () => {
          if (await cardLocator.isVisible().catch(() => false)) await cardLocator.click();
          else throw new Error('no card div');
        },
      },
      {
        name: 'node span[title] (real click)',
        run: async () => {
          const title = node.locator('span[title]').first();
          if (await title.isVisible().catch(() => false)) await title.click();
          else throw new Error('no span[title]');
        },
      },
      {
        name: 'node wrapper (real click)',
        run: async () => {
          if (await node.isVisible().catch(() => false)) await node.click();
          else throw new Error('no node');
        },
      },
      {
        name: 'card first-child div (force)',
        run: async () => { await cardLocator.click({ force: true }); },
      },
      {
        name: 'card first-child div (double-click)',
        run: async () => { await cardLocator.dblclick(); },
      },
    ];

    for (const strat of strategies) {
      await node.scrollIntoViewIfNeeded().catch(() => {});
      this.log(`  Trying to open via: ${strat.name}`);
      await strat.run().catch((e) => this.log(`    (${strat.name} failed: ${e})`));
      await this.waitDomSettled(300, 800);
      await this.page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});

      // Opened when a detail page/panel appears. NOTE: React Flow keeps the
      // diagram mounted, so "left the diagram" is unreliable — rely on markers.
      const opened = await this.page.evaluate(() => {
        // Build the body text EXCLUDING the flow-diagram nodes, so node labels
        // (e.g. "Subscription Plan", "Stream & UBB") on the bare diagram don't
        // count as a page having opened. We clone body text minus node text.
        const fullBody = document.body.innerText;
        let nodeText = '';
        document.querySelectorAll('[data-id^="node-"]').forEach(n => {
          nodeText += ' ' + (n.textContent || '');
        });
        // Panel text = everything on the page that's NOT inside a flow node.
        // Approximate by checking markers that are UNIQUE to detail pages, plus
        // concrete form controls that never exist on the bare diagram.
        const body = fullBody;

        // Markers that are unique to a detail page (never a bare node label).
        const uniquePageMarker =
          /upload plugin/i.test(body)
          || /lifecycle plugin management/i.test(body)
          || /activate saasops/i.test(body)
          || /select application vms/i.test(body)
          || /add new cloud account/i.test(body)
          || /config variant/i.test(body)
          || /snapshot name/i.test(body)
          || /saasbox name/i.test(body)
          || /application port/i.test(body)
          // Add Scripts / Config Files page markers
          || /add script/i.test(body)
          || /upload script/i.test(body)
          || /script description/i.test(body)
          || /script type/i.test(body)
          || /config file/i.test(body)
          || /marketplace type/i.test(body)
          || /create subscription plan/i.test(body)
          // Stream & UBB page text markers (tabs / column headers / subtitle)
          || /kb stream/i.test(body)
          || /custom stream/i.test(body)
          || /ai stream/i.test(body)
          || /set up streams and quantization/i.test(body)
          || /quantization rules/i.test(body)
          || (/stream name/i.test(body) && /metering/i.test(body) && /monitoring/i.test(body));

        // Concrete controls that only exist once a detail page/form is open.
        const hasStreamNameInput = !!document.querySelector('input[placeholder*="Stream Name" i]');
        // The Subscription Plan page toolbar has a GRID/TABLE toggle + "+" add.
        const hasSubPlanToolbar =
          /subscription plan/i.test(fullBody.replace(nodeText, ''))
          && (/\bgrid\b/i.test(body) && /\btable\b/i.test(body));

        return uniquePageMarker || hasStreamNameInput || hasSubPlanToolbar;
      }).catch(() => false);

      if (opened) {
        this.log(`✓ Node "${nodeLabel}" opened via ${strat.name}`);
        return;
      }
      await this.ensureOnFlowDiagram(10000).catch(() => {});
    }

    this.log(`⚠ Node "${nodeLabel}" (${nodeDataId}) did not open after all strategies`);
  }

  /**
   * Generic: close the current sub-panel and reopen a node section from the
   * flow diagram. Refreshes ONLY the section — NOT the whole browser.
   */
  protected async reopenNodeSection(nodeDataId: string, nodeLabel: string): Promise<void> {
    this.log(`Closing and reopening section "${nodeLabel}" (${nodeDataId})`);
    const closeBtn = this.page.locator(
      'button[aria-label="close"], button[aria-label="Close"], button:has-text("Close"), button:has-text("Back"), .MuiDrawer-root button:has-text("×")'
    ).first();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click({ force: true }).catch(() => {});
      await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      await this.waitDomSettled(200, 500);
    } else {
      await this.page.keyboard.press('Escape').catch(() => {});
      await this.waitDomSettled(200, 500);
    }

    await this.ensureOnFlowDiagram(30000);
    await this.waitDomSettled(200, 500);
    await this.clickFlowNodeSetup(nodeDataId, nodeLabel);
  }

  /**
   * True when the Setup SaaSOps panel is showing the "No VMs to display" empty
   * state (VM list not loaded). Used to decide whether to re-open the node.
   */
  protected async saasOpsHasNoVms(): Promise<boolean> {
    return await this.page.evaluate(() => {
      const body = document.body.innerText || '';
      if (!/no vms to display/i.test(body)) return false;
      // Only count it if we're actually on the Setup SaaSOps panel (its header /
      // VM-table column exists), not some unrelated empty table.
      return /setup saasops|saasops.{0,3} service status|search by vm name/i.test(body);
    }).catch(() => false);
  }

  /**
   * Close the current sub-section (optional step with no Proceed button) and
   * open a target node from the flow diagram. Used after adding a script: the
   * Add Scripts step is optional, so we close it and open the Snapshot node.
   */
  async closeSectionAndOpenNode(nodeDataId: string, nodeLabel: string): Promise<void> {
    this.log(`Closing current section and opening "${nodeLabel}" (${nodeDataId})`);

    // Guard: if the page/context was torn down (e.g. a prior action triggered a
    // navigation), bail out gracefully instead of throwing.
    if (this.page.isClosed()) {
      this.log('⚠ Page is closed — cannot close section / open node');
      return;
    }

    // Close via the panel's X / Close / Cancel control, or Escape.
    const closeBtn = this.page.locator(
      'button[aria-label="close"], button[aria-label="Close"], button:has-text("Close"), button:has-text("Cancel"), button:has-text("Back"), .MuiDialog-root [aria-label="close"]'
    ).first();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click({ force: true }).catch(() => {});
      await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      await this.waitDomSettled(200, 500).catch(() => {});
    } else {
      await this.page.keyboard.press('Escape').catch(() => {});
      await this.waitDomSettled(200, 500).catch(() => {});
    }

    if (this.page.isClosed()) {
      this.log('⚠ Page closed after closing section — skipping node open');
      return;
    }

    // Return to the flow diagram, then open the target node.
    await this.ensureOnFlowDiagram(30000).catch(() => {});
    await this.waitDomSettled(200, 500).catch(() => {});
    if (this.page.isClosed()) { this.log('⚠ Page closed — skipping node open'); return; }
    await this.clickFlowNodeSetup(nodeDataId, nodeLabel).catch((e) =>
      this.log(`⚠ Could not open "${nodeLabel}": ${String(e).slice(0, 80)}`));
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await this.waitDomSettled(300, 800).catch(() => {});
  }

  /**
   * Return to the flow diagram from any sub-page/panel. Closes an open panel
   * (X/Close/Back/Cancel or Escape) if the diagram isn't already visible, then
   * waits for the React Flow nodes to appear.
   */
  /**
   * Close the currently-open section/panel (via its X / Close / Back / Cancel
   * control, or Escape) and wait for the flow diagram to be visible again.
   * Refreshes ONLY the section — NOT the browser.
   */
  async closeCurrentSection(): Promise<void> {
    this.log('Closing current section');
    this.invalidateStatusCache(); // state may have changed before closing

    // Already closed? (flow diagram visible, no panel) — nothing to do.
    if (await this.isBackOnDiagram()) { this.log('  Already on flow diagram'); return; }

    // Retry the close sequence up to 4 times (the panel can be slow to close
    // right after a save, and a success toast can briefly block the X).
    for (let attempt = 0; attempt < 4; attempt++) {
    let closed = false;

    // 1. Explicit labelled/text close buttons.
    const labelled = this.page.locator(
      'button[aria-label="close"], button[aria-label="Close"], [aria-label="close"], [aria-label="Close"], ' +
      'button:has-text("Close"), button:has-text("Back"), .MuiDialog-root [aria-label="close"]'
    ).first();
    if (await labelled.isVisible().catch(() => false)) {
      this.log('  Closing via labelled close button');
      await labelled.click({ force: true }).catch(() => {});
      await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      await this.waitDomSettled(200, 500);
      closed = await this.isBackOnDiagram();
    }

    // 2. The main PANEL-HEADER "X" icon button. The panel header holds the
    //    section title (e.g. "Stream & UBB", "Tenant Lifecycle Plugin", "...Set
    //    up and manage reseller..."), a "<" collapse chevron, a ">" expand
    //    chevron, and the close "X" at the far right. We find the panel by its
    //    title, then click the RIGHT-MOST icon button in that header (the X).
    if (!closed) {
      const xClicked = await this.page.evaluate(() => {
        const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const btns = Array.from(document.querySelectorAll('button'))
          .filter(b => (b as HTMLElement).offsetWidth > 0) as HTMLElement[];
        const closePathRe = /m19 6\.41|m6 18 ?l?18 6|m18 6 ?l?6 18|6\.41 5 12 10\.59/i;
        const isCloseIcon = (b: HTMLElement) => {
          const path = b.querySelector('svg path');
          const d = path?.getAttribute('d') || '';
          return closePathRe.test(d);
        };

        // Known section-panel titles (generic — matches whichever is open).
        const titleRe = /stream & ubb|tenant lifecycle plugin|subscription plan|register cloud account|setup saasops|blueprint|snapshot|saasbox|observability|reseller setup|set up and manage|set up and configure/i;
        const titleEl = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6,p,span,div'))
          .find(e => titleRe.test((e.textContent || '').slice(0, 80)) && (e as HTMLElement).offsetWidth > 0) as HTMLElement | undefined;

        if (titleEl) {
          // Walk up a few levels to the panel header container, then take the
          // right-most icon button that looks like a close X (or the last one).
          let header: HTMLElement | null = titleEl;
          for (let i = 0; i < 5 && header; i++) {
            const hb = Array.from(header.querySelectorAll('button'))
              .filter(b => (b as HTMLElement).offsetWidth > 0) as HTMLElement[];
            if (hb.length >= 1) {
              const closeInHeader = hb.filter(isCloseIcon);
              const pick = (closeInHeader.length ? closeInHeader : hb)
                .sort((a, b) => a.getBoundingClientRect().right - b.getBoundingClientRect().right).pop();
              if (pick && isCloseIcon(pick)) { pick.click(); return 'header-x'; }
            }
            header = header.parentElement;
          }
        }

        // Fallback: the single close-X icon that is positioned at the far right
        // of the viewport top area (the main panel's X, not a sub-drawer's).
        const closeIcons = btns.filter(isCloseIcon);
        if (closeIcons.length) {
          const rightMost = closeIcons.sort((a, b) =>
            a.getBoundingClientRect().right - b.getBoundingClientRect().right).pop();
          if (rightMost) { rightMost.click(); return 'rightmost-x'; }
        }
        return 'none';
      }).catch(() => 'error');
      this.log(`  panel close via: ${xClicked}`);
      if (xClicked !== 'none' && xClicked !== 'error') {
        await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
        await this.waitDomSettled(200, 500);
        closed = await this.isBackOnDiagram();
      }
    }

    // 3. Escape key fallback.
    if (!closed) {
      this.log('  Close button not found — pressing Escape');
      await this.page.keyboard.press('Escape').catch(() => {});
      await this.waitDomSettled(200, 500);
      closed = await this.isBackOnDiagram();
    }

      if (closed) { this.log(`  ✓ Section closed (attempt ${attempt + 1})`); break; }
      this.log(`  Section still open after attempt ${attempt + 1} — retrying`);
      await this.waitDomSettled(200, 500);
    }

    await this.ensureOnFlowDiagram(30000).catch(() => {});
  }

  /** True if the flow diagram is visible AND no detail panel is open. */
  protected async isBackOnDiagram(): Promise<boolean> {
    return await this.page.evaluate(() => {
      const hasNodes = !!document.querySelector('[data-id^="node-"]');
      if (!hasNodes) return false;
      // The section panel is OPEN if its distinctive controls/headings are
      // present. Use STRONG markers unique to an open panel (NOT generic text
      // like "file name" which also appears in the stream table while open).
      const body = (document.body.innerText || '').toLowerCase();
      const panelOpen =
        /upload lifecycle plugin|lifecycle plugin management/.test(body)
        || /set up streams and quantization/.test(body)   // Stream & UBB panel subtitle
        || /manage rules|metering component|add monitoring|threshold limit/.test(body)
        || !!document.querySelector('input[placeholder*="Stream Name" i]'); // stream table input
      return !panelOpen;
    }).catch(() => false);
  }

  /**
   * Wait until a flow node reaches a target status (e.g. 'completed'), polling
   * every 5s up to maxWaitMs. Returns true if the status was reached. Reads via
   * label-based classification. Keeps the browser alive while waiting.
   */
  async waitForNodeStatus(nodeDataId: string, targetStatus: string, maxWaitMs: number): Promise<boolean> {
    this.log(`Waiting for ${nodeDataId} to be "${targetStatus}" (up to ${Math.round(maxWaitMs / 60000)} min)`);
    const start = Date.now();
    while (Date.now() - start < maxWaitMs) {
      await this.ensureOnFlowDiagram(15000).catch(() => {});
      // Force a fresh read each poll — we're waiting for the status to CHANGE,
      // so the cache must not be reused here.
      const statuses = await this.getStatusByLabels(true);
      if (statuses[nodeDataId] === targetStatus) {
        this.log(`✓ ${nodeDataId} is "${targetStatus}"`);
        return true;
      }
      this.log(`  ${nodeDataId} = "${statuses[nodeDataId]}" — waiting`);
      await this.waitDomSettled(500, 5000);
    }
    this.log(`⚠ ${nodeDataId} did not reach "${targetStatus}" within timeout`);
    return false;
  }

  async returnToFlowDiagram(timeoutMs: number = 60000): Promise<boolean> {
    // Returning to the diagram may follow a state change — drop stale statuses.
    this.invalidateStatusCache();
    // Already on the diagram?
    const hasNodes = await this.page.locator('[data-id^="node-"]').first().isVisible().catch(() => false);
    if (hasNodes) {
      this.log('Already on flow diagram');
      return true;
    }

    // Close any open sub-panel/dialog
    const closeBtn = this.page.locator(
      'button[aria-label="close"], button[aria-label="Close"], button:has-text("Close"), button:has-text("Back"), button:has-text("Cancel"), .MuiDialog-root [aria-label="close"]'
    ).first();
    if (await closeBtn.isVisible().catch(() => false)) {
      this.log('Closing open sub-panel to return to flow diagram');
      await closeBtn.click({ force: true }).catch(() => {});
      await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      await this.waitDomSettled(200, 500);
    } else {
      await this.page.keyboard.press('Escape').catch(() => {});
      await this.waitDomSettled(200, 500);
    }

    return await this.ensureOnFlowDiagram(timeoutMs);
  }

  /**
   * Wait for an async node operation to complete: either the given node shows
   * "Completed" on the flow diagram, or the flow diagram reappears with the node
   * no longer in progress. Polls every 5s. Keeps the browser alive.
   */
  protected async waitForNodeCompletedOrDiagram(nodeDataId: string, maxWaitMs: number): Promise<void> {
    this.log(`Waiting for "${nodeDataId}" to complete (up to ${Math.round(maxWaitMs / 60000)} min)`);
    const start = Date.now();
    while (Date.now() - start < maxWaitMs) {
      await this.waitDomSettled(500, 5000);

      const state = await this.page.evaluate((id) => {
        const body = document.body.innerText.toLowerCase();
        const node = document.querySelector(`[data-id="${id}"]`)?.textContent?.toLowerCase() || '';
        const completed = node.includes('completed');
        const inProgress = body.includes('in progress') || body.includes('processing')
          || body.includes('creating') || body.includes('deploying');
        const hasNodes = !!document.querySelector('[data-id^="node-"]');
        return { completed, inProgress, hasNodes };
      }, nodeDataId);

      if (state.completed) {
        this.log(`✓ "${nodeDataId}" completed`);
        return;
      }
      if (state.hasNodes && !state.inProgress) {
        this.log(`✓ Flow diagram visible, "${nodeDataId}" not in progress — moving on`);
        return;
      }
      this.log(`  ...waiting for "${nodeDataId}"`);
    }
    this.log(`⚠ Wait for "${nodeDataId}" timed out`);
  }
}
