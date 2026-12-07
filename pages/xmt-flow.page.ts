import { Page, Locator, Frame } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { BasePage } from './base.page';
import { HealCandidate } from '../utils/self-healing-locator';

/**
 * XmtFlowPage — Page Object for the XMT (Multi-Tenant) SaaS Operations flow.
 *
 * Flow steps:
 * 1. Choose flow: "Onboard Existing Multi-Tenant SaaS Application & Operations"
 * 2. Choose sub-flow: "Onboard Existing SaaS Application with Cloud Operations Management"
 * 3. Click Get Started
 * 4. Enter Group Name + Application Name
 * 5. Click Create Application Profile
 * 6. (inside profile) Register Cloud Account → Sync → VM → Proceed
 * 7. Setup SaaSOps Service → Activate → Proceed
 * 8. Blueprint → Proceed
 * 9. Add Scripts → Create Snapshot → SaaSBox → Deploy
 * 10. Subscription Plan → Create Tenant
 */
export class XmtFlowPage extends BasePage {
  // ─── Self-healing candidate strategies for critical locators ─────────────────
  // Ordered lists (primary first). If the primary breaks the engine auto-falls
  // back AND persists the working strategy to reports/healed-locators.json.

  private readonly saasOpsMenuCandidates: HealCandidate[] = [
    { by: 'css', value: '#menuCLinkForm\\:appsaascCmdLink' },
    { by: 'text', value: 'SaaS Operation' },
    { by: 'css', value: 'a:has-text("SaaS Operation")' },
    { by: 'css', value: 'li:has-text("SaaS Operation")' },
  ];

  private readonly createProfileCandidates: HealCandidate[] = [
    { by: 'role', value: 'button', name: 'Create Profile' },
    { by: 'css', value: 'button:has-text("Create Profile")' },
    { by: 'text', value: 'Create Profile' },
  ];

  private readonly groupNameCandidates: HealCandidate[] = [
    { by: 'css', value: '#profilecreationForm\\:existingClustername_input' },
    { by: 'placeholder', value: 'Type or select a group name' },
    { by: 'placeholder', value: 'Enter/Select Group' },
  ];

  private readonly applicationNameCandidates: HealCandidate[] = [
    { by: 'css', value: '#profilecreationForm\\:existingAppusername_input' },
    { by: 'placeholder', value: 'Type or select an application name' },
    { by: 'placeholder', value: 'Enter/Select Application' },
  ];

  private readonly createAppProfileCandidates: HealCandidate[] = [
    { by: 'css', value: '#profilecreationForm\\:create_application_profile_sidebar' },
    { by: 'role', value: 'button', name: 'Create Application Profile' },
    { by: 'css', value: 'button:has-text("Create Application Profile")' },
  ];

  // Lazily-resolved self-healing locators (resolved at action time).
  private saasOperationsMenu(): Promise<Locator> {
    return this.healLocator('saasOps.menu', this.saasOpsMenuCandidates);
  }
  private createProfileButton(): Promise<Locator> {
    return this.healLocator('saasOps.createProfile', this.createProfileCandidates);
  }
  private groupNameInput(): Promise<Locator> {
    return this.healLocator('profile.groupName', this.groupNameCandidates);
  }
  private applicationNameInput(): Promise<Locator> {
    return this.healLocator('profile.applicationName', this.applicationNameCandidates);
  }
  private createApplicationProfileButton(): Promise<Locator> {
    return this.healLocator('profile.createAppProfile', this.createAppProfileCandidates);
  }

  // Backend cloud-account list — captured from the app's own network call so we
  // can read existing accounts WITHOUT opening the UI dropdown.
  //   Endpoint: GET /opsapi/cloud/provideraccount/?account=<id>&provider=azurearm...
  // We store the last seen request URL + XML body as the page makes them.
  private _providerAccountUrl: string = '';
  private _providerAccountXml: string = '';

  constructor(page: Page) {
    super(page);

    // Sniff the cloud-provider-account API responses (fired automatically when
    // the Register Cloud Account section opens — no dropdown needed).
    this.page.on('response', async (resp) => {
      try {
        const url = resp.url();
        if (!/\/opsapi\/cloud\/provideraccount\//i.test(url)) return;
        const body = await resp.text().catch(() => '');
        if (body && /<provideraccount\b/i.test(body)) {
          this._providerAccountUrl = url;
          this._providerAccountXml = body;
        }
      } catch { /* ignore */ }
    });
  }

  // ─── Navigation ────────────────────────────────────────────────────────────

  async navigateToSaasOperations(): Promise<void> {
    // FAST PATH: if we're already on the SaaS Operations page (the "Create
    // Profile" button or a profile table is visible), do nothing — no clicks,
    // no waits. This avoids the ~15s navigation cost on every run.
    const createProfileBtn = this.page.locator('button:has-text("Create Profile")').first();
    if (await createProfileBtn.isVisible().catch(() => false)) {
      this.log('Already on SaaS Operations — skipping navigation');
      return;
    }

    this.log('Navigating to SaaS Operations');
    await this.page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});

    // Support both old (PrimeFaces menu id) and new (React sidebar) UIs via the
    // self-healing locator (auto-falls-back + persists if the primary breaks).
    const saasOpsMenu = await this.saasOperationsMenu();

    await saasOpsMenu.scrollIntoViewIfNeeded().catch(() => {});
    await saasOpsMenu.click({ force: true });

    // Wait for the SaaS Operations content to appear (poll the real signal,
    // "Create Profile") instead of fixed sleeps. Returns as soon as it's ready.
    const appeared = await createProfileBtn.waitFor({ state: 'visible', timeout: 15000 })
      .then(() => true).catch(() => false);

    if (!appeared) {
      this.log('SaaS Operations content not loaded — clicking again');
      await saasOpsMenu.click({ force: true });
      await createProfileBtn.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    }
  }

  // ─── Profile existence check ────────────────────────────────────────────────

  /**
   * Check if a profile with the given profile name exists in the table.
   * The app auto-generates profile names like "Default_Profile", "Default_Profile-001".
   * @param profileName - The profile name to look for (e.g., saved from a previous run)
   */
  async isProfileExisting(profileName: string): Promise<boolean> {
    if (!profileName) return false;
    this.log(`Checking if profile "${profileName}" exists`);
    const entry = this.page.locator(`text="${profileName}"`).first();
    // Brief signal-based wait (up to 3s) instead of a blind 2s sleep.
    await entry.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
    const exists = await entry.isVisible().catch(() => false);
    this.log(`Profile "${profileName}" exists: ${exists}`);
    return exists;
  }

  /**
   * Get the name of the first existing profile in the table (e.g., "Default_Profile").
   * Returns empty string if no profile exists.
   */
  async getFirstProfileName(): Promise<string> {
    // Wait for a profile row to appear (signal-based, up to 5s) rather than a
    // blind 2s sleep. Returns as soon as one is present.
    await this.page.locator('text=/^Default_Profile(-\\d+)?$/').first()
      .waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    const name = await this.page.evaluate(() => {
      // Profile names follow the pattern "Default_Profile" / "Default_Profile-00X"
      const all = Array.from(document.querySelectorAll('*'));
      for (const el of all) {
        const t = (el.textContent || '').trim();
        if (/^Default_Profile(-\d+)?$/.test(t) && (el as HTMLElement).offsetWidth > 0 && el.children.length === 0) {
          return t;
        }
      }
      return '';
    });
    this.log(`First existing profile name: "${name}"`);
    return name;
  }

  /**
   * Open an existing profile from the table to continue its flow.
   */
  async openExistingProfile(profileName: string): Promise<void> {
    this.log(`Opening existing profile "${profileName}"`);
    const entry = this.page.locator(`text="${profileName}"`).first();
    await entry.scrollIntoViewIfNeeded();
    await entry.click();
    // Wait for the flow diagram (a node) to appear — the real "opened" signal —
    // instead of fixed 5s+3s sleeps. Returns as soon as the diagram renders.
    await this.page.locator('[data-id^="node-"]').first()
      .waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});
    await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    this.log('✓ Existing profile opened — inside flow diagram');
  }

  /**
   * Reuse an existing profile if any exists; otherwise create a new one.
   * Returns the profile name that was opened/created (to save in test data).
   *
   * @param groupName - group name (for creation)
   * @param applicationName - application name (for creation)
   * @param savedProfileName - previously saved profile name (reuse if it exists)
   */
  async openOrCreateProfile(groupName: string, applicationName: string, savedProfileName?: string): Promise<string> {
    // 1. If a saved profile name is provided and exists, reuse it
    if (savedProfileName && await this.isProfileExisting(savedProfileName)) {
      await this.openExistingProfile(savedProfileName);
      return savedProfileName;
    }

    // 2. If any profile exists, reuse the first one (avoids duplicates)
    const firstProfile = await this.getFirstProfileName();
    if (firstProfile) {
      this.log(`Reusing first existing profile: "${firstProfile}"`);
      await this.openExistingProfile(firstProfile);
      return firstProfile;
    }

    // 3. No profile exists — create a new one
    this.log('No existing profile — creating new');
    await this.selectXmtFlow();
    await this.createProfile(groupName, applicationName);
    // The created profile gets an auto-generated name; capture it
    const createdName = await this.getFirstProfileName().catch(() => '');
    return createdName || 'Default_Profile';
  }

  // ─── Step 1-3: Flow selection + Get Started ─────────────────────────────────

  /**
   * Flow selection:
   * STEP 1: Click "Create Profile" → click "Get Started" on the Multi-Tenant card
   * STEP 2: Click "Setup" under "Onboard Existing SaaS Application WITH Cloud Operations Management"
   */
  async selectXmtFlow(): Promise<void> {
    this.log('Selecting XMT (Multi-Tenant) flow');

    // Open Create Profile / flow selection (self-healing locator)
    await (await this.createProfileButton()).click();
    // Wait for the flow-selection cards ("Get Started" buttons) to appear
    // instead of a blind delay.
    const getStartedButtons = this.page.locator('button:has-text("Get Started")');
    await getStartedButtons.first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});

    // STEP 1: Click "Get Started" on the Multi-Tenant card (first one). This
    // opens the "Choose a Managed Application Model" screen (the sub-flow cards).
    this.log(`Found ${await getStartedButtons.count()} Get Started buttons`);
    await getStartedButtons.first().scrollIntoViewIfNeeded();
    await getStartedButtons.first().click();

    // Wait for the model screen to render — detect by a TOLERANT signal (the
    // "Cloud Operations Management" card text OR the "Choose a ... Model"
    // heading), polling quickly so we proceed the instant it appears instead of
    // sitting on a 15s exact-text wait + networkidle.
    await this.waitUntil(async () => this.page.evaluate(() => {
      const b = (document.body.innerText || '').toLowerCase();
      return b.includes('cloud operations management')
        || /choose a (managed application )?model|managed application model/.test(b);
    }).catch(() => false), 15000, 250);

    // STEP 2: Select "WITH Cloud Operations Management" card.
    // The radio is a custom-styled circle (no <input type=radio>). Clicking the card
    // row (the description text) selects it. Avoid clicking Setup / More info links.
    this.log('Selecting sub-flow: WITH Cloud Operations Management');

    // Click the description text of the "With Cloud" card — this selects the card
    // without hitting the "Setup"/"More info" links.
    const withCloudDescription = this.page.locator(
      'text="Select this if your existing SaaS application is multi-tenant and you want our platform to actively manage your cloud infrastructure."'
    ).first();

    const descVisible = await withCloudDescription.isVisible().catch(() => false);
    if (descVisible) {
      await withCloudDescription.scrollIntoViewIfNeeded();
      await withCloudDescription.click({ force: true });
      this.log('Clicked With Cloud card description to select');
    } else {
      // Fallback: click the card title
      await this.page.locator('text="Onboard Existing SaaS Application with Cloud Operations Management"').first().click({ force: true }).catch(() => {});
    }
    // Wait for the "Selected" badge (tolerant, short poll).
    await this.waitUntil(async () =>
      this.page.locator('text="Selected"').first().isVisible().catch(() => false), 5000, 200);
    const selected = await this.page.locator('text="Selected"').first().isVisible().catch(() => false);
    this.log(`Selected badge visible: ${selected}`);

    // STEP 3: Click the bottom "Choose a Model to Get Started" button
    this.log('Clicking "Choose a Model to Get Started"');
    const proceedButton = this.page.locator('button:has-text("Get Started"), button:has-text("Choose a Model")').last();
    await proceedButton.scrollIntoViewIfNeeded();
    await proceedButton.click({ force: true });

    // Wait for the profile form (group name input) to appear — condition-based,
    // no networkidle (which would add ~10s of idle-wait on this SPA).
    await (await this.groupNameInput()).waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    this.log('✓ Sub-flow selected & Get Started clicked');
  }

  // ─── Step 4-5: Create Profile ───────────────────────────────────────────────

  /**
   * Enter group + application name and create the profile.
   * The form lives in a right-side drawer that is taller than the viewport,
   * so we scroll the drawer to each element before interacting.
   */
  async createProfile(groupName: string, applicationName: string): Promise<void> {
    this.log(`Creating profile — Group: "${groupName}", App: "${applicationName}"`);

    const groupInput = await this.groupNameInput();
    await groupInput.waitFor({ state: 'visible', timeout: 15000 });

    // Group name — scroll drawer, clear auto-filled value, type new name
    await this.scrollDrawerToElement(groupInput);
    await this.clearAndFill(groupInput, groupName);
    await this.waitDomSettled(200, 500);
    await this.selectAutocompleteOption(groupName);

    // Application name
    const appInput = await this.applicationNameInput();
    await this.scrollDrawerToElement(appInput);
    await this.clearAndFill(appInput, applicationName);
    await this.waitDomSettled(200, 500);
    await this.selectAutocompleteOption(applicationName);

    // Create application profile:
    // There are TWO "Create application profile" buttons — a hidden PrimeFaces one
    // (id=profilecreationForm:create_application_profile_sidebar, off-screen) and the
    // REAL visible MUI React button (no id) at the bottom of the drawer.
    // Click the in-viewport one via JS to reliably submit.
    this.log('Clicking the visible Create Application Profile button');

    const clicked = await this.page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button')).filter(b =>
        (b.textContent || '').toLowerCase().includes('create application profile')
      );
      const visible = buttons.find(b => {
        const rect = b.getBoundingClientRect();
        return rect.x >= 0 && rect.x < window.innerWidth && rect.width > 0 && rect.height > 0;
      });
      if (visible) {
        (visible as HTMLButtonElement).click();
        return true;
      }
      return false;
    });

    this.log(`Create Application Profile clicked: ${clicked}`);

    // After creating the profile the app shows a "Choose a Managed Application
    // Model" screen BEFORE the flow diagram. Handle it (select a model + Get
    // Started) so we navigate into the flow (Register Cloud Account). If the
    // app skips straight to the flow diagram, this is a no-op.
    await this.selectManagedApplicationModel();

    // Wait for the flow diagram (Register Cloud Account node) to appear.
    await this.page.locator('[data-id^="node-"]').first()
      .waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  }

  /**
   * Handle the "Choose a Managed Application Model" screen that appears AFTER
   * creating a profile and BEFORE the flow diagram. Selects the (single/first)
   * model card and clicks the proceed button ("Get Started" / "Choose a Model"
   * / "Proceed" / "Continue"). Condition-based; a no-op if the screen never
   * appears (app went straight to the flow diagram).
   */
  private async selectManagedApplicationModel(): Promise<void> {
    // Detect the model screen vs the flow diagram. Poll briefly: whichever
    // appears first wins. If nodes already exist, there's nothing to do.
    const appeared = await this.waitUntil(async () => {
      return await this.page.evaluate(() => {
        if (document.querySelector('[data-id^="node-"]')) return 'nodes';
        const b = (document.body.innerText || '').toLowerCase();
        if (/choose a (managed application )?model|managed application model|select a model/i.test(b)) return 'model';
        return '';
      }).then(v => v === 'model' || v === 'nodes').catch(() => false);
    }, 20000, 400);

    if (!appeared) {
      this.log('  Model-selection screen not detected (and no nodes) — continuing');
      return;
    }

    // If the flow diagram already rendered, skip model handling.
    const hasNodes = await this.page.locator('[data-id^="node-"]').first().isVisible().catch(() => false);
    if (hasNodes) {
      this.log('  Flow diagram already present — no model screen to handle');
      return;
    }

    this.log('── "Choose a Managed Application Model" screen detected — selecting model');

    // DIAGNOSTIC (once): dump the visible buttons + card-like elements so we can
    // target the model card/proceed button precisely if the generic match misses.
    const modelDump = await this.page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button'))
        .filter(b => (b as HTMLElement).offsetWidth > 0)
        .map(b => (b.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 50))
        .filter(Boolean);
      const headings = Array.from(document.querySelectorAll('h1,h2,h3,h4,[class*="title" i]'))
        .filter(h => (h as HTMLElement).offsetWidth > 0)
        .map(h => (h.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60))
        .filter(Boolean)
        .slice(0, 10);
      return { btns, headings };
    }).catch(() => ({ btns: [] as string[], headings: [] as string[] }));
    this.log(`  [model screen] headings: ${JSON.stringify(modelDump.headings)}`);
    this.log(`  [model screen] buttons: ${JSON.stringify(modelDump.btns)}`);

    // Select the model card. There is typically ONE model for the XMT flow;
    // click it (or the first card) to select, then proceed. Try a few robust
    // ways to pick the card without hitting "More info"/"Setup" links.
    await this.page.evaluate(() => {
      // Prefer an explicit "Select"/model radio/card. Click the first selectable
      // model card (a clickable card that is NOT a "more info"/"setup" link).
      const cards = Array.from(document.querySelectorAll(
        '[class*="card" i], [role="button"], .MuiCard-root, .MuiPaper-root'
      )) as HTMLElement[];
      const card = cards.find(c => {
        if (c.offsetWidth === 0) return false;
        const t = (c.textContent || '').toLowerCase();
        return /model|blueprint|standard|managed/.test(t) && !/more info|^setup$/.test(t.trim());
      });
      if (card) card.click();
    }).catch(() => {});
    await this.waitDomSettled(200, 500);

    // Click the proceed button to advance from the model screen into the flow.
    const proceed = this.page.locator(
      'button:has-text("Get Started"), button:has-text("Choose a Model"), ' +
      'button:has-text("Proceed"), button:has-text("Continue"), button:has-text("Next")'
    ).last();
    if (await this.waitClickable(proceed, 10000)) {
      await proceed.scrollIntoViewIfNeeded().catch(() => {});
      await proceed.click({ force: true }).catch(() => {});
      this.log('  ✓ Clicked proceed on model screen');
    } else {
      this.log('  ⚠ Proceed button not found on model screen — continuing to wait for flow diagram');
    }
  }

  /**
   * Scroll a right-side drawer so the target element is centered in view.
   * The drawer content is scrollable independently of the page body.
   */
  private async scrollDrawerToElement(target: Locator): Promise<void> {
    await target.evaluate((el) => {
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' as ScrollBehavior });
    }).catch(() => {});
    await this.waitDomSettled(200, 500);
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
  private _lastFitTs = 0;
  private async fitFlowView(): Promise<void> {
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
  private classifyNodeStatus(rawText: string): string {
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
   * Canonical ordered list of flow steps (label + data-id). The UI's data-id
   * numbers are assumed to follow this order, but we also match by LABEL so the
   * analysis is correct even if data-id numbering differs from visual order.
   */
  private readonly FLOW_STEPS: { dataId: string; label: string; keywords: string[] }[] = [
    { dataId: 'node-1', label: 'Register Cloud Account', keywords: ['register cloud'] },
    { dataId: 'node-2', label: 'Setup SaaSOps Service', keywords: ['setup saasops', 'saasops service'] },
    { dataId: 'node-3', label: 'Generate Blueprint & Config Variant', keywords: ['blueprint', 'config variant'] },
    { dataId: 'node-4', label: 'Add Scripts/Config Files', keywords: ['add scripts', 'config files', 'scripts/config'] },
    { dataId: 'node-5', label: 'Create Snapshot', keywords: ['create snapshot', 'snapshot'] },
    { dataId: 'node-6', label: 'Tenant Lifecycle Plugin', keywords: ['lifecycle plugin', 'tenant lifecycle'] },
    { dataId: 'node-7', label: 'SaaSBox', keywords: ['saasbox'] },
    // Stream & UBB runs BEFORE Subscription Plan in the actual flow, so it is
    // listed here (ahead of Subscription Plan) even though its data-id is node-12.
    { dataId: 'node-12', label: 'Stream & UBB', keywords: ['stream & ubb', 'stream and ubb', 'stream ubb'] },
    { dataId: 'node-8', label: 'Subscription Plan', keywords: ['subscription plan'] },
    { dataId: 'node-9', label: 'Tenants', keywords: ['tenants'] },
    { dataId: 'node-10', label: 'Reports', keywords: ['reports'] },
    { dataId: 'node-11', label: 'Invoice', keywords: ['invoice'] },
    { dataId: 'node-13', label: 'Observability', keywords: ['observability'] },
    { dataId: 'node-14', label: 'Reseller Setup', keywords: ['reseller setup', 'reseller'] },
    { dataId: 'node-15', label: 'AIFY', keywords: ['aify'] },
  ];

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
    for (const step of this.FLOW_STEPS) {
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
  private statusCache: Record<string, string> | null = null;
  private statusCacheAt = 0;
  private static readonly STATUS_CACHE_TTL_MS = 4000;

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
    if (!force && this.statusCache && (Date.now() - this.statusCacheAt) < XmtFlowPage.STATUS_CACHE_TTL_MS) {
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
      for (const step of this.FLOW_STEPS) {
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
    const ids = this.FLOW_STEPS.map(s => s.dataId);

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
    const order = this.FLOW_STEPS.map(s => s.dataId);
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
  private async readStatusesWhenReady(maxWaitMs: number = 20000): Promise<Record<string, string>> {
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

  // ─── Register Cloud Account (Azure) ─────────────────────────────────────────

  /**
   * Fill and submit the "Add Cloud Account" Azure form.
   *
   * Form fields (Azure tab):
   * - Cloud Provider Account Name
   * - Tenant ID, Client ID, Secret Key, Subscription ID, Object ID, Endpoint
   * - Submit
   *
   * @param accountName - Cloud provider account name (from FlowData: Cloud Account Name)
   * @param azure - Azure credentials from CloudAccount sheet
   */
  /**
   * Ensure a cloud account is selected. If the account already exists (in the
   * dropdown/list), select it. Otherwise add a new Azure cloud account.
   *
   * @param accountName - Cloud account name (e.g. "XMTcp")
   * @param azure - Azure credentials (only used if adding new)
   */
  async ensureCloudAccountSelected(accountName: string, azure: {
    tenantId: string;
    clientId: string;
    secretKey: string;
    subscriptionId: string;
    objectId: string;
    endpoint: string;
  }): Promise<void> {
    this.log(`Ensuring cloud account "${accountName}" is selected`);

    // Open the "Select account..." MUI dropdown
    const accountDropdown = this.page.locator('div.MuiSelect-select:has-text("Select account"), [class*="MuiSelect-select"]').first();
    // Wait for the dropdown to appear instead of a blind 2s sleep.
    await accountDropdown.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    const dropdownVisible = await accountDropdown.isVisible().catch(() => false);

    if (dropdownVisible) {
      await accountDropdown.click({ force: true });
      // Wait for the dropdown options to render before reading them.
      await this.page.locator('li[role="option"], [role="option"]').first()
        .waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});

      // Check if the account exists as an option in the opened dropdown
      const option = this.page.locator(`li:has-text("${accountName}"), [role="option"]:has-text("${accountName}")`).first();
      const optionExists = await option.isVisible().catch(() => false);

      if (optionExists) {
        this.log(`Cloud account "${accountName}" found in dropdown — selecting it`);
        await option.click();
        await this.waitDomSettled(200, 500);
        return;
      }

      // Not in dropdown — close it and add new
      this.log(`Cloud account "${accountName}" not in dropdown — adding new`);
      await this.page.keyboard.press('Escape').catch(() => {});
      await this.waitDomSettled(200, 500);
      await this.addAzureCloudAccount(accountName, azure);
    } else {
      // No dropdown visible — add new account
      this.log('Account dropdown not visible — adding new account');
      await this.addAzureCloudAccount(accountName, azure);
    }
  }

  /**
   * Wait for the "Cloud Provider & Account" section to finish detecting the
   * cloud (it shows "Detecting cloud..." while loading). Ready when the PROVIDER
   * options (Azure/AWS/IBM) + the ACCOUNT dropdown / "Add New Cloud Account"
   * button are present. Condition-based (no fixed sleep).
   */
  private async waitForCloudAccountSectionReady(timeoutMs = 60000): Promise<boolean> {
    this.log('Waiting for Cloud Provider & Account section (cloud detection)…');
    const ready = await this.waitUntil(async () => {
      return await this.page.evaluate(() => {
        const body = document.body.innerText;
        // Still detecting? not ready.
        if (/detecting cloud/i.test(body)) return false;
        const hasProvider = /\bAzure\b/.test(body) && /\bACCOUNT\b/i.test(body);
        const hasAddBtn = Array.from(document.querySelectorAll('button, a, li'))
          .some(el => /add new cloud account/i.test(el.textContent || ''));
        const hasSelect = !!document.querySelector('div.MuiSelect-select, [class*="MuiSelect-select"]');
        return hasProvider && (hasAddBtn || hasSelect);
      }).catch(() => false);
    }, timeoutMs, 500);
    this.log(ready ? '✓ Cloud account section ready' : '⚠ Cloud account section not ready within timeout');
    return ready;
  }

  /**
   * Add a NEW Azure cloud account via the "Add New Cloud Account" form.
   */
  async addAzureCloudAccount(accountName: string, azure: {
    tenantId: string;
    clientId: string;
    secretKey: string;
    subscriptionId: string;
    objectId: string;
    endpoint: string;
  }): Promise<string> {
    this.log(`Adding new Azure cloud account "${accountName}"`);

    // The Cloud Provider & Account section shows "Detecting cloud..." while the
    // provider list loads. The PROVIDER/ACCOUNT dropdowns + the "Add New Cloud
    // Account" button only render AFTER detection completes. Wait for that
    // (condition-based) before trying to open the form — otherwise we'd fill a
    // form that isn't there yet.
    await this.waitForCloudAccountSectionReady(60000);

    // Open the Azure form by clicking "Add New Cloud Account". The button is a
    // real <button> below the ACCOUNT field. Click it robustly (several
    // strategies) and VERIFY the form opened; retry if the first click missed.
    // Do NOT open the account dropdown.
    const formMarker = this.page.locator(
      'input[placeholder*="My Azure Production"], :text("Tenant ID")'
    ).first();

    const tryOpenAddForm = async (): Promise<boolean> => {
      // Prefer the exact-text button; fall back to broader matches.
      const btnExact = this.page.locator('button:text-is("Add New Cloud Account")').first();
      const btnHas = this.page.locator('button:has-text("Add New Cloud Account")').first();

      // Pick whichever is present.
      let target: Locator | null = null;
      if (await btnExact.count().catch(() => 0)) target = btnExact;
      else if (await btnHas.count().catch(() => 0)) target = btnHas;

      if (target) {
        await target.scrollIntoViewIfNeeded().catch(() => {});
        // real click → force click → mouse-coord click
        if (await target.click({ timeout: 4000 }).then(() => true).catch(() => false)) {
          this.log('  Clicked "Add New Cloud Account" (real click)');
        } else if (await target.click({ force: true, timeout: 4000 }).then(() => true).catch(() => false)) {
          this.log('  Clicked "Add New Cloud Account" (force click)');
        } else {
          const box = await target.boundingBox().catch(() => null);
          if (box) {
            await this.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
            this.log('  Clicked "Add New Cloud Account" (mouse-coord)');
          }
        }
      } else {
        // DOM fallback: find the button by text and click it in-page.
        const clicked = await this.page.evaluate(() => {
          const b = Array.from(document.querySelectorAll('button'))
            .find(x => /add new cloud account/i.test(x.textContent || '') && (x as HTMLElement).offsetWidth > 0);
          if (b) { (b as HTMLButtonElement).click(); return true; }
          return false;
        }).catch(() => false);
        this.log(`  "Add New Cloud Account" DOM click: ${clicked}`);
      }

      // Verify the Azure form actually opened.
      return await formMarker.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false);
    };

    let opened = await this.waitUntil(async () => formMarker.isVisible().catch(() => false), 1, 1).catch(() => false);
    if (!opened) {
      for (let attempt = 1; attempt <= 3 && !opened; attempt++) {
        this.log(`Opening Add New Cloud Account form (attempt ${attempt}/3)`);
        opened = await tryOpenAddForm();
        if (!opened) await this.waitDomSettled(300, 1000);
      }
    }
    if (opened) {
      await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    } else {
      this.log('⚠ Could not open the "Add New Cloud Account" form after 3 attempts');
    }

    // Ensure Azure provider is selected (radio/tab). The form defaults to Azure,
    // but click the Azure provider control if present.
    const azureProvider = this.page.locator(
      '[role="tab"]:has-text("Azure"), button:has-text("Azure"), label:has-text("Azure")'
    ).first();
    if (await azureProvider.isVisible().catch(() => false)) {
      await azureProvider.click().catch(() => {});
      await this.waitDomSettled(150, 400);
    }

    // Wait for the account-name input to be present before filling (confirms the
    // form actually opened). If it never appears, stop with a clear error so the
    // log matches the UI (don't silently "fill" a missing form).
    const acctNameInput = this.page.locator('input[placeholder*="My Azure Production"]').first();
    const formOpen = await this.waitVisible(acctNameInput, 15000);
    if (!formOpen) {
      throw new Error('[XMT] Azure cloud-account form did not open (account-name field missing) — stopping so UI and log stay in sync');
    }

    // Fill the credential fields once (they don't change across name retries).
    // Labels are Title Case with a required asterisk, e.g. "Tenant ID *" —
    // fillFieldByLabel strips the * and matches case-insensitively.
    await this.fillFieldByLabel('Tenant ID', azure.tenantId);
    await this.fillFieldByLabel('Client ID', azure.clientId);
    await this.fillFieldByLabel('Secret Key', azure.secretKey);
    await this.fillFieldByLabel('Subscription ID', azure.subscriptionId);
    // OBJECT ID no longer exists on the Azure form — fill only if present.
    if (azure.objectId) await this.fillFieldByLabel('Object ID', azure.objectId).catch(() => {});
    // ENDPOINT skipped — default value, disabled.

    // Fill the NAME + Submit in a loop. If the app rejects the name with
    // "Provider account name already exists", regenerate the name with a NEW
    // RANDOM NUMBER and retry — handles the duplicate error (no dropdown read).
    const prefix = (accountName || 'XMTcp').replace(/\d+$/, '');
    let currentName = accountName;
    const maxNameTries = 10;

    // The form is OPEN while the account-name input is present. We only treat
    // the account as submitted when this form CLOSES (the input disappears).
    const formStillOpen = async (): Promise<boolean> =>
      this.page.locator('input[placeholder*="My Azure Production"]').first()
        .isVisible().catch(() => false);

    for (let tryNo = 1; tryNo <= maxNameTries; tryNo++) {
      await this.fillFieldByPlaceholder('My Azure Production', currentName);

      // Ensure the required ENDPOINT field is filled (it defaults to a value but
      // can be empty on this UI — an empty required field keeps Submit disabled
      // / the form stuck open). Fill the Azure default if empty.
      await this.ensureEndpointFilled(azure.endpoint || 'https://management.azure.com');

      const submitBtn = this.page.locator('button:has-text("Submit")').last();
      await this.waitClickable(submitBtn, 15000);
      await submitBtn.scrollIntoViewIfNeeded().catch(() => {});
      await submitBtn.click({ force: true }).catch(() => {});
      // Submit triggers a save OR an inline error — wait for the network to
      // settle, then check which happened.
      await this.page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
      await this.waitDomSettled(300, 1200);

      // Detect the duplicate-name error banner inside the Add Cloud Account form.
      const duplicate = await this.page.evaluate(() => {
        const b = (document.body.innerText || '').toLowerCase();
        return /provider account name already exists|account name already exists|name already exists/.test(b);
      }).catch(() => false);

      if (duplicate) {
        // Duplicate name — regenerate with a NEW random number and retry.
        const nextName = `${prefix}${this.randomNumberSuffix(5)}`;
        this.log(`⚠ "${currentName}" already exists — retrying with "${nextName}" (try ${tryNo}/${maxNameTries})`);
        currentName = nextName;
        await this.waitDomSettled(150, 400);
        continue;
      }

      // No duplicate error — but confirm the form actually CLOSED. If it's still
      // open, the Submit didn't go through (e.g. a required field / validation),
      // so DO NOT advance to sync. Wait for the form to close; re-click Submit
      // once if it's still open.
      const closed = await this.waitUntil(async () => !(await formStillOpen()), 10000, 400);
      if (closed) {
        this.log(`✓ New Azure cloud account "${currentName}" submitted (form closed)`);
        return currentName;
      }

      this.log(`  ⚠ Add Cloud Account form still open after Submit (try ${tryNo}) — re-checking fields & resubmitting`);
      await this.waitDomSettled(300, 800);
    }

    // The form never closed — the UI is STUCK on the Add Cloud Account form.
    // Throw so the flow stops here (log stays in sync with the stuck UI) instead
    // of advancing to a sync that will never happen.
    throw new Error('[XMT] Add Cloud Account form did not submit (still open after retries) — UI stuck on the form. Stopping so log stays in sync with UI.');
  }

  /**
   * Ensure the required "Endpoint" field on the Add Cloud Account form has a
   * value (fill the Azure default if empty). An empty required field keeps the
   * form from submitting.
   */
  private async ensureEndpointFilled(endpoint: string): Promise<void> {
    await this.page.evaluate((ep) => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      // Find the Endpoint label, then its nearby input.
      const labelEl = Array.from(document.querySelectorAll('label, p, span, div'))
        .find(e => e.children.length <= 2 && n(e.textContent || '').replace(/\*/g, '').trim() === 'endpoint') as HTMLElement | undefined;
      if (!labelEl) return;
      let container: HTMLElement | null = labelEl.parentElement;
      for (let i = 0; i < 3 && container; i++) {
        const inp = container.querySelector('input') as HTMLInputElement | null;
        if (inp && inp.offsetWidth > 0) {
          if (!inp.disabled && !(inp.value || '').trim()) {
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
            setter?.call(inp, ep);
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            inp.dispatchEvent(new Event('change', { bubbles: true }));
          }
          return;
        }
        container = container.parentElement;
      }
    }, endpoint).catch(() => {});
    await this.waitDomSettled(150, 400);
  }

  /**
   * Select an available (non-Confirmed) VM and proceed.
   *
   * Rule: one cloud account can bind only ONE VM. If all VMs are "Confirmed"
   * (already used), we must add a new cloud account (with incremented provider
   * name) and select a VM from it.
   *
   * @param accountName - base cloud account name (e.g. "XMTcp")
   * @param azure - Azure credentials (for adding a new account if needed)
   */
  /**
   * Select the target VM for deployment.
   *
   * Logic:
   * 1. Select the LAST cloud account (newest) in the dropdown by default.
   * 2. Sync and check if the TARGET VM (vmName) shows "Confirmed".
   * 3. If the target VM is Confirmed → add a new cloud account (+1), select it,
   *    sync, and pick the target VM there (now available).
   * 4. If the target VM is NOT Confirmed → select it and proceed.
   *
   * @param accountName - base cloud account name (e.g. "XMTcp")
   * @param vmName - target VM name from the sheet (e.g. "AutomationVM")
   * @param azure - Azure credentials (used only if a new account is needed)
   */
  async selectAvailableVmOrAddAccount(accountName: string, vmName: string, azure: {
    tenantId: string;
    clientId: string;
    secretKey: string;
    subscriptionId: string;
    objectId: string;
    endpoint: string;
  }): Promise<void> {
    this.log(`Register Cloud Account — directly adding a NEW cloud account for VM "${vmName}"`);

    // Per requirement: do NOT open the account dropdown. Directly click "Add
    // New Cloud Account" and add a fresh account, then sync and select the VM.
    //
    // Duplicate-name handling: read the LAST existing account name shown in the
    // ACCOUNT field (without opening the dropdown) and increment its numeric
    // suffix by +1 (e.g. "XMTcp38464" → "XMTcp38465"). Falls back to the base
    // name's +1 if no account is shown yet.
    const requestedName = await this.nextIncrementedAccountName(accountName);
    this.log(`Adding new cloud account "${requestedName}"`);

    // Add the account (clicks "Add New Cloud Account", fills Azure creds, submits).
    // Returns the name ACTUALLY used — the duplicate-name handler may have
    // incremented it further if the first choice already existed.
    const newAccountName = await this.addAzureCloudAccount(requestedName, azure);
    await this.waitDomSettled(300, 800);

    // After Submit, the Register Cloud section must still be showing. If the
    // panel blanked, re-open the section (NOT the browser) before selecting.
    await this.ensureRegisterCloudSectionReady();

    // The newly-added account is auto-selected by the app, so we do NOT open the
    // account dropdown. Just SYNC to load its VMs. (If sync shows no VMs, select
    // the account as a fallback.)
    await this.clickSync();
    await this.waitDomSettled(300, 800);
    if (await this.saasOpsHasNoVms().catch(() => false) || !(await this.hasAnyVmRow().catch(() => false))) {
      // Fallback only when VMs didn't load: select the new account then re-sync.
      this.log('No VMs after sync — selecting the new account as a fallback');
      await this.selectAccountInDropdown(newAccountName);
      await this.clickSync();
      await this.waitDomSettled(300, 800);
    }

    // Select the target VM from the freshly-synced account.
    if (!(await this.isVmConfirmed(vmName))) {
      this.log(`Selecting VM "${vmName}" from new account "${newAccountName}"`);
      await this.selectVmByName(vmName);
    } else {
      this.log(`⚠ VM "${vmName}" shows Confirmed in new account "${newAccountName}" — selecting anyway`);
      await this.selectVmByName(vmName).catch(() => {});
    }

    // Proceed to Setup SaaSOps with confirmation
    await this.proceedToSetupSaasOps();
  }

  /**
   * Compute the next account name as (LAST ADDED account) + 1.
   *
   * "Last added" = the account with the HIGHEST numeric suffix among all
   * existing accounts that share the base prefix. We read the full list from the
   * ACCOUNT dropdown (opened briefly, then closed) so we always increment off
   * the true latest account — e.g. with XMTcp1..XMTcp6 present → "XMTcp7".
   *
   * Examples: base "XMTcp", existing {XMTcp1..XMTcp6} → "XMTcp7".
   *           no existing accounts → base + 1 ("XMTcp1").
   */
  private async nextIncrementedAccountName(baseName: string): Promise<string> {
    await this.waitForCloudAccountSectionReady(60000).catch(() => {});

    // Use a RANDOM NUMBER suffix (no dropdown, no backend read). If the name
    // collides, the Submit loop regenerates a new random number and retries.
    const prefix = (baseName || 'XMTcp').replace(/\d+$/, '');
    const name = `${prefix}${this.randomNumberSuffix(5)}`;
    this.log(`New cloud account name (random number): "${name}"`);
    return name;
  }

  /**
   * Read ALL cloud-account names by opening the ACCOUNT dropdown ONCE, reading
   * the option list, then closing it. Used only to compute the next account
   * number (last added + 1). Returns [] if no dropdown / no accounts.
   */
  private async readAllAccountNames(): Promise<string[]> {
    const dropdown = this.page.locator('div.MuiSelect-select, [class*="MuiSelect-select"]').first();
    if (!(await dropdown.isVisible().catch(() => false))) return [];

    await dropdown.click({ force: true }).catch(() => {});
    await this.waitDomSettled(200, 600);
    // Let options populate.
    for (let i = 0; i < 6; i++) {
      const count = await this.page.locator('li[role="option"], [role="option"]').count().catch(() => 0);
      if (count > 0) break;
      await this.waitDomSettled(250, 800);
    }

    const names: string[] = await this.page.evaluate(() => {
      const els = document.querySelectorAll('li[role="option"], [role="option"]');
      return Array.from(els)
        .filter(el => (el as HTMLElement).offsetWidth > 0)
        .map(el => (el.textContent || '').replace(/\s+/g, ' ').trim())
        .filter(t =>
          t.length > 0 &&
          !/^select account/i.test(t) &&
          !/accounts?\s+available/i.test(t) &&
          !/add new cloud account/i.test(t)
        );
    }).catch(() => [] as string[]);

    // Close the dropdown so the Add-New-Cloud-Account click starts clean.
    await this.page.keyboard.press('Escape').catch(() => {});
    await this.waitDomSettled(150, 400);
    return names;
  }

  /**
   * Read ALL existing cloud-account names from the BACKEND provider-account API
   * — WITHOUT opening the UI dropdown.
   *
   * The app calls GET /opsapi/cloud/provideraccount/?account=<id>&provider=...
   * automatically when Register Cloud opens; we sniff that response in the
   * constructor. Here we parse its XML `<provideraccount name="...">` entries.
   * If the response wasn't captured yet, we REPLAY the same request using the
   * page's own session (page.request → shares cookies/origin). Returns [] if the
   * endpoint/accountid can't be determined.
   */
  private async readAccountNamesFromBackend(): Promise<string[]> {
    // 1. Wait briefly for the app's own provideraccount call to be sniffed when
    //    Register Cloud just opened (gives us the exact URL to replay).
    if (!this._providerAccountUrl) {
      await this.waitUntil(async () => !!this._providerAccountUrl, 10000, 300).catch(() => false);
    }

    // 2. ALWAYS replay the API FRESH (don't trust a possibly-stale sniffed body)
    //    using the page's own session (shares cookies/origin). Prefer the exact
    //    captured URL; else build one from the account id.
    const url = this._providerAccountUrl || await this.buildProviderAccountUrl().catch(() => '');
    let xml = '';
    if (url) {
      xml = await this.page.request.get(url, { timeout: 20000 })
        .then(r => r.ok() ? r.text() : '')
        .catch(() => '');
    }

    // 3. Fall back to the sniffed body only if the replay failed.
    if ((!xml || !/<provideraccount\b/i.test(xml)) && this._providerAccountXml) {
      xml = this._providerAccountXml;
    }

    if (!xml || !/<provideraccount\b/i.test(xml)) return [];

    // 4. Parse every provideraccount name="..." attribute.
    const names: string[] = [];
    const re = /<provideraccount\b[^>]*\bname="([^"]+)"/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(xml)) !== null) {
      const name = (m[1] || '').trim();
      if (name) names.push(name);
    }
    return names;
  }

  /**
   * Build the provider-account API URL from the page's current account id when
   * we haven't captured a request URL yet. Extracts the accountid from the page
   * URL / app state; returns '' if it can't be found.
   */
  private async buildProviderAccountUrl(): Promise<string> {
    // Best source: the accountid from a previously-sniffed provideraccount URL.
    if (this._providerAccountUrl) {
      const mm = /[?&]account(?:id)?=([0-9a-f-]{36})/i.exec(this._providerAccountUrl);
      if (mm) {
        const origin = new URL(this._providerAccountUrl).origin;
        return `${origin}/opsapi/cloud/provideraccount/?account=${mm[1]}&provider=azurearm&limit=0&offset=50`;
      }
    }

    const accountId = await this.page.evaluate(() => {
      const fromUrl = new URLSearchParams(location.search).get('accountid');
      if (fromUrl) return fromUrl;
      // Scan performance entries for an accountid= query param on ANY request.
      const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      for (const e of entries) {
        const mm = /[?&]account(?:id)?=([0-9a-f-]{36})/i.exec(e.name);
        if (mm) return mm[1];
      }
      return '';
    }).catch(() => '');
    if (!accountId) return '';
    // Same host the app uses for opsapi (qaops.smartersaas.com:9000).
    const origin = 'https://qaops.smartersaas.com:9000';
    return `${origin}/opsapi/cloud/provideraccount/?account=${accountId}&provider=azurearm&limit=0&offset=50`;
  }

  /** True if the VM table currently has at least one real VM data row. */
  private async hasAnyVmRow(): Promise<boolean> {
    return await this.page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('tbody tr, [role="row"]'));
      const ipRe = /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/;
      const statusRe = /\b(running|stopped|deallocat|starting|stopping|available)\b/i;
      return rows.some(r => {
        const t = r.textContent || '';
        return ipRe.test(t) || statusRe.test(t);
      });
    }).catch(() => false);
  }

  /**
   * Determine whether at least one cloud account already exists.
   *
   * When NO account exists, the ACCOUNT column renders only the
   * "Add New Cloud Account" button (no account dropdown). When one or more
   * accounts exist, an MUI select ("Select account..." / an account name) is
   * shown. We detect an account by opening the select and checking for real
   * (non-placeholder, non-info) options.
   */
  private async hasExistingCloudAccount(): Promise<boolean> {
    await this.waitForSyncIdle();

    // If the Register Cloud section looks blank (neither the account dropdown NOR
    // the "Add New Cloud Account" button is present), re-open the section
    // (close + reopen node-1) instead of reloading the whole browser.
    await this.ensureRegisterCloudSectionReady();

    // Wait for cloud detection to finish ("Detecting cloud...") so the account
    // dropdown / Add button is actually rendered before we check for accounts.
    await this.waitForCloudAccountSectionReady(60000);

    const dropdown = this.page.locator('div.MuiSelect-select, [class*="MuiSelect-select"]').first();
    const dropdownVisible = await dropdown.isVisible().catch(() => false);
    if (!dropdownVisible) {
      this.log('No account dropdown present — no cloud account exists yet');
      return false;
    }

    // Dropdown exists — open it and check for real account options
    await dropdown.click({ force: true });
    await this.waitDomSettled(200, 500);

    // Give options a moment to populate
    for (let i = 0; i < 6; i++) {
      const count = await this.page.locator('li[role="option"], [role="option"]').count().catch(() => 0);
      if (count > 0) break;
      await this.waitDomSettled(300, 1000);
    }

    const realAccounts: string[] = await this.page.evaluate(() => {
      const els = document.querySelectorAll('li[role="option"], [role="option"]');
      return Array.from(els)
        .filter(el => (el as HTMLElement).offsetWidth > 0)
        .map(el => (el.textContent || '').trim())
        .filter(t =>
          t.length > 0 &&
          !/^select account/i.test(t) &&
          !/accounts?\s+available/i.test(t) &&
          !/add new cloud account/i.test(t)
        );
    });

    // Close the dropdown so the caller can re-open it cleanly
    await this.page.keyboard.press('Escape').catch(() => {});
    await this.waitDomSettled(200, 500);

    const has = realAccounts.length > 0;
    this.log(`Existing cloud accounts: [${realAccounts.join(', ')}] → hasAccount: ${has}`);
    return has;
  }

  /**
   * Return the list of existing cloud-account names from the ACCOUNT dropdown
   * (excludes placeholder / info / "Add New Cloud Account" options). Returns an
   * empty array if no accounts exist yet.
   */
  private async getExistingAccountNames(): Promise<string[]> {
    await this.ensureRegisterCloudSectionReady();
    await this.waitForCloudAccountSectionReady(60000);

    const dropdown = this.page.locator('div.MuiSelect-select, [class*="MuiSelect-select"]').first();
    if (!(await dropdown.isVisible().catch(() => false))) return [];

    await dropdown.click({ force: true });
    await this.waitDomSettled(200, 500);
    for (let i = 0; i < 6; i++) {
      const count = await this.page.locator('li[role="option"], [role="option"]').count().catch(() => 0);
      if (count > 0) break;
      await this.waitDomSettled(300, 1000);
    }

    const names: string[] = await this.page.evaluate(() => {
      const els = document.querySelectorAll('li[role="option"], [role="option"]');
      return Array.from(els)
        .filter(el => (el as HTMLElement).offsetWidth > 0)
        .map(el => (el.textContent || '').trim())
        .filter(t =>
          t.length > 0 &&
          !/^select account/i.test(t) &&
          !/accounts?\s+available/i.test(t) &&
          !/add new cloud account/i.test(t)
        );
    }).catch(() => [] as string[]);

    // Close the dropdown so the subsequent add-account flow starts clean.
    await this.page.keyboard.press('Escape').catch(() => {});
    await this.waitDomSettled(200, 500);

    this.log(`Existing cloud accounts: [${names.join(', ')}]`);
    return names;
  }

  /**
   * Make sure the Register Cloud Account section is rendered (shows either the
   * account dropdown OR the "Add New Cloud Account" button). If the section is
   * blank, re-open it by closing and re-clicking node-1 — NOT a browser reload.
   */
  private async ensureRegisterCloudSectionReady(maxReopens: number = 2): Promise<boolean> {
    for (let attempt = 0; attempt <= maxReopens; attempt++) {
      const ready = await this.page.evaluate(() => {
        const hasDropdown = !!document.querySelector('div.MuiSelect-select, [class*="MuiSelect-select"]');
        const hasAddBtn = Array.from(document.querySelectorAll('button, a'))
          .some(el => (el.textContent || '').toLowerCase().includes('add new cloud account'));
        const hasVmTable = document.body.innerText.includes('Select Application VMs')
          || document.body.innerText.includes('VM NAME');
        return hasDropdown || hasAddBtn || hasVmTable;
      }).catch(() => false);

      if (ready) {
        if (attempt > 0) this.log('✓ Register Cloud section ready after reopen');
        return true;
      }

      if (attempt < maxReopens) {
        this.log(`Register Cloud section blank — reopening section (attempt ${attempt + 1}/${maxReopens})`);
        await this.reopenRegisterCloudSection();
      }
    }
    this.log('⚠ Register Cloud section still blank after reopen attempts');
    return false;
  }

  /**
   * Close the current Register Cloud panel and reopen node-1 from the flow
   * diagram. This refreshes ONLY the section, not the whole browser.
   */
  private async reopenRegisterCloudSection(): Promise<void> {
    // Try to close the panel via a Close/Back/X control if present
    const closeBtn = this.page.locator(
      'button[aria-label="close"], button[aria-label="Close"], button:has-text("Close"), button:has-text("Back"), .MuiDrawer-root button:has-text("×")'
    ).first();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click({ force: true }).catch(() => {});
      // Closing the panel triggers a view change — wait for the network to
      // settle instead of a blind 2s sleep.
      await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      await this.waitDomSettled(200, 500);
    } else {
      // No explicit close — press Escape to dismiss any open panel/dialog
      await this.page.keyboard.press('Escape').catch(() => {});
      await this.waitDomSettled(200, 500);
    }

    // Ensure the flow diagram is visible, then reopen node-1
    await this.ensureOnFlowDiagram(30000);
    await this.waitDomSettled(200, 500);
    await this.clickFlowNodeSetup('node-1', 'Register Cloud Account');
    // Reopening the section triggers navigation — wait for it to settle.
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await this.waitDomSettled(300, 800);
  }

  /**
   * Check if a specific VM (by name) shows "Confirmed" in its row.
   */
  private async isVmConfirmed(vmName: string): Promise<boolean> {
    // Wait for the VM table rows to render instead of a blind 2s sleep.
    await this.page.locator('tr, [role="row"]').first()
      .waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    return await this.page.evaluate((name) => {
      const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
      for (const row of rows) {
        const text = (row.textContent || '');
        if (text.includes(name)) {
          return text.includes('Confirmed');
        }
      }
      return false; // VM row not found → treat as not confirmed
    }, vmName);
  }

  /**
   * Select the LATEST (most recently created) account in the dropdown.
   * The dropdown contains:
   *   - "Select account..." (placeholder)
   *   - account names (e.g. "XMTcp", "XMTcp1", "XMTcp6")
   *   - "N accounts available" (info row, not selectable)
   *
   * We pick the account with the HIGHEST numeric suffix (the latest created).
   * If only one account exists, that one is selected.
   */
  private async selectLastAccountInDropdown(): Promise<void> {
    // Wait for the Register Cloud page to finish any initial sync/loading
    await this.waitForSyncIdle();

    const dropdown = this.page.locator('div.MuiSelect-select, [class*="MuiSelect-select"]').first();
    await dropdown.waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
    if (!(await dropdown.isVisible().catch(() => false))) return;

    await dropdown.click({ force: true });
    await this.waitDomSettled(200, 500);

    // Wait for account options to populate (dropdown may be empty while loading)
    for (let i = 0; i < 12; i++) {
      const optCount = await this.page.locator('li[role="option"], [role="option"]').count().catch(() => 0);
      if (optCount > 0) break;
      await this.waitDomSettled(400, 2000);
    }

    // Collect real account option texts (exclude placeholder + info rows)
    const accountTexts: string[] = await this.page.evaluate(() => {
      const els = document.querySelectorAll('li[role="option"], [role="option"]');
      return Array.from(els)
        .filter(el => (el as HTMLElement).offsetWidth > 0)
        .map(el => (el.textContent || '').trim())
        .filter(t =>
          t.length > 0 &&
          !/^select account/i.test(t) &&
          !/accounts?\s+available/i.test(t)
        );
    });

    if (accountTexts.length === 0) {
      this.log('No real account options found — closing dropdown');
      await this.page.keyboard.press('Escape').catch(() => {});
      return;
    }

    // Determine the LATEST account by highest numeric suffix.
    // "XMTcp" (no number) = 0, "XMTcp1" = 1, "XMTcp6" = 6 → pick the max.
    const latest = this.pickLatestAccount(accountTexts);
    this.log(`Accounts: [${accountTexts.join(', ')}] → selecting latest: "${latest}"`);

    const option = this.page.locator(`li[role="option"]:text-is("${latest}"), [role="option"]:text-is("${latest}")`).first();
    await option.click();
    await this.waitDomSettled(200, 500);

    this.lastSelectedAccountName = latest;
  }

  /**
   * If the content area is empty/blank (e.g. "No VMs to display", no nodes,
   * no profile content), reload the page and wait for it to re-render.
   * Retries up to `maxReloads` times. Returns true if content appeared.
   */
  async reloadIfBlank(contentCheck: () => Promise<boolean>, maxReloads: number = 3): Promise<boolean> {
    for (let attempt = 0; attempt <= maxReloads; attempt++) {
      const hasContent = await contentCheck().catch(() => false);
      if (hasContent) return true;

      if (attempt < maxReloads) {
        this.log(`Page content blank — reloading (attempt ${attempt + 1}/${maxReloads})`);
        await this.page.reload({ waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
        // reload already awaited networkidle; brief settle for re-render.
        await this.waitDomSettled(300, 800);
      }
    }
    this.log('⚠ Page still blank after reloads');
    return false;
  }

  /**
   * Wait until any "sync in progress" / loading state on the Register Cloud
   * page has finished, so the account dropdown is ready to interact with.
   */
  private async waitForSyncIdle(): Promise<void> {
    this.log('Waiting for any in-progress sync to finish');
    const maxWaitMs = 3 * 60 * 1000;
    const start = Date.now();
    while (Date.now() - start < maxWaitMs) {
      const busy = await this.page.evaluate(() => {
        const body = document.body.innerText.toLowerCase();
        return body.includes('syncing') || body.includes('sync in progress')
          || body.includes('fetching') || body.includes('loading resources')
          || body.includes('please wait');
      });
      if (!busy) {
        this.log('Sync idle — ready to proceed');
        return;
      }
      this.log('  ...sync still in progress, waiting');
      await this.waitDomSettled(500, 5000);
    }
    this.log('⚠ Sync idle wait timed out');
  }

  /**
   * Pick the account with the highest numeric suffix from a list.
   * e.g. ["XMTcp", "XMTcp1", "XMTcp6"] → "XMTcp6"
   */
  private pickLatestAccount(accounts: string[]): string {
    let latest = accounts[0];
    let maxNum = this.accountSuffixNumber(latest);
    for (const acc of accounts) {
      const n = this.accountSuffixNumber(acc);
      if (n >= maxNum) {
        maxNum = n;
        latest = acc;
      }
    }
    return latest;
  }

  /** Extract the trailing numeric suffix of an account name (none → 0) */
  private accountSuffixNumber(name: string): number {
    const m = name.match(/(\d+)$/);
    return m ? parseInt(m[1]) : 0;
  }

  /** Name of the account last selected (set by selectLastAccountInDropdown) */
  private lastSelectedAccountName = '';

  /** Stream & UBB field/rule config, set in configureStreamUbb for the creators */
  private streamCfg: {
    displayName: string; frequency: string; streamType: string;
    fieldType?: string; fieldName?: string; fieldDisplayName?: string;
    ruleName?: string; ruleFrequency?: string; ruleAggregation?: string;
    ruleUnitField?: string; ruleUsageReduction?: string; ruleCumulativeQuantize?: string;
    notificationName?: string; notificationThreshold?: string;
    notificationCondition?: string; notificationUnitField?: string;
    meteringName?: string; meteringType?: string; meteringChargeModel?: string;
    meteringStart?: string; meteringEnd?: string; meteringPrice?: string;
    invoiceDisplayName?: string; monitoringScript?: string;
  } = { displayName: '', frequency: '', streamType: '' };

  /** Set by createStreamMetering — true only if NAME + a slab price were filled. */
  private meteringFilled = false;

  /**
   * A per-run unique RANDOM NUMBER suffix. Appended to names that must be
   * globally unique on the server (cloud account, stream, notification, metering)
   * so repeated runs don't collide with previously-created names. Re-generated
   * on demand when an "already exists" error occurs (see randomNumberSuffix).
   */
  private runSuffix: string = this.randomNumberSuffix();

  /** Generate a fresh random NUMBER suffix (used for unique names + retries). */
  private randomNumberSuffix(digits = 4): string {
    const min = Math.pow(10, digits - 1);
    const max = Math.pow(10, digits) - 1;
    return String(Math.floor(min + Math.random() * (max - min + 1)));
  }

  /**
   * Append a RANDOM-NUMBER suffix to a name, respecting an optional maxLen.
   * Pass `freshSuffix=true` to generate a NEW random number (used when the
   * previous name was rejected as "already exists").
   */
  private uniqueName(base: string, maxLen = 30, freshSuffix = false): string {
    if (freshSuffix) this.runSuffix = this.randomNumberSuffix();
    const suffix = this.runSuffix;
    const b = (base || '').trim();
    const room = Math.max(1, maxLen - suffix.length - 1);
    return `${b.slice(0, room)} ${suffix}`.slice(0, maxLen).trim();
  }

  /** Get the name of the last account that was selected */
  private async getLastAccountName(): Promise<string> {
    if (this.lastSelectedAccountName) return this.lastSelectedAccountName;
    const dropdown = this.page.locator('div.MuiSelect-select, [class*="MuiSelect-select"]').first();
    if (await dropdown.isVisible().catch(() => false)) {
      const current = (await dropdown.textContent().catch(() => '')) ?? '';
      return current.trim();
    }
    return '';
  }

  /**
   * Wait for the VM list to populate WITHOUT clicking Sync. Used right after a
   * newly-added cloud account is selected — its VMs load automatically, so a
   * manual Sync is unnecessary. Polls up to 3 minutes for VM rows / sync idle.
   */
  private async waitForVmListReady(): Promise<void> {
    this.log('Waiting for VM list to load (no sync needed for new account)');
    const maxWaitMs = 3 * 60 * 1000;
    const start = Date.now();
    while (Date.now() - start < maxWaitMs) {
      const status = await this.page.evaluate(() => {
        const spinner = document.querySelector(
          '.MuiCircularProgress-root, [role="progressbar"], svg.animate-spin, [class*="spin"]'
        );
        const spinnerVisible = !!spinner && (spinner as HTMLElement).offsetParent !== null;
        const body = document.body.innerText;
        const noVms = /no vms to display/i.test(body);
        const rows = Array.from(document.querySelectorAll('tbody tr, [role="row"]'));
        const ipRe = /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/;
        const statusRe = /\b(running|stopped|deallocat|starting|stopping|available)\b/i;
        const vmRows = rows.filter(r => {
          const t = r.textContent || '';
          return ipRe.test(t) || statusRe.test(t);
        }).length;
        return { spinnerVisible, noVms, vmRows };
      }).catch(() => ({ spinnerVisible: false, noVms: false, vmRows: 0 }));

      if (!status.spinnerVisible && (status.vmRows > 0 || status.noVms)) {
        this.log(`✓ VM list loaded (no sync) — ${status.vmRows} row(s)${status.noVms ? ' (none)' : ''}`);
        await this.waitDomSettled(200, 500);
        return;
      }
      this.log('  ...waiting for VM list');
      await this.waitDomSettled(500, 5000);
    }
    this.log('⚠ VM list did not load within 3 minutes');
  }

  /**
   * Click the Sync button and WAIT for the VM list to finish loading.
   * Sync fetches VMs from Azure which can take 30-90 seconds.
   */
  private async clickSync(): Promise<void> {
    const syncBtn = this.page.locator('button:has-text("Sync"), :text-is("Sync")').first();
    if (!(await syncBtn.isVisible().catch(() => false))) {
      this.log('Sync button not visible');
      return;
    }

    // BUG 1 FIX: Selecting an account (especially a newly-added one) can
    // AUTO-trigger a sync. Don't click Sync again if one is already running —
    // just wait for it. Only click Sync when idle.
    const alreadySyncing = await this.page.evaluate(() => {
      const spinner = document.querySelector(
        '.MuiCircularProgress-root, [role="progressbar"], svg.animate-spin, [class*="spin"]'
      );
      return !!spinner && (spinner as HTMLElement).offsetParent !== null;
    }).catch(() => false);

    if (alreadySyncing) {
      this.log('Sync already in progress (auto-triggered) — not clicking again, waiting');
    } else {
      this.log('Clicking Sync — waiting for VM list to populate');
      await syncBtn.click({ force: true });
      await this.waitDomSettled(500, 5000);
    }

    // Poll until the VM table is populated (sync complete) or "No VMs to
    // display" shows. Up to 3 minutes. Completion is detected by a REAL VM data
    // row appearing in the VM table — not by scanning the whole page for the
    // word "Running" (which can be absent for stopped VMs) nor by a global
    // "syncing" substring (which can linger in unrelated text).
    const maxWaitMs = 3 * 60 * 1000;
    const start = Date.now();
    let reSynced = false;
    while (Date.now() - start < maxWaitMs) {
      const status = await this.page.evaluate(() => {
        // An active spinner is the most reliable "still syncing" signal.
        const spinner = document.querySelector(
          '.MuiCircularProgress-root, [role="progressbar"], svg.animate-spin, [class*="spin"]'
        );
        const spinnerVisible = !!spinner && (spinner as HTMLElement).offsetParent !== null;

        const body = document.body.innerText;
        const noVms = /no vms to display/i.test(body);

        // Count VM DATA rows: table rows that contain an IP-address-looking
        // token OR a known VM status word. This confirms the grid has rows
        // regardless of the specific status value.
        const rows = Array.from(document.querySelectorAll('tbody tr, [role="row"]'));
        const ipRe = /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/;
        const statusRe = /\b(running|stopped|deallocat|starting|stopping|available)\b/i;
        const vmRows = rows.filter(r => {
          const t = r.textContent || '';
          return ipRe.test(t) || statusRe.test(t);
        }).length;

        return { spinnerVisible, noVms, vmRows };
      }).catch(() => ({ spinnerVisible: false, noVms: false, vmRows: 0 }));

      if (!status.spinnerVisible && status.vmRows > 0) {
        this.log(`✓ Sync complete — VM list loaded (${status.vmRows} row(s))`);
        await this.waitDomSettled(200, 500);
        return;
      }

      if (!status.spinnerVisible && status.noVms) {
        // List finished loading but is empty. Re-click Sync ONCE, then accept.
        if (!reSynced && Date.now() - start > 15000) {
          this.log('No VMs to display — re-clicking Sync once (no browser reload)');
          const reSync = this.page.locator('button:has-text("Sync"), :text-is("Sync")').first();
          if (await reSync.isVisible().catch(() => false)) {
            await reSync.click({ force: true });
            await this.waitDomSettled(500, 5000);
          }
          reSynced = true;
        } else if (reSynced) {
          this.log('⚠ Still "No VMs to display" after re-sync — continuing');
          return;
        }
      }

      this.log('  ...sync in progress, waiting');
      await this.waitDomSettled(500, 5000);
    }
    this.log('⚠ Sync wait timed out after 3 minutes');
  }

  /**
   * Find the name of a VM row whose Type is NOT "Confirmed" and Status is Running.
   * Returns the VM name, or '' if none available.
   */
  private async findAvailableVm(): Promise<string> {
    // Wait for the VM table rows to render instead of a blind 2s sleep.
    await this.page.locator('tr, [role="row"]').first()
      .waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    return await this.page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
      for (const row of rows) {
        const text = (row.textContent || '');
        // Must have a VM-like row (has "Running") and NOT be "Confirmed"
        if (text.includes('Running') && !text.includes('Confirmed')) {
          // Extract the VM name — first cell that looks like a VM name
          const cells = Array.from(row.querySelectorAll('td, [role="cell"], [role="gridcell"]'));
          for (const cell of cells) {
            const t = (cell.textContent || '').trim();
            // VM name is typically the first non-empty alphanumeric cell
            if (t && t.length > 2 && t.length < 40 && !/running|confirmed|windows|linux|standard|payg|east us|west/i.test(t) && !/^\d+\.\d+/.test(t)) {
              return t;
            }
          }
        }
      }
      return '';
    });
  }

  /** Select a VM by clicking its row checkbox */
  private async selectVmByName(vmName: string): Promise<void> {
    const vmRow = this.page.locator(`tr:has-text("${vmName}"), [role="row"]:has-text("${vmName}")`).first();
    await vmRow.scrollIntoViewIfNeeded().catch(() => {});
    const checkbox = vmRow.locator('input[type="checkbox"], input[type="radio"], .MuiCheckbox-root').first();
    if (await checkbox.isVisible().catch(() => false)) {
      await checkbox.click({ force: true });
    } else {
      await vmRow.click({ force: true });
    }
    this.log(`✓ VM "${vmName}" selected`);
    await this.waitDomSettled(200, 500);
  }

  /** Select a cloud account from the account dropdown by name */
  private async selectAccountInDropdown(accountName: string): Promise<void> {
    await this.waitForSyncIdle();
    const dropdown = this.page.locator('div.MuiSelect-select, [class*="MuiSelect-select"]').first();

    // After creating the first account the dropdown may take a moment to render.
    await dropdown.waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
    if (!(await dropdown.isVisible().catch(() => false))) {
      this.log(`⚠ Account dropdown not visible — cannot select "${accountName}"`);
      return;
    }

    // A freshly-submitted account can take a few seconds to appear in the
    // dropdown. Retry opening the dropdown + looking for the option until it
    // shows (condition-based, bounded to ~30s) instead of failing on first try.
    const optionSelector =
      `li[role="option"]:text-is("${accountName}"), [role="option"]:text-is("${accountName}"), ` +
      `li:has-text("${accountName}"), [role="option"]:has-text("${accountName}")`;

    const selected = await this.waitUntil(async () => {
      // Open the dropdown (if not already open).
      const anyOption = await this.page.locator('li[role="option"], [role="option"]').count().catch(() => 0);
      if (anyOption === 0) {
        await dropdown.click({ force: true }).catch(() => {});
        await this.waitDomSettled(200, 600);
      }
      const option = this.page.locator(optionSelector).first();
      if (await option.isVisible().catch(() => false)) {
        await option.click().catch(() => {});
        await this.waitDomSettled(200, 500);
        return true;
      }
      // Not present yet — close the dropdown so the next poll reopens it fresh
      // (forces MUI to re-render the options list with the new account).
      await this.page.keyboard.press('Escape').catch(() => {});
      await this.waitDomSettled(200, 500);
      return false;
    }, 30000, 1500);

    if (selected) {
      this.log(`✓ Selected account "${accountName}" in dropdown`);
    } else {
      this.log(`⚠ Account "${accountName}" not found in dropdown options after retries`);
      await this.page.keyboard.press('Escape').catch(() => {});
    }
  }

  /** Increment the account name suffix (XMTcp -> XMTcp1, XMTcp6 -> XMTcp7 ...) */
  private incrementAccountName(name: string): string {
    const match = name.match(/^(.*?)(\d+)$/);
    if (match) {
      return match[1] + (parseInt(match[2]) + 1);
    }
    return name + '1';
  }

  /**
   * On the Blueprint section: WAIT for the "Proceed" button to become ENABLED
   * (blueprint generation finished) — but do NOT click it. Returns true once
   * Proceed is enabled. Used before clicking the Add Scripts node.
   */
  async waitForBlueprintProceedEnabled(timeoutMs: number = 600000): Promise<boolean> {
    this.log('Blueprint — waiting for Proceed button to become ENABLED (will NOT click it)');
    const proceedBtn = this.page.locator('button:has-text("Proceed"), button:has-text("Next")').last();
    const ready = await this.waitUntil(async () => {
      const visible = await proceedBtn.isVisible().catch(() => false);
      if (!visible) return false;
      // Enabled = not disabled attr/class and not low-opacity/pointer-none.
      return await proceedBtn.evaluate((el) => {
        const b = el as HTMLButtonElement;
        if (b.disabled) return false;
        if (b.getAttribute('aria-disabled') === 'true') return false;
        const cls = (b.className || '').toString().toLowerCase();
        if (/disabled|mui-disabled/.test(cls)) return false;
        const st = getComputedStyle(b);
        if (st.pointerEvents === 'none') return false;
        if (parseFloat(st.opacity || '1') < 0.6) return false;
        return true;
      }).catch(() => false);
    }, timeoutMs, 1000);
    this.log(ready ? '✓ Blueprint Proceed is enabled' : '⚠ Blueprint Proceed never enabled within timeout');
    return ready;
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
   * After the agent-install Proceed, the app navigates DIRECTLY to the Blueprint
   * page ("Generate Blueprint & Config Variant"). Wait for the Blueprint page OR
   * the flow diagram — whichever appears first. Returns 'blueprint', 'diagram',
   * or 'unknown'. Condition-based (no fixed sleep); resolves immediately on the
   * first signal so there's no delay waiting for the wrong screen.
   */
  async waitForBlueprintOrDiagram(timeoutMs: number = 120000): Promise<string> {
    let result = 'unknown';
    await this.waitUntil(async () => {
      // IMPORTANT: React Flow keeps the diagram MOUNTED even when the Blueprint
      // DETAIL PANEL is open (the panel is a sibling of the diagram, not a
      // full-page replacement). So "nodes present" does NOT mean we're on the
      // bare diagram. Decide using the PANEL text (which excludes node cards):
      //   - Blueprint panel open  → 'blueprint'
      //   - No detail panel open  → 'diagram' (only if nodes are present)
      const panelBody = (await this.panelBodyText()).toLowerCase();
      const hasBlueprintPanel =
        /available config variant|config variant name|saas\/marketplace blueprint name|generate the blueprint and configuration variant/.test(panelBody) ||
        (/generate blueprint & config variant/.test(panelBody) &&
          await this.page.locator('button:has-text("Proceed"), button:has-text("Next")').last().isVisible().catch(() => false));
      if (hasBlueprintPanel) {
        result = 'blueprint';
        return true;
      }
      const hasNodes = await this.page.locator('[data-id^="node-"]').first().isVisible().catch(() => false);
      const anyPanel = await this.isAnySectionPanelOpen();
      if (hasNodes && !anyPanel) {
        result = 'diagram';
        return true;
      }
      result = '';
      return false;
    }, timeoutMs, 400);
    return result || 'unknown';
  }

  /** Click Proceed to Setup SaaSOps and handle the Confirm Setup popup */
  private async proceedToSetupSaasOps(): Promise<void> {
    this.log('Clicking Proceed to Setup SaaSOps');
    const proceedBtn = this.page.locator('button:has-text("Proceed to Setup SaaSOps"), button:has-text("Proceed")').first();
    await proceedBtn.scrollIntoViewIfNeeded().catch(() => {});
    await proceedBtn.click({ force: true });
    await this.waitDomSettled(300, 800);

    // Confirm Setup popup — click Yes
    const yesBtn = this.page.locator('button:has-text("Yes")').last();
    try {
      await yesBtn.waitFor({ state: 'visible', timeout: 8000 });
      this.log('Confirm Setup popup — clicking Yes');
      await yesBtn.click({ force: true });
      await this.waitDomSettled(300, 800);
    } catch {
      this.log('No Confirm Setup popup appeared');
    }

    // VM acquisition is a long async operation. Wait for it to complete:
    // poll until the Setup SaaSOps Service screen (node-2) or "Register Cloud Account"
    // Completed state appears. Up to 5 minutes.
    this.log('Waiting for VM acquisition to complete...');
    await this.waitForAcquisitionComplete();
    this.log('✓ Proceeded to Setup SaaSOps — acquisition complete');
  }

  /**
   * Wait for the VM acquisition process to finish after clicking Yes.
   * The app shows "Acquiring" / progress, then transitions to the Setup SaaSOps
   * screen or marks Register Cloud Account as Completed.
   */
  private async waitForAcquisitionComplete(): Promise<void> {
    const maxWaitMs = 5 * 60 * 1000; // 5 minutes
    const pollMs = 5000;
    const start = Date.now();

    while (Date.now() - start < maxWaitMs) {
      await this.waitDomSettled(500, pollMs);

      const done = await this.page.evaluate(() => {
        const body = document.body.innerText;
        // Acquisition finished when node-1 shows Completed, or the Activate
        // SaaSOps button / Setup SaaSOps panel is visible, and no "Acquiring" text.
        const node1 = document.querySelector('[data-id="node-1"]')?.textContent || '';
        const node1Completed = node1.toLowerCase().includes('completed');
        const acquiring = body.toLowerCase().includes('acquiring');
        const setupVisible = body.includes('Activate SaaSOps') || body.includes('Setup SaaSOps');
        return (node1Completed || setupVisible) && !acquiring;
      });

      if (done) {
        this.log('  VM acquisition complete');
        return;
      }
      this.log('  ...still acquiring, waiting');
    }
    this.log('⚠ VM acquisition wait timed out after 5 minutes');
  }

  /**
   * Initiate Sync (loads VMs from the selected cloud account), then choose the
   * VM by name, then click Proceed to Setup SaaSOps.
   *
   * @param vmName - VM name to select (from FlowData: VM Name)
   */
  async syncAndSelectVm(vmName: string): Promise<void> {
    this.log('Initiating Sync');

    // Click "Sync" — this fetches VMs from the selected Azure account
    const syncBtn = this.page.locator('button:has-text("Sync"), a:has-text("Sync"), :text-is("Sync")').first();
    if (await syncBtn.isVisible().catch(() => false)) {
      await syncBtn.click({ force: true });
      this.log('Sync clicked — waiting for VMs to load (may take a while)');
      await this.page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
      await this.waitDomSettled(300, 800);

      // Wait for the VM row to actually appear (up to 60s for Azure to return resources)
      const vmLocator = this.page.locator(`text="${vmName}"`).first();
      for (let i = 0; i < 12; i++) {
        if (await vmLocator.isVisible().catch(() => false)) break;
        await this.waitDomSettled(500, 5000);
      }
    } else {
      this.log('⚠ Sync button not found');
    }

    // Select the VM by name
    this.log(`Selecting VM "${vmName}"`);
    await this.waitDomSettled(200, 500);

    const vmRow = this.page.locator(`tr:has-text("${vmName}"), [role="row"]:has-text("${vmName}")`).first();
    const vmVisible = await vmRow.isVisible().catch(() => false);

    if (vmVisible) {
      const vmCheckbox = vmRow.locator('input[type="checkbox"], input[type="radio"], .MuiCheckbox-root, .MuiRadio-root').first();
      if (await vmCheckbox.isVisible().catch(() => false)) {
        await vmCheckbox.click({ force: true });
      } else {
        await vmRow.click({ force: true });
      }
      this.log(`✓ VM "${vmName}" selected`);
    } else {
      // VM not found — throw so we know the VM name doesn't match the synced list
      throw new Error(`[XmtFlowPage] VM "${vmName}" not found in synced VM list. ` +
        `Check the VM Name in the flow data sheet matches the actual Azure VM name.`);
    }
    await this.waitDomSettled(200, 500);

    // Click "Proceed to Setup SaaSOps"
    this.log('Clicking Proceed to Setup SaaSOps');
    const proceedBtn = this.page.locator('button:has-text("Proceed to Setup SaaSOps"), button:has-text("Proceed"), :text-is("Proceed to Setup SaaSOps™")').first();
    await proceedBtn.scrollIntoViewIfNeeded().catch(() => {});
    await proceedBtn.click({ force: true });
    await this.waitDomSettled(300, 800);

    // Handle "Confirm Setup" popup — click Yes
    // The dialog has title "Confirm Setup" with No and Yes buttons
    this.log('Waiting for Confirm Setup popup');

    // Wait up to 8 seconds for the Yes button to appear
    const yesBtn = this.page.locator('button:has-text("Yes")').last();
    try {
      await yesBtn.waitFor({ state: 'visible', timeout: 8000 });
      this.log('Confirm Setup popup visible — clicking Yes');
      await yesBtn.click({ force: true });
      this.log('Yes clicked');
      // Wait for cloud account registration to complete (may take time)
      await this.page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
      await this.waitDomSettled(300, 800);
    } catch {
      this.log('No Confirm Setup popup appeared — continuing');
    }

    await this.page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    await this.waitDomSettled(300, 800);
    this.log('✓ Proceeded to Setup SaaSOps');
  }

  /**
   * Fill an input located by (partial) placeholder text.
   * Used for the Account Name field whose label carries a tooltip icon.
   */
  private async fillFieldByPlaceholder(placeholderPart: string, value: string): Promise<void> {
    if (!value) {
      this.log(`Skipping placeholder "${placeholderPart}" — no value`);
      return;
    }
    this.log(`Filling field with placeholder containing "${placeholderPart}" = "${value}"`);

    const input = this.page.locator(`input[placeholder*="${placeholderPart}"]`).first();
    const visible = await input.isVisible().catch(() => false);

    if (visible) {
      await input.scrollIntoViewIfNeeded().catch(() => {});
      await input.fill('').catch(() => {});
      await input.fill(value).catch(async () => {
        await input.pressSequentially(value, { delay: 30 });
      });
      await this.waitDomSettled(150, 400);
    } else {
      this.log(`⚠ No input found with placeholder containing "${placeholderPart}"`);
    }
  }

  /**
   * Fill an input located by its EXACT label text (case-insensitive).
   *
   * The Azure form structure is: a label element (e.g. "CLIENT ID") sits directly
   * above/beside its input inside the SAME form-group container. To avoid matching
   * the wrong field, we:
   *  1. Find the label element whose trimmed text EXACTLY equals the label
   *     (ignoring the required-asterisk and surrounding whitespace).
   *  2. Take the CLOSEST input within that label's immediate container only.
   */
  private async fillFieldByLabel(labelText: string, value: string): Promise<void> {
    if (!value) {
      this.log(`Skipping "${labelText}" — no value`);
      return;
    }
    this.log(`Filling "${labelText}"`);

    const found = await this.page.evaluate(({ label }) => {
      const wanted = label.trim().toLowerCase();

      // Find label elements whose text EXACTLY matches (strip trailing * and whitespace)
      const candidates = Array.from(document.querySelectorAll('label, p, span, div'));
      const labelEl = candidates.find(el => {
        // only consider elements with few children (leaf-ish label nodes)
        if (el.children.length > 2) return false;
        const raw = (el.textContent || '').replace(/\*/g, '').trim().toLowerCase();
        return raw === wanted;
      }) as HTMLElement | undefined;

      if (!labelEl) return { ok: false, reason: 'label-not-found' };

      // Look for the input in the label's immediate form-group container.
      // Go up at most 2 levels and take the FIRST text/password input.
      let container: HTMLElement | null = labelEl.parentElement;
      for (let i = 0; i < 3 && container; i++) {
        const inp = container.querySelector(
          'input[type="text"], input[type="password"], input:not([type]), textarea'
        ) as HTMLInputElement | null;
        if (inp && inp.offsetWidth > 0 && !inp.disabled) {
          // Clear existing marker on any element first
          document.querySelectorAll('[data-fill-target]').forEach(e => e.removeAttribute('data-fill-target'));
          inp.setAttribute('data-fill-target', 'true');
          return { ok: true };
        }
        container = container.parentElement;
      }
      return { ok: false, reason: 'input-not-found-or-disabled' };
    }, { label: labelText });

    if (found.ok) {
      const target = this.page.locator('[data-fill-target="true"]').first();
      await target.scrollIntoViewIfNeeded().catch(() => {});
      await target.fill('').catch(() => {});
      await target.fill(value).catch(async () => {
        await target.pressSequentially(value, { delay: 30 });
      });
      await target.evaluate((el) => el.removeAttribute('data-fill-target')).catch(() => {});
      await this.waitDomSettled(150, 400);
    } else {
      this.log(`⚠ Could not fill "${labelText}" (${found.reason})`);
    }
  }

  // ─── Flow Diagram Node Actions ──────────────────────────────────────────────

  /**
   * Monitor SaaSOps agent installation after clicking "Activate SaaSOps Service".
   * - Polls every 5 seconds for up to 10 minutes
   * - If progress reaches 100% → proceeds
   * - If status shows "failed" → clicks Retry, then re-monitors
   * - Max 3 retry attempts before giving up
   */
  /**
   * Monitor agent installation. Returns TRUE only when it actually completed,
   * FALSE if it failed (after Retry attempts) or timed out. The caller MUST NOT
   * advance the flow when this returns false — the UI is still on Setup SaaSOps.
   */
  async waitForAgentInstallation(maxRetries: number = 3): Promise<boolean> {
    this.log('Monitoring agent installation...');

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      this.log(`Agent installation monitor — attempt ${attempt}/${maxRetries}`);
      const result = await this.pollInstallationStatus();

      if (result === 'completed') {
        this.log('✓ Agent installation completed (100%)');
        return true;
      }

      if (result === 'failed' && attempt < maxRetries) {
        this.log(`⚠ Setup SaaSOps failed (e.g. stuck/failed at 36% / PreflightNotMet) — clicking Retry (attempt ${attempt}/${maxRetries - 1})`);
        const clickedRetry = await this.clickSaasOpsRetry();
        if (clickedRetry) {
          // Re-run prerequisites may be needed; wait for the install to restart,
          // then loop back into pollInstallationStatus to monitor the new run.
          await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
          await this.waitDomSettled(300, 1000);
          this.log('  ✓ Retry clicked — re-monitoring installation');
        } else {
          this.log('⚠ Retry button not found/clickable — stopping retries');
          return false;
        }
      } else if (result === 'failed') {
        this.log('⚠ Agent installation FAILED after all Retry attempts — UI still on Setup SaaSOps');
        return false;
      } else if (result === 'timeout') {
        this.log('⚠ Agent installation did not confirm within the poll window');
        return false;
      }
    }
    return false;
  }

  /**
   * Click the "Retry" button shown when Setup SaaSOps installation fails
   * (e.g. stuck/failed at 36%, "PreflightNotMet"). Targets the exact-text Retry
   * button, waits for it to be clickable, and tries real/force/DOM clicks.
   * Returns true if the click fired.
   */
  private async clickSaasOpsRetry(): Promise<boolean> {
    const retry = this.page.locator('button:text-is("Retry"), button:has-text("Retry")').first();
    const ready = await this.waitUntil(async () =>
      (await retry.isVisible().catch(() => false)) && (await retry.isEnabled().catch(() => false)),
      15000, 300);
    if (!ready) {
      // DOM fallback — click the Retry button directly in-page.
      const clicked = await this.page.evaluate(() => {
        const b = Array.from(document.querySelectorAll('button'))
          .find(x => /^retry$/i.test((x.textContent || '').trim()) && (x as HTMLElement).offsetWidth > 0);
        if (b) { (b as HTMLButtonElement).click(); return true; }
        return false;
      }).catch(() => false);
      return clicked;
    }
    await retry.scrollIntoViewIfNeeded().catch(() => {});
    if (await retry.click({ timeout: 4000 }).then(() => true).catch(() => false)) return true;
    if (await retry.click({ force: true, timeout: 4000 }).then(() => true).catch(() => false)) return true;
    return await this.page.evaluate(() => {
      const b = Array.from(document.querySelectorAll('button'))
        .find(x => /^retry$/i.test((x.textContent || '').trim()) && (x as HTMLElement).offsetWidth > 0);
      if (b) { (b as HTMLButtonElement).click(); return true; }
      return false;
    }).catch(() => false);
  }

  /**
   * Poll the agent installation status page.
   * Returns: 'completed' | 'failed' | 'timeout'
   */
  private async pollInstallationStatus(): Promise<'completed' | 'failed' | 'timeout'> {
    const maxWaitMs = 10 * 60 * 1000; // 10 minutes
    const pollIntervalMs = 5000;       // 5 seconds
    const startTime = Date.now();

    while (Date.now() - startTime < maxWaitMs) {
      await this.waitDomSettled(500, pollIntervalMs);

      const status = await this.page.evaluate(() => {
        const rawBody = document.body.innerText;
        // The "Activate SaaSOps™ Service" CONFIRMATION popup lists prerequisite
        // checks containing "20% of free space in CPU" etc. Those percentages
        // are NOT install progress. If the confirmation popup is still showing
        // (Yes, Proceed button present), the install hasn't started — treat as
        // 0% and skip percentage parsing from that text.
        const confirmPopupOpen = Array.from(document.querySelectorAll('button'))
          .some(b => /yes,?\s*proceed/i.test((b.textContent || '').trim())
            && (b as HTMLElement).offsetWidth > 0)
          || /do you want to proceed further/i.test(rawBody);

        // Strip the prerequisite "free space" lines so their "20%" doesn't match.
        const body = rawBody.toLowerCase()
          .replace(/\d{1,3}\s*%\s*of\s*free\s*space[^\n]*/g, ' ');

        // Detect install percentage — ONLY when the confirmation popup is gone.
        const percentMatch = confirmPopupOpen ? null : body.match(/(\d{1,3})\s*%/);
        const percent = percentMatch ? parseInt(percentMatch[1]) : (confirmPopupOpen ? 0 : -1);

        // A visible, ENABLED "Retry" button is the strongest failure signal —
        // the app shows it next to the prerequisites row ONLY when setup failed.
        const retryBtn = Array.from(document.querySelectorAll('button'))
          .find(b => /^retry$/i.test((b.textContent || '').trim())
            && (b as HTMLElement).offsetWidth > 0) as HTMLButtonElement | undefined;
        const hasEnabledRetry = !!retryBtn && !retryBtn.disabled
          && retryBtn.getAttribute('aria-disabled') !== 'true';

        // Failure indicators: explicit failure text, a "PreflightNotMet" /
        // preflight error status, or a generic "encountered an error" banner.
        const failureText =
          body.includes('installation failed')
          || body.includes('agent installation failed')
          || body.includes('preflightnotmet')
          || body.includes('preflight not met')
          || body.includes('preflight failed')
          || body.includes('encountered an error')
          || body.includes('setup failed')
          || body.includes('activation failed')
          || body.includes('failed to install');

        // FAILED when the Retry button is offered (the app shows an ENABLED
        // Retry only on failure) OR an explicit failure message is present.
        // While the confirmation popup is still open, nothing has failed yet.
        const isFailed = !confirmPopupOpen && (hasEnabledRetry || failureText);

        // Completed: 100% of the INSTALL, explicit completion text, "Activated"
        // service status (and no Retry offered), or node-2 marked Completed.
        // Do NOT match a bare "successfully" (that matches the blueprint column).
        const node2 = document.querySelector('[data-id="node-2"]')?.textContent?.toLowerCase() || '';
        const isCompleted = !isFailed && !confirmPopupOpen && (
          percent === 100
          || body.includes('installation complete')
          || body.includes('agent installed')
          || (/\bactivated\b/.test(body) && !hasEnabledRetry)
          || node2.includes('completed')
        );

        return { percent, isFailed, isCompleted, isRetryVisible: hasEnabledRetry, confirmPopupOpen };
      });

      // If the "Activate SaaSOps™ Service" confirmation popup is (still) open,
      // the install hasn't started — click "Yes, Proceed" to start it, then
      // continue polling WITHOUT treating this cycle as progress.
      if (status.confirmPopupOpen) {
        this.log('  Activate confirmation popup is open — clicking "Yes, Proceed" to start installation');
        await this.confirmActivateSaasOpsPopup();
        await this.waitDomSettled(300, 1500);
        continue;
      }

      this.log(`  Agent status — ${status.percent}% | failed: ${status.isFailed} | completed: ${status.isCompleted}`);

      if (status.isCompleted) return 'completed';
      if (status.isFailed) return 'failed';
    }

    this.log('⚠ Agent installation timed out after 10 minutes');
    return 'timeout';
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
  private readonly SECTION_MARKERS: Record<string, { label: string; titles: string[]; isOn: (body: string) => boolean }> = {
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
  private async panelBodyText(): Promise<string> {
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

  private async isAnySectionPanelOpen(): Promise<boolean> {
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
  private async closeOpenSectionPanel(): Promise<void> {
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
  private async reopenNodeSection(nodeDataId: string, nodeLabel: string): Promise<void> {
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
   * Open the Setup SaaSOps Service section (node-2) and make sure the
   * "Activate SaaSOps Service" tab is ENABLED (not just visible). The tab is
   * disabled until Prerequisites run. If it's not ready, we run Prerequisites
   * and/or reopen the section (not a browser reload) up to `maxReopens` times.
   *
   * Returns true if the Activate tab became enabled.
   */

  /**
   * Inspect the "Activate SaaSOps Service" tab: is it present, and is it
   * enabled (clickable) vs disabled (greyed / aria-disabled / pointer-events
   * none)? A disabled tab must NOT be force-clicked (invalid-location error).
   */
  private async getActivateTabState(): Promise<{ present: boolean; enabled: boolean }> {
    return await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const all = Array.from(document.querySelectorAll('button, [role="tab"], a, div'))
        .filter(e => (e as HTMLElement).offsetWidth > 0) as HTMLElement[];
      // The tab whose text is exactly / starts with "activate saasops service".
      const tab = all.find(e => {
        const t = n(e.textContent || '');
        return (t === 'activate saasops service' || t.startsWith('activate saasops'))
          && t.length < 40;
      });
      if (!tab) return { present: false, enabled: false };

      const btn = (tab.tagName.toLowerCase() === 'button' ? tab : tab.closest('button')) as HTMLElement | null;
      const el = btn || tab;
      const style = getComputedStyle(el);
      const ariaDisabled = el.getAttribute('aria-disabled') === 'true';
      const domDisabled = (el as HTMLButtonElement).disabled === true;
      const cls = (el.className || '').toString().toLowerCase();
      const classDisabled = /disabled|mui-disabled/.test(cls);
      const pointerNone = style.pointerEvents === 'none';
      const lowOpacity = parseFloat(style.opacity || '1') < 0.6;
      const enabled = !ariaDisabled && !domDisabled && !classDisabled && !pointerNone && !lowOpacity;
      return { present: true, enabled };
    }).catch(() => ({ present: false, enabled: false }));
  }

  /**
   * Click the "Activate SaaSOps Service" tab/button ONLY when it is enabled.
   * Waits (polls) up to 60s for it to become enabled, then clicks via a precise
   * element click (NOT force — a force click on a disabled tab lands at an
   * invalid location). Returns true if the click fired.
   */
  async clickActivateSaasOps(): Promise<boolean> {
    const start = Date.now();
    let noTabPolls = 0;
    while (Date.now() - start < 60000) {
      const state = await this.getActivateTabState();
      // If the Activate tab is NOT present at all for several consecutive polls,
      // the service was likely re-run via "Retry" (which re-activates directly
      // and shows no Activate tab). Don't waste the full 60s — exit quickly so
      // the caller proceeds straight to monitoring the installation.
      if (!state.present) {
        if (++noTabPolls >= 3) {
          this.log('  No Activate tab present (Retry likely re-ran activation) — skipping Activate click');
          return false;
        }
      } else {
        noTabPolls = 0;
      }
      if (state.present && state.enabled) {
        const clicked = await this.page.evaluate(() => {
          const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
          const all = Array.from(document.querySelectorAll('button, [role="tab"], a, div'))
            .filter(e => (e as HTMLElement).offsetWidth > 0) as HTMLElement[];
          const tab = all.find(e => {
            const t = n(e.textContent || '');
            return (t === 'activate saasops service' || t.startsWith('activate saasops')) && t.length < 40;
          });
          if (!tab) return false;
          const target = (tab.tagName.toLowerCase() === 'button' ? tab : tab.closest('button') || tab) as HTMLElement;
          target.scrollIntoView({ block: 'center' });
          target.click();
          return true;
        }).catch(() => false);
        if (clicked) {
          await this.waitDomSettled(300, 800);
          this.log('✓ Activate SaaSOps Service clicked (enabled)');
          // Clicking Activate opens a CONFIRMATION popup ("Activate SaaSOps™
          // Service … Do you want to proceed further?") — the installation does
          // NOT start until its "Yes, Proceed" button is clicked. Confirm it.
          await this.confirmActivateSaasOpsPopup();
          await this.page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
          await this.waitDomSettled(300, 800);
          return true;
        }
      }
      this.log('  Activate tab not enabled yet — waiting');
      await this.waitDomSettled(400, 3000);
    }
    this.log('⚠ Activate SaaSOps tab never became enabled within 60s');
    return false;
  }

  /**
   * Confirm the "Activate SaaSOps™ Service" popup by clicking its "Yes, Proceed"
   * button. The installation only starts after this confirmation. No-op if the
   * popup didn't appear.
   */
  private async confirmActivateSaasOpsPopup(): Promise<void> {
    const yesProceed = this.page.locator(
      'button:has-text("Yes, Proceed"), button:has-text("Yes,Proceed"), ' +
      'button:text-is("Yes, Proceed"), button:has-text("Proceed")'
    ).first();
    // Wait briefly for the popup to render; click the moment it's clickable.
    const ready = await this.waitUntil(async () =>
      (await yesProceed.isVisible().catch(() => false)) && (await yesProceed.isEnabled().catch(() => false)),
      10000, 250);
    if (ready) {
      await yesProceed.scrollIntoViewIfNeeded().catch(() => {});
      let ok = await yesProceed.click({ timeout: 4000 }).then(() => true).catch(() => false);
      if (!ok) ok = await yesProceed.click({ force: true, timeout: 4000 }).then(() => true).catch(() => false);
      if (!ok) {
        // DOM fallback — click the "Yes, Proceed" button directly in-page.
        ok = await this.page.evaluate(() => {
          const b = Array.from(document.querySelectorAll('button'))
            .find(x => /yes,?\s*proceed/i.test((x.textContent || '').trim())
              && (x as HTMLElement).offsetWidth > 0);
          if (b) { (b as HTMLButtonElement).click(); return true; }
          return false;
        }).catch(() => false);
      }
      this.log(ok ? '  ✓ Confirmed Activate popup ("Yes, Proceed")' : '  ⚠ Could not click "Yes, Proceed"');
      await this.waitDomSettled(300, 1000);
    } else {
      // The popup might be present but the button text slightly different — try
      // a direct DOM click as a last resort.
      const domClicked = await this.page.evaluate(() => {
        const b = Array.from(document.querySelectorAll('button'))
          .find(x => /yes,?\s*proceed/i.test((x.textContent || '').trim())
            && (x as HTMLElement).offsetWidth > 0);
        if (b) { (b as HTMLButtonElement).click(); return true; }
        return false;
      }).catch(() => false);
      this.log(domClicked ? '  ✓ Confirmed Activate popup via DOM ("Yes, Proceed")'
        : '  (no Activate confirmation popup appeared)');
      if (domClicked) await this.waitDomSettled(300, 1000);
    }
  }

  /**
   * Click the "SaaSOps Service Prerequisites" tab and let it run its checks so
   * the Activate tab becomes enabled. Returns true if the Prerequisites tab was
   * found and clicked.
   */
  private async runSaasOpsPrerequisites(): Promise<boolean> {
    this.log('  Running SaaSOps Service Prerequisites to enable Activate');
    const clicked = await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const all = Array.from(document.querySelectorAll('button, [role="tab"], a, div'))
        .filter(e => (e as HTMLElement).offsetWidth > 0) as HTMLElement[];
      const tab = all.find(e => {
        const t = n(e.textContent || '');
        return (t === 'saasops service prerequisites' || t.startsWith('saasops service prerequisite'))
          && t.length < 45;
      });
      if (!tab) return false;
      const target = (tab.tagName.toLowerCase() === 'button' ? tab : tab.closest('button') || tab) as HTMLElement;
      target.click();
      return true;
    }).catch(() => false);
    if (clicked) {
      // Let the prerequisites checks run (they may take a bit to validate).
      await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await this.waitDomSettled(300, 800);
    }
    return clicked;
  }

  async openSetupSaasOpsSection(maxReopens: number = 3): Promise<boolean> {
    for (let attempt = 0; attempt <= maxReopens; attempt++) {
      // Give the panel a moment to render before checking
      await this.waitDomSettled(200, 500);

      // FAILED STATE: the Setup SaaSOps service previously failed (status shows
      // "PreflightNotMet" / an error) and the panel offers a "Retry" button
      // INSTEAD of a fresh "Activate" tab. In that case, click Retry to re-run
      // the setup, then monitor — otherwise we'd loop forever looking for an
      // Activate tab that isn't present.
      if (await this.saasOpsIsInFailedState()) {
        this.log('  Setup SaaSOps is in a FAILED state (Retry offered) — clicking Retry');
        const retried = await this.clickSaasOpsRetry();
        if (retried) {
          this.log('  ✓ Retry clicked — waiting for setup to re-run');
          await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
          await this.waitDomSettled(500, 2000);
          // Give the install a moment to restart; the Retry itself re-runs the
          // activation, so report ready = false here and let the CALLER's
          // waitForAgentInstallation monitor the new run after it re-opens.
          // But first try: if an Activate tab now appears enabled, use it.
          const st = await this.getActivateTabState();
          if (st.present && st.enabled) { this.log('  ✓ Activate tab enabled after Retry'); return true; }
          // Otherwise the Retry re-ran activation directly — signal "ready" so
          // the caller monitors installation (Retry == re-activate).
          return true;
        }
      }

      // The Setup SaaSOps panel sometimes opens showing "No VMs to display"
      // (the VM list hasn't loaded). In that case re-open the node ONCE more so
      // the list reloads — the Activate tab can't enable without a VM row.
      if (await this.saasOpsHasNoVms()) {
        this.log('  Setup SaaSOps shows "No VMs to display" — re-clicking the node to reload VM list');
        await this.reopenNodeSection('node-2', 'Setup SaaSOps Service');
        await this.waitDomSettled(300, 1000);
        // Wait briefly for a VM row to appear after the reload.
        await this.waitUntil(async () => !(await this.saasOpsHasNoVms()), 20000, 500);
      }

      // The "Activate SaaSOps Service" control is a TAB that stays DISABLED
      // (greyed, aria-disabled) until the Prerequisites tab has run and a VM is
      // present. Being merely VISIBLE is NOT enough — clicking a disabled tab
      // with force lands at an invalid location. Wait until it's ENABLED.
      const state = await this.getActivateTabState();
      this.log(`  Activate tab — present:${state.present} enabled:${state.enabled}`);
      if (state.present && state.enabled) {
        if (attempt > 0) this.log('✓ Activate SaaSOps tab enabled after reopen');
        return true;
      }

      // If present but DISABLED, try to advance via the Prerequisites tab so
      // Activate becomes enabled (instead of reopening blindly).
      if (state.present && !state.enabled) {
        const advanced = await this.runSaasOpsPrerequisites();
        if (advanced) {
          // Re-check enabled after prerequisites.
          await this.waitDomSettled(200, 500);
          const s2 = await this.getActivateTabState();
          this.log(`  After prerequisites — Activate enabled:${s2.enabled}`);
          if (s2.enabled) return true;
        }
      }

      this.log(`Activate SaaSOps tab not ready (attempt ${attempt + 1}/${maxReopens + 1})`);
      if (attempt < maxReopens) {
        // Close and reopen node-2 — refresh only the section
        await this.reopenNodeSection('node-2', 'Setup SaaSOps Service');
        await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      }
    }
    this.log('⚠ Activate SaaSOps button never became visible after reopen attempts');
    return false;
  }

  /**
   * True when the Setup SaaSOps service is ALREADY ACTIVATED — the "SaaSOps
   * Service Status" shows "Activated" AND the "Activate SaaSOps Service" tab is
   * DISABLED (nothing left to do except Proceed). In this state the flow should
   * NOT re-activate — just click Proceed and move on.
   */
  async isSaasOpsAlreadyActivated(): Promise<boolean> {
    return await this.page.evaluate(() => {
      const body = (document.body.innerText || '');
      const onSaasOps = /setup saasops|saasops.{0,3} service status|search by vm name/i.test(body);
      if (!onSaasOps) return false;

      // No ENABLED Retry button (that would mean failure, not success).
      const enabledRetry = Array.from(document.querySelectorAll('button')).some(b => {
        const t = (b.textContent || '').trim();
        return /^retry$/i.test(t) && (b as HTMLElement).offsetWidth > 0
          && !(b as HTMLButtonElement).disabled
          && b.getAttribute('aria-disabled') !== 'true';
      });
      if (enabledRetry) return false;

      // Case 1: status shows "Activated"
      const activated = /\bactivated\b/i.test(body)
        && !/preflightnotmet|preflight not met|preflight failed/i.test(body);

      // Case 2: agent install already completed (100% / completion text shown)
      const installDone = /installation complete|agent installed|successfully installed/i.test(body)
        || (/\b100\s*%/.test(body) && /install/i.test(body));

      return activated || installDone;
    }).catch(() => false);
  }

  /**
   * True when the Setup SaaSOps panel is in a FAILED state — it shows a visible,
   * ENABLED "Retry" button and/or a failure status like "PreflightNotMet". In
   * this state there is NO fresh "Activate" tab, so the flow must click Retry.
   */
  private async saasOpsIsInFailedState(): Promise<boolean> {
    return await this.page.evaluate(() => {
      const body = (document.body.innerText || '').toLowerCase();
      // Must be on the Setup SaaSOps panel.
      const onSaasOps = /setup saasops|saasops.{0,3} service status|search by vm name/.test(body);
      if (!onSaasOps) return false;

      const retryBtn = Array.from(document.querySelectorAll('button'))
        .find(b => /^retry$/i.test((b.textContent || '').trim())
          && (b as HTMLElement).offsetWidth > 0) as HTMLButtonElement | undefined;
      const hasEnabledRetry = !!retryBtn && !retryBtn.disabled
        && retryBtn.getAttribute('aria-disabled') !== 'true';

      const failureStatus = /preflightnotmet|preflight not met|preflight failed|failed|error/.test(body);
      return hasEnabledRetry && failureStatus;
    }).catch(() => false);
  }

  /**
   * True when the Setup SaaSOps panel is showing the "No VMs to display" empty
   * state (VM list not loaded). Used to decide whether to re-open the node.
   */
  private async saasOpsHasNoVms(): Promise<boolean> {
    return await this.page.evaluate(() => {
      const body = document.body.innerText || '';
      if (!/no vms to display/i.test(body)) return false;
      // Only count it if we're actually on the Setup SaaSOps panel (its header /
      // VM-table column exists), not some unrelated empty table.
      return /setup saasops|saasops.{0,3} service status|search by vm name/i.test(body);
    }).catch(() => false);
  }

  // ─── Helpers ────────────────────────────────────────────────────────────────

  private async selectAutocompleteOption(text: string): Promise<void> {
    const option = this.page.locator(`.ui-autocomplete-panel li:has-text("${text}")`).first();
    if (await option.isVisible().catch(() => false)) {
      await option.click();
      await this.waitDomSettled(200, 500);
    }
  }

  /**
   * Clear an auto-filled input completely, then type the new value.
   * Uses .fill() which auto-scrolls and works even when the element sits in a
   * scrollable drawer. Then dispatches keyboard events to trigger the
   * PrimeFaces autocomplete (onkeyup handlers).
   */
  private async clearAndFill(input: Locator, value: string): Promise<void> {
    // fill() clears + sets value and handles scrolling automatically
    await input.fill('', { timeout: 15000 }).catch(async () => {
      // Fallback: JS clear
      await input.evaluate((el) => { (el as HTMLInputElement).value = ''; });
    });
    await this.waitDomSettled(150, 300);

    // Type the value — pressSequentially fires onkeyup/onkeypress for autocomplete
    await input.pressSequentially(value, { delay: 80, timeout: 15000 }).catch(async () => {
      // Fallback: set value via fill and dispatch input event
      await input.fill(value);
      await input.evaluate((el) => {
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
      });
    });
  }

  // ─── Step 10: Create Snapshot ────────────────────────────────────────────────

  /**
   * Fill the snapshot name (if a field exists) and click the Create/Proceed
   * button to start snapshot creation. Snapshot creation runs asynchronously,
   * so we wait for it to finish (node-5 Completed or a success indicator)
   * before returning. Keeps the browser alive during the process.
   *
   * @param snapshotName - snapshot name from the sheet (e.g. "XMT_Snapshot")
   */
  /**
   * Detect whether the currently-displayed page is the "Add Scripts/Config
   * Files" page or the "Create Snapshot" page (the app may skip Add Scripts and
   * jump straight to Snapshot). Returns 'add-scripts' | 'snapshot' | 'unknown'.
   */
  async detectScriptsOrSnapshotPage(): Promise<'add-scripts' | 'snapshot' | 'unknown'> {
    await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    await this.waitDomSettled(200, 500);
    const kind = await this.page.evaluate(() => {
      const body = document.body.innerText;
      const lower = body.toLowerCase();

      // Snapshot page markers
      const isSnapshot = lower.includes('create snapshot')
        || lower.includes('snapshot name')
        || (lower.includes('snapshot') && /create snapshot/i.test(body));

      // Add Scripts page markers (Add Script button / script table)
      const hasAddScript = Array.from(document.querySelectorAll('button, a'))
        .some(el => /add script/i.test(el.textContent || ''));
      const isAddScripts = hasAddScript
        || lower.includes('scripts/config')
        || lower.includes('add scripts')
        || lower.includes('config files');

      // Prefer Add Scripts if its Add Script button is present; else Snapshot
      if (isAddScripts && hasAddScript) return 'add-scripts';
      if (isSnapshot) return 'snapshot';
      if (isAddScripts) return 'add-scripts';
      return 'unknown';
    });
    this.log(`Scripts/Snapshot page detected: "${kind}"`);
    return kind as 'add-scripts' | 'snapshot' | 'unknown';
  }

  /**
   * Returns true if a script row already exists in the SCRIPTS table on the
   * Add Scripts page (so we don't add a duplicate on re-runs).
   */
  async isScriptAlreadyUploaded(): Promise<boolean> {
    await this.waitDomSettled(300, 800);
    const exists = await this.page.evaluate(() => {
      const body = document.body.innerText;
      // The SCRIPTS table shows column headers and a data row with a .zip file.
      const hasTable = /SCRIPT NAME/i.test(body) && /FILE NAME/i.test(body);
      const hasZipRow = /\.zip/i.test(body);
      // A data row (not just the header) exists if there's a .zip reference.
      return hasTable && hasZipRow;
    }).catch(() => false);
    this.log(`Script already uploaded: ${exists}`);
    return exists;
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
   * Add a script on the "Add Scripts/Config Files" page:
   *  1. Click "Add Script"
   *  2. Enter the script name
   *  3. Choose script type = "init" (or provided type)
   *  4. Verify the node is selected in the dropdown; select it if not
   *  5. Click "Upload Script" and upload the zip from test-data
   *  6. Enter the description
   *  7. Click "Add"
   */
  async addScript(opts: {
    scriptName: string;
    scriptType: string;
    scriptNode: string;
    scriptFile: string;
    description: string;
  }): Promise<void> {
    this.log(`Adding script "${opts.scriptName}" (type: ${opts.scriptType})`);

    // 1. Click "Add Script"
    const addScriptBtn = this.page.locator(
      'button:has-text("Add Script"), a:has-text("Add Script"), :text-is("Add Script")'
    ).first();
    // Wait for the Add Script button to appear instead of a blind 1.5s sleep.
    await addScriptBtn.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    if (await addScriptBtn.isVisible().catch(() => false)) {
      await addScriptBtn.scrollIntoViewIfNeeded().catch(() => {});
      await addScriptBtn.click({ force: true });
      await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await this.waitDomSettled(300, 800);
    } else {
      this.log('⚠ "Add Script" button not found');
    }

    // 2. Enter script name
    if (opts.scriptName) {
      await this.tryFillByPlaceholderOrLabel(
        ['input[placeholder*="Script Name"], input[placeholder*="script name"], input[placeholder*="name"]'],
        'Script Name',
        opts.scriptName
      );
    }

    // 3. Choose script type (e.g. "init")
    if (opts.scriptType) {
      await this.selectScriptType(opts.scriptType);
    }

    // 4. Verify a node is selected in the node dropdown; if not, select one
    await this.ensureScriptNodeSelected(opts.scriptNode);

    // Resolve the uploaded file name up-front (used in the description template).
    const resolvedFile = this.resolveScriptFilePath(opts.scriptFile);
    const uploadedFileName = resolvedFile ? path.basename(resolvedFile) : opts.scriptFile;

    // 5. Enter DESCRIPTION BEFORE uploading the file. On this environment the
    //    dropzone upload can auto-submit/close the dialog, so we fill the
    //    description (and other text fields) while the dialog is guaranteed
    //    open, then upload last.
    if (opts.description) {
      const resolvedDescription = this.resolveDescriptionTemplate(opts.description, {
        scriptFileName: uploadedFileName,
        scriptName: opts.scriptName,
        scriptType: opts.scriptType,
        scriptNode: opts.scriptNode,
      });
      this.log(`Description resolved: "${resolvedDescription}"`);
      await this.fillScriptDescription(resolvedDescription);
    }

    // 6. Upload the script file (LAST, since it may trigger a submit).
    if (resolvedFile) {
      await this.uploadScriptFile(resolvedFile);
    } else {
      this.log(`⚠ Script file "${opts.scriptFile}" not found in test-data`);
    }

    // 7. Click "Add"
    // 7. Click "Add"/"Save" to submit — UNLESS the dialog already closed (the
    //    upload may auto-submit on this environment).
    // Check by looking for a dialog/modal container with a submit button.
    const dialogContainer = this.page.locator(
      '.MuiDialog-root, .MuiDrawer-root, [role="dialog"], [role="alertdialog"]'
    ).last();
    const dialogVisible = await dialogContainer.isVisible().catch(() => false);
    if (!dialogVisible) {
      this.log('  Script dialog already closed (upload auto-submitted) — no Add click needed');
      await this.waitDomSettled(300, 800);
      return;
    }
    // Scope to the dialog container to avoid matching the "+ Add Script" page button.
    const addBtn = dialogContainer.locator('button').filter({ hasText: /^(add|save)$/i }).last();
    const start = Date.now();
    while (Date.now() - start < 30000) {
      const visible = await addBtn.isVisible().catch(() => false);
      const enabled = visible ? await addBtn.isEnabled().catch(() => false) : false;
      if (visible && enabled) {
        await addBtn.scrollIntoViewIfNeeded().catch(() => {});
        await addBtn.click({ force: true });
        this.log('✓ Add/Save clicked — script added');
        break;
      }
      await this.waitDomSettled(400, 2000);
    }
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await this.waitDomSettled(300, 800);
    // Verify the script row actually appeared in the table.
    const added = await this.page.evaluate(() =>
      /SCRIPT NAME/i.test(document.body.innerText) && !/No scripts to display/i.test(document.body.innerText)
    ).catch(() => false);
    this.log(added ? '✓ Script row confirmed in table' : '⚠ Script row NOT found — script may not have been saved');
  }

  /**
   * Resolve template variables in a description string.
   *
   * Supports ${...} placeholders, matched case-insensitively and ignoring
   * spaces/underscores, e.g. all of these map to the uploaded script file name:
   *   ${Script file name}, ${script_file_name}, ${ScriptFileName}, ${scriptFile}
   *
   * Example: "${Script file name} script uploaded"
   *        → "successscript.zip script uploaded"
   */
  private resolveDescriptionTemplate(template: string, vars: {
    scriptFileName: string;
    scriptName: string;
    scriptType: string;
    scriptNode: string;
  }): string {
    // Normalize a key by removing spaces/underscores and lowercasing
    const norm = (s: string) => s.replace(/[\s_]+/g, '').toLowerCase();

    // Map of normalized placeholder names → values
    const lookup: Record<string, string> = {
      [norm('script file name')]: vars.scriptFileName,
      [norm('scriptfile')]: vars.scriptFileName,
      [norm('filename')]: vars.scriptFileName,
      [norm('script name')]: vars.scriptName,
      [norm('scriptname')]: vars.scriptName,
      [norm('script type')]: vars.scriptType,
      [norm('scripttype')]: vars.scriptType,
      [norm('script node')]: vars.scriptNode,
      [norm('scriptnode')]: vars.scriptNode,
      [norm('node')]: vars.scriptNode,
    };

    return template.replace(/\$\{([^}]*)\}/g, (match, inner) => {
      const key = norm(String(inner));
      const value = lookup[key];
      if (value !== undefined && value !== '') return value;
      // Unknown variable — leave the placeholder as-is
      this.log(`⚠ Unknown description variable "${match}" — left unchanged`);
      return match;
    });
  }

  /** Select the script type (e.g. "init") from its dropdown. */
  private async selectScriptType(scriptType: string): Promise<void> {
    this.log(`Selecting script type "${scriptType}"`);
    // Try an MUI select / native select. Open the type dropdown and pick the option.
    const typeDropdown = this.page.locator(
      'div.MuiSelect-select, [class*="MuiSelect-select"], select'
    ).first();
    if (await typeDropdown.isVisible().catch(() => false)) {
      await typeDropdown.click({ force: true });
      await this.waitDomSettled(200, 500);
      const option = this.page.locator(
        `li[role="option"]:text-is("${scriptType}"), [role="option"]:has-text("${scriptType}"), option:has-text("${scriptType}")`
      ).first();
      if (await option.isVisible().catch(() => false)) {
        await option.click();
        await this.waitDomSettled(200, 500);
        this.log(`✓ Script type "${scriptType}" selected`);
      } else {
        await this.page.keyboard.press('Escape').catch(() => {});
        this.log(`⚠ Script type option "${scriptType}" not found`);
      }
    }
  }

  /**
   * Ensure a node is selected in the script's node dropdown. If the dropdown
   * already has a value, leave it. Otherwise select the provided node (or the
   * first available option).
   */
  private async ensureScriptNodeSelected(preferredNode: string): Promise<void> {
    this.log('Verifying node selection in script node dropdown');

    // Find a node dropdown (the 2nd MuiSelect, since the 1st is usually type).
    const dropdowns = this.page.locator('div.MuiSelect-select, [class*="MuiSelect-select"]');
    const count = await dropdowns.count().catch(() => 0);
    // Pick the last dropdown as the node selector (type is typically first)
    const nodeDropdown = count > 1 ? dropdowns.nth(count - 1) : dropdowns.first();

    if (!(await nodeDropdown.isVisible().catch(() => false))) {
      this.log('⚠ Node dropdown not visible — skipping node selection');
      return;
    }

    const currentText = ((await nodeDropdown.textContent().catch(() => '')) ?? '').trim();
    const alreadySelected = currentText.length > 0
      && !/select|choose|node/i.test(currentText);

    if (alreadySelected) {
      this.log(`✓ Node already selected: "${currentText}"`);
      return;
    }

    // Open and select the preferred node, or the first real option
    await nodeDropdown.click({ force: true });
    await this.waitDomSettled(200, 500);

    let option = preferredNode
      ? this.page.locator(`li[role="option"]:has-text("${preferredNode}"), [role="option"]:has-text("${preferredNode}")`).first()
      : this.page.locator('li[role="option"], [role="option"]').first();

    if (!(await option.isVisible().catch(() => false))) {
      // Fall back to the first available option
      option = this.page.locator('li[role="option"], [role="option"]').first();
    }

    if (await option.isVisible().catch(() => false)) {
      const picked = ((await option.textContent().catch(() => '')) ?? '').trim();
      await option.click();
      await this.waitDomSettled(200, 500);
      this.log(`✓ Node selected: "${picked}"`);
    } else {
      await this.page.keyboard.press('Escape').catch(() => {});
      this.log('⚠ No node options available');
    }
  }

  /**
   * Resolve a script file name to an absolute path inside test-data.
   * Falls back to a close match if the exact file name doesn't exist
   * (e.g. sheet says "success.zip" but the file is "successscript.zip").
   */
  private resolveScriptFilePath(fileName: string): string {
    const dir = path.resolve(process.cwd(), 'test-data');

    if (!fileName) return '';

    // 1. Exact match
    const exact = path.join(dir, fileName);
    if (fs.existsSync(exact)) return exact;

    // 2. Fallback: only consider .zip files (the form accepts .zip only).
    const base = fileName.replace(/\.[^.]+$/, '').toLowerCase(); // e.g. "success"
    try {
      const zips = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith('.zip'));

      // Prefer a zip whose name STARTS WITH the base (success → successscript.zip)
      let match = zips.find(f => f.toLowerCase().startsWith(base));
      // Then a zip that CONTAINS the base
      if (!match) match = zips.find(f => f.toLowerCase().includes(base));

      if (match) {
        this.log(`Script file "${fileName}" not found — using closest .zip match "${match}"`);
        return path.join(dir, match);
      }
      this.log(`⚠ No .zip file matching "${fileName}" found in test-data (zips: ${zips.join(', ')})`);
    } catch { /* ignore */ }

    return '';
  }

  /**
   * Upload the script file into the "Drag & drop or click to browse" zone.
   *
   * The dropzone has a hidden <input type="file"> — we set it DIRECTLY with
   * setInputFiles so the OS file explorer never opens. We never click the
   * "click to browse" link (that would open a native dialog Playwright can't
   * drive). If no input exists, we fall back to a filechooser capture around a
   * programmatic click.
   */
  private async uploadScriptFile(filePath: string): Promise<void> {
    this.log(`Uploading script file: ${filePath}`);

    // The hidden input may be display:none; setInputFiles works regardless of
    // visibility. Try every file input on the page (there may be several).
    const fileInputs = this.page.locator('input[type="file"]');
    const count = await fileInputs.count().catch(() => 0);
    this.log(`Found ${count} file input(s)`);

    if (count > 0) {
      // Prefer an input that accepts .zip; otherwise use the last one (dropzone).
      let targetIndex = count - 1;
      for (let i = 0; i < count; i++) {
        const accept = (await fileInputs.nth(i).getAttribute('accept').catch(() => '')) ?? '';
        if (accept.toLowerCase().includes('zip')) { targetIndex = i; break; }
      }

      try {
        await fileInputs.nth(targetIndex).setInputFiles(filePath);
        await this.waitDomSettled(300, 1000);
        await this.page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});

        // Verify the upload registered (error text should disappear / file name shown)
        const ok = await this.page.evaluate((fname) => {
          const body = document.body.innerText;
          const stillError = body.includes('Please upload a script file');
          const showsFile = body.toLowerCase().includes(fname.toLowerCase());
          return showsFile || !stillError;
        }, path.basename(filePath)).catch(() => true);

        if (ok) {
          this.log('✓ Script file set on hidden file input (no OS dialog)');
          return;
        }
        this.log('⚠ Upload may not have registered — retrying via file chooser');
      } catch (e) {
        this.log(`setInputFiles failed (${e}) — trying file chooser fallback`);
      }
    }

    // Fallback: capture the filechooser event around a programmatic browse click.
    await this.uploadViaFileChooser(filePath);
  }

  /**
   * Fallback upload: capture the OS file chooser event (so it is handled by
   * Playwright and does NOT leave the explorer open) and set the file.
   */
  private async uploadViaFileChooser(filePath: string): Promise<void> {
    const browse = this.page.locator(
      ':text-is("click to browse"), text=/click to browse/i, button:has-text("browse"), button:has-text("Upload")'
    ).first();
    if (!(await browse.isVisible().catch(() => false))) {
      this.log('⚠ Browse control not visible — cannot upload');
      return;
    }
    const [chooser] = await Promise.all([
      this.page.waitForEvent('filechooser', { timeout: 15000 }).catch(() => null),
      browse.click({ force: true }),
    ]);
    if (chooser) {
      await chooser.setFiles(filePath);
      await this.page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
      await this.waitDomSettled(300, 800);
      this.log('✓ Script file uploaded via file chooser');
    } else {
      this.log('⚠ File chooser did not open — upload failed');
    }
  }

  // ─── Step 11: Tenant Lifecycle Plugin ────────────────────────────────────────

  /** Returns true if the Tenant Lifecycle Plugin page is currently displayed. */
  async isOnLifecyclePluginPage(): Promise<boolean> {
    await this.waitDomSettled(200, 500);
    // Check ALL frames (the plugin panel may render inside an iframe, so the
    // top document only sees some text). Aggregate markers across frames.
    let hasUploadPlugin = false, hasMgmt = false, hasTabs = false, hasHeading = false, hasDownload = false;
    for (const f of this.page.frames()) {
      const info = await f.evaluate(() => {
        const body = document.body.innerText || '';
        return {
          up: /upload plugin/i.test(body),
          mgmt: /lifecycle plugin management/i.test(body),
          // The plugin tab strip: at least two lifecycle tab labels present.
          tabs: /tenant create/i.test(body) &&
            (/tenant activate/i.test(body) || /tenant delete/i.test(body) || /subscription upgrade/i.test(body)),
          // The PANEL HEADING + SUBTITLE (shown even before tabs render).
          heading: /tenant lifecycle plugin/i.test(body)
            && /set up and manage/i.test(body),
          // "Download Template" button is unique to the plugin page.
          download: /download template/i.test(body),
        };
      }).catch(() => ({ up: false, mgmt: false, tabs: false, heading: false, download: false }));
      hasUploadPlugin = hasUploadPlugin || info.up;
      hasMgmt = hasMgmt || info.mgmt;
      hasTabs = hasTabs || info.tabs;
      hasHeading = hasHeading || info.heading;
      hasDownload = hasDownload || info.download;
    }
    // The plugin page is READY only when INTERACTIVE content is present: the
    // tab strip (Tenant Create + another tab), the "Upload Plugin" button, the
    // "Download Template" button, or the Management heading. The panel
    // HEADING+subtitle alone is NOT enough — on a fresh profile the header
    // renders well before the tabs, and acting then finds no tabs. We require
    // real content, keeping the heading only as a weak "loading" hint.
    const ready = hasMgmt || hasUploadPlugin || hasTabs || hasDownload;

    this.log(`On Lifecycle Plugin page: ${ready} | uploadPlugin:${hasUploadPlugin} mgmt:${hasMgmt} tabs:${hasTabs} heading:${hasHeading} download:${hasDownload}`);
    return ready;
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
  private async isBackOnDiagram(): Promise<boolean> {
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
   * Open the Tenant Lifecycle Plugin section (node-6) and verify the page
   * loaded. If it doesn't open, close and reopen the section (NOT a browser
   * reload) up to `maxReopens` times. Returns true when the page is confirmed.
   */
  async openLifecyclePluginSection(maxReopens: number = 3): Promise<boolean> {
    for (let attempt = 0; attempt <= maxReopens; attempt++) {
      // If already on the plugin page, done.
      if (await this.isOnLifecyclePluginPage()) {
        if (attempt > 0) this.log('✓ Lifecycle Plugin page opened after retry');
        return true;
      }

      // Only go back to the diagram if we are actually on it (don't close a
      // just-opened panel). If not on the diagram and not on the plugin page,
      // return to the diagram to re-click.
      const onDiagram = await this.page.locator('[data-id^="node-"]').first().isVisible().catch(() => false);
      if (onDiagram) {
        await this.clickFlowNodeSetup('node-6', 'Tenant Lifecycle Plugin');
      } else {
        await this.returnToFlowDiagram(20000);
        await this.clickFlowNodeSetup('node-6', 'Tenant Lifecycle Plugin');
      }

      // Wait (poll) up to ~20s for the plugin page to appear after the click.
      for (let i = 0; i < 20; i++) {
        if (await this.isOnLifecyclePluginPage()) {
          this.log('✓ Lifecycle Plugin page opened');
          return true;
        }
        await this.waitDomSettled(200, 600);
      }
      this.log(`Lifecycle Plugin page not open (attempt ${attempt + 1}/${maxReopens + 1})`);
    }

    // DIAGNOSTIC: capture what the plugin panel actually shows when tabs never
    // appear (fresh-profile state) so we can target the right initial action.
    await this.page.screenshot({ path: 'reports/screenshots/lifecycle-plugin-panel.png', fullPage: true }).catch(() => {});
    const panelDump = await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
      // Grab the right-side panel text + its buttons.
      const btns = Array.from(document.querySelectorAll('button'))
        .filter(b => (b as HTMLElement).offsetWidth > 0)
        .map(b => n(b.textContent || '').slice(0, 30))
        .filter(Boolean);
      const bodyTail = n(document.body.innerText).slice(-600);
      return { btns, bodyTail };
    }).catch(() => ({ btns: [], bodyTail: '' }));
    this.log('  ── LIFECYCLE PANEL DUMP ──');
    this.log(`     buttons: [${panelDump.btns.join(' | ')}]`);
    this.log(`     body tail: "${panelDump.bodyTail}"`);
    this.log('  ── END PANEL DUMP ──');
    return false;
  }

  /**
   * Upload a lifecycle plugin for EACH plugin type. We do NOT click the tabs.
   * Instead, for each type we:
   *   1. Click "Upload Plugin"  (//button[text()='Upload Plugin'])
   *   2. In the dialog, choose the plugin type from the "Tenant Lifecycle Type"
   *      dropdown (Tenant Create, Tenant Delete / Unsubscribe, Tenant Activate,
   *      Tenant Deactivate, Subscription Upgrade, Subscription Update)
   *   3. Browse and upload the script zip
   *   4. Click "Add"
   *
   * @param pluginFiles - map of plugin type → script file name (from the sheet)
   */
  async uploadLifecyclePlugins(pluginFiles: Record<string, string>): Promise<void> {
    this.log('Uploading lifecycle plugins via Upload Plugin dialog (type dropdown)');
    await this.waitDomSettled(200, 500);

    // The 6 plugin types, in order, as shown in the type dropdown.
    const types = [
      'Tenant Create',
      'Tenant Delete / Unsubscribe',
      'Tenant Activate',
      'Tenant Deactivate',
      'Subscription Upgrade',
      'Subscription Update',
    ];

    for (const type of types) {
      // ── STEP A: navigate to this plugin type's TAB first ──────────────────
      this.log(`── Opening tab "${type}"`);
      await this.clickLifecycleTab(type);
      await this.waitDomSettled(200, 500);

      const fileName = this.matchPluginFile(type, pluginFiles);
      const resolved = this.resolveScriptFilePath(fileName);

      // ── STEP B: validate whether a script already exists for this tab ─────
      //   Fast path: the tab's count badge (e.g. "Tenant Create 11").
      //   Robust path: a file row / "FILE NAME" card is shown in the open panel.
      const alreadyUploaded =
        (await this.isPluginTypeUploaded(type)) || (await this.tabHasUploadedScript());

      if (alreadyUploaded) {
        this.log(`── Tab "${type}" already has a script — skipping to next tab`);
        continue;
      }

      if (!resolved) {
        this.log(`⚠ No plugin file for type "${type}" (wanted "${fileName}") — skipping`);
        continue;
      }

      this.log(`── Tab "${type}" has NO script → uploading "${path.basename(resolved)}"`);

      // 1. Open the Upload Plugin dialog ONLY if it isn't already open. After
      //    an Add, the dialog may close — reopen it; if it stayed open, reuse it.
      //    Use an INSTANT (no-settle) check so we click Upload Plugin right away.
      if (!(await this.isUploadPluginDialogOpen())) {
        await this.clickUploadPlugin();
        const opened = await this.waitForUploadPluginDialog();
        if (!opened) {
          this.log(`  ⚠ Upload Plugin dialog did not open for "${type}" — retrying once`);
          await this.clickUploadPlugin();
          if (!(await this.waitForUploadPluginDialog())) {
            this.log(`  ⚠ Dialog still not open — skipping "${type}"`);
            continue;
          }
        }
      }

      // 2. The LIFECYCLE PLUGIN TYPE is ALREADY pre-set to the tab we clicked
      //    (clicking the "Tenant Activate" tab opens the dialog with LIFECYCLE
      //    PLUGIN TYPE = "Tenant Activate"). DO NOT open or change any dropdown
      //    — the type is correct by default for each tab. Just log the current
      //    type value (read-only) for traceability.
      const curType = await this.readPluginTypeValue();
      this.log(`  LIFECYCLE PLUGIN TYPE (pre-set by tab) = "${curType}"`);

      // 3. Upload the script zip (hidden file input — no OS dialog).
      await this.uploadScriptFile(resolved);

      // 4. Click ADD, then wait for the dialog to close/reset before next type.
      await this.clickPluginAddButton();
      await this.waitForUploadPluginDialogClosed();
      await this.waitDomSettled(150, 400);
    }

    this.log('✓ Lifecycle plugins processed for all types');
  }

  /**
   * Strictly verify the LIFECYCLE PLUGIN TYPE dropdown currently shows the
   * wanted type. Uses a tolerant-but-specific match: the dropdown's displayed
   * text must EQUAL the wanted type (ignoring case/spaces/slashes), OR the
   * wanted type's first two significant words must match — NOT a loose
   * substring (which wrongly passed "Tenant Create" for other types).
   */
  /**
   * Read (WITHOUT clicking) the current value of the LIFECYCLE PLUGIN TYPE
   * field in the Upload dialog. Identifies the field by its label so it never
   * reads the PLATFORM / SELECT NODE / FREQUENCY dropdowns.
   */
  private async readPluginTypeValue(): Promise<string> {
    return await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
      const labelOf = (el: HTMLElement): string => {
        const ref = el.getAttribute('aria-labelledby');
        if (ref) {
          const txt = ref.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ');
          if (txt.trim()) return n(txt).toLowerCase();
        }
        let w: HTMLElement | null = el;
        for (let i = 0; i < 5 && w; i++) {
          const lbl = w.querySelector('label, .MuiFormLabel-root, .MuiInputLabel-root');
          if (lbl && (lbl.textContent || '').trim()) return n(lbl.textContent || '').toLowerCase();
          w = w.parentElement;
        }
        return '';
      };
      const combos = Array.from(document.querySelectorAll('div.MuiSelect-select[role="combobox"], [role="combobox"], select'))
        .filter(c => (c as HTMLElement).offsetWidth > 0) as HTMLElement[];
      const typeCombo = combos.find(c => /lifecycle plugin type|plugin type|^type$/.test(labelOf(c)));
      return typeCombo ? n(typeCombo.textContent || '') : '(not found)';
    }).catch(() => '(error)');
  }

  private async verifyPluginTypeSelected(type: string): Promise<boolean> {
    return await this.page.evaluate((t) => {
      const norm = (s: string) => (s || '').replace(/[\s/]+/g, ' ').trim().toLowerCase();
      const want = norm(t);

      const typeNames = ['tenant create', 'tenant delete unsubscribe', 'tenant delete',
        'tenant activate', 'tenant deactivate', 'subscription upgrade', 'subscription update'];
      // Count how many DISTINCT type names an element's text contains. The TAB
      // STRIP contains ALL of them concatenated ("tenant createtenant delete…")
      // — it must be EXCLUDED. The real dropdown shows exactly ONE type name.
      const distinctTypeCount = (txt: string) => {
        const n = norm(txt);
        let c = 0;
        if (/tenant create/.test(n)) c++;
        if (/tenant delete/.test(n)) c++;
        if (/tenant activate/.test(n)) c++;
        if (/tenant deactivate/.test(n)) c++;
        if (/subscription upgrade/.test(n)) c++;
        if (/subscription update/.test(n)) c++;
        return c;
      };

      const combos = Array.from(document.querySelectorAll('div.MuiSelect-select[role="combobox"], [role="combobox"], select'))
        .filter(c => (c as HTMLElement).offsetWidth > 0) as HTMLElement[];

      // Prefer the combo whose FIELD LABEL is the plugin-type label.
      const labelOf = (el: HTMLElement): string => {
        const ref = el.getAttribute('aria-labelledby');
        if (ref) {
          const txt = ref.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ');
          if (txt.trim()) return norm(txt);
        }
        let w: HTMLElement | null = el;
        for (let i = 0; i < 5 && w; i++) {
          const lbl = w.querySelector('label, .MuiFormLabel-root, .MuiInputLabel-root');
          if (lbl && (lbl.textContent || '').trim()) return norm(lbl.textContent || '');
          w = w.parentElement;
        }
        return '';
      };
      let typeCombo = combos.find(c => /plugin type|lifecycle plugin type|^type$/.test(labelOf(c)));
      // Fallback: the combo showing EXACTLY ONE plugin-type name (not tab strip).
      if (!typeCombo) {
        typeCombo = combos.find(c => {
          const n = norm(c.textContent || '');
          return distinctTypeCount(n) === 1 && typeNames.some(tn => n.includes(tn));
        });
      }
      if (!typeCombo) return false;

      const cur = norm(typeCombo.textContent || '');
      // Exact match (normalized).
      if (cur === want) return true;
      // "tenant delete unsubscribe" vs "tenant delete" — accept if both share
      // the same leading two words.
      const curWords = cur.split(' ').slice(0, 2).join(' ');
      const wantWords = want.split(' ').slice(0, 2).join(' ');
      return curWords === wantWords;
    }, type).catch(() => false);
  }

  /**
   * Returns true if a plugin type's TAB shows an uploaded count badge (e.g.
   * "Tenant Create 1"). Handles the count being combined in the tab text OR in
   * a separate badge element inside/next to the tab.
   */
  private async isPluginTypeUploaded(type: string): Promise<boolean> {
    const frame = await this.getLifecycleFrame();
    return await frame.evaluate((t) => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const want = norm(t);

      // The plugin-type selector is now a row of TAB BUTTONS. Each tab is a
      // <button> whose FIRST <span> holds the type label, and an OPTIONAL second
      // <span> holds a numeric count badge (e.g. "11") meaning scripts already
      // uploaded for that type. No badge ⇒ nothing uploaded for that type.
      //   <button><span>Tenant Create</span><span>11</span></button>   ← uploaded
      //   <button><span>Tenant Activate</span></button>                 ← empty
      const buttons = Array.from(document.querySelectorAll('button'))
        .filter(b => (b as HTMLElement).offsetWidth > 0) as HTMLElement[];

      for (const btn of buttons) {
        const spans = Array.from(btn.querySelectorAll(':scope > span'));
        if (spans.length === 0) continue;
        const label = norm(spans[0].textContent || '');
        // Match this tab to the wanted type (normalized label equality).
        if (label !== want) continue;

        // Found the tab for this type. Look for a numeric count badge in any
        // following span (or trailing digits in the button's combined text).
        for (let i = 1; i < spans.length; i++) {
          const badge = (spans[i].textContent || '').trim();
          if (/^\d+$/.test(badge) && parseInt(badge) > 0) return true;
        }
        const tail = norm(btn.textContent || '').replace(label, '').trim();
        if (/^\d+$/.test(tail) && parseInt(tail) > 0) return true;
        // Tab exists but has no count badge ⇒ not uploaded.
        return false;
      }
      return false;
    }, type).catch(() => false);
  }

  /**
   * After clicking a lifecycle tab, check the open panel for an existing script.
   * A script is present when the panel shows one or more plugin cards — each
   * card renders a "FILE NAME" label with a .zip filename (see screenshot) and
   * edit/download/delete action icons. Returns true if at least one such card
   * is visible. Excludes the Upload Plugin dialog text so we only read the tab
   * panel content.
   */
  private async tabHasUploadedScript(): Promise<boolean> {
    const frame = await this.getLifecycleFrame();
    return await frame.evaluate(() => {
      const body = document.body.innerText || '';
      // If the Upload dialog is open, don't treat its text as a tab result.
      const dialogOpen = /upload lifecycle plugin|lifecycle plugin type|executional frequency/i.test(body);

      // A plugin card shows a "FILE NAME" label followed by a *.zip value.
      const hasFileNameLabel = /file\s*name/i.test(body);
      const hasZip = /\.zip\b/i.test(body);

      // Count file-name cards more precisely: elements whose text is "FILE NAME".
      const fileCards = Array.from(document.querySelectorAll('div, span, p, label, td'))
        .filter(el => /^file\s*name$/i.test((el.textContent || '').trim()));

      if (dialogOpen) {
        // Only trust concrete file cards when a dialog is open.
        return fileCards.length > 0;
      }
      return (hasFileNameLabel && hasZip) || fileCards.length > 0;
    }).catch(() => false);
  }

  /** INSTANT check (no wait) whether the Upload Plugin dialog is already open. */
  private async isUploadPluginDialogOpen(): Promise<boolean> {
    return await this.page.evaluate(() => {
      const body = document.body.innerText.toLowerCase();
      return body.includes('upload lifecycle plugin')
        || body.includes('lifecycle plugin type')
        || body.includes('executional frequency')
        || (body.includes('browse') && body.includes('platform'));
    }).catch(() => false);
  }

  /** Wait for the Upload Plugin dialog/drawer to be open (type field / browse). */
  private async waitForUploadPluginDialog(maxTries: number = 8): Promise<boolean> {
    for (let i = 0; i < maxTries; i++) {
      const open = await this.page.evaluate(() => {
        const body = document.body.innerText.toLowerCase();
        // The drawer heading is "Upload Lifecycle Plugin" with LIFECYCLE PLUGIN
        // TYPE, PLATFORM, BROWSE, EXECUTIONAL FREQUENCY, ADD/CANCEL.
        return body.includes('upload lifecycle plugin')
          || body.includes('lifecycle plugin type')
          || body.includes('executional frequency')
          || (body.includes('browse') && body.includes('platform'));
      }).catch(() => false);
      if (open) return true;
      await this.waitDomSettled(150, 400);
    }
    return false;
  }

  /** Wait for the Upload Plugin dialog to close after Add. */
  private async waitForUploadPluginDialogClosed(): Promise<void> {
    for (let i = 0; i < 12; i++) {
      const stillOpen = await this.page.evaluate(() =>
        /upload lifecycle plugin|lifecycle plugin type|executional frequency/i.test(document.body.innerText)
      ).catch(() => false);
      if (!stillOpen) return;
      await this.waitDomSettled(150, 400);
    }
  }

  /**
   * Select a plugin type in the Upload Plugin dialog's "Tenant Lifecycle Type"
   * dropdown. Handles MUI select and native select; matches the option text.
   */
  private async selectLifecyclePluginType(type: string): Promise<boolean> {
    this.log(`  Selecting plugin type "${type}"`);
    await this.waitDomSettled(200, 500);
    const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
    const wanted = norm(type);

    // The LIFECYCLE PLUGIN TYPE dropdown is the FIRST combobox under the drawer
    // heading. Mark it specifically (its current text is a plugin-type name).
    const marked = await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const typeNames = ['tenant create', 'tenant delete', 'tenant activate', 'tenant deactivate',
        'subscription upgrade', 'subscription update'];
      const distinctTypeCount = (txt: string) => {
        const t = n(txt);
        let c = 0;
        if (/tenant create/.test(t)) c++;
        if (/tenant delete/.test(t)) c++;
        if (/tenant activate/.test(t)) c++;
        if (/tenant deactivate/.test(t)) c++;
        if (/subscription upgrade/.test(t)) c++;
        if (/subscription update/.test(t)) c++;
        return c;
      };

      const combos = Array.from(document.querySelectorAll('div.MuiSelect-select[role="combobox"], [role="combobox"], select'))
        .filter(c => (c as HTMLElement).offsetWidth > 0) as HTMLElement[];

      // STRATEGY 1 (most reliable): find the combo whose FIELD LABEL is
      //   "LIFECYCLE PLUGIN TYPE" / "PLUGIN TYPE". The dialog has several
      //   dropdowns (Type, Platform/VM, Frequency); only this one is the type.
      const labelOf = (el: HTMLElement): string => {
        // aria-labelledby → resolve referenced label text.
        const ref = el.getAttribute('aria-labelledby');
        if (ref) {
          const txt = ref.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ');
          if (txt.trim()) return n(txt);
        }
        // Walk up to the MUI form-control wrapper and read its InputLabel.
        let w: HTMLElement | null = el;
        for (let i = 0; i < 5 && w; i++) {
          const lbl = w.querySelector('label, .MuiFormLabel-root, .MuiInputLabel-root');
          if (lbl && (lbl.textContent || '').trim()) return n(lbl.textContent || '');
          w = w.parentElement;
        }
        return '';
      };
      let typeCombo = combos.find(c => /plugin type|lifecycle plugin type|plugin\s*type|^type$/.test(labelOf(c)));

      // STRATEGY 2: a combo currently displaying exactly ONE plugin-type name.
      if (!typeCombo) {
        typeCombo = combos.find(c => {
          const txt = n(c.textContent || '');
          return distinctTypeCount(txt) === 1 && typeNames.some(tn => txt.includes(tn));
        });
      }
      if (!typeCombo) return false;

      document.querySelectorAll('[data-xmt-plugintype]').forEach(e => e.removeAttribute('data-xmt-plugintype'));
      typeCombo.setAttribute('data-xmt-plugintype', 'true');
      return true;
    }).catch(() => false);

    if (!marked) { this.log('  ⚠ Plugin type dropdown not found'); return false; }

    const dropdown = this.page.locator('[data-xmt-plugintype="true"]').first();

    // Already showing the wanted type? Only skip if it EXACTLY matches (strict)
    // — a loose contains wrongly kept "Tenant Create" for other types, causing
    // repeated Create uploads. Use normalized exact / same-two-words match.
    const cur = norm(((await dropdown.textContent().catch(() => '')) ?? '')).replace(/\//g, ' ').replace(/\s+/g, ' ');
    const wantedCmp = wanted.replace(/\//g, ' ').replace(/\s+/g, ' ');
    const sameTwoWords = cur.split(' ').slice(0, 2).join(' ') === wantedCmp.split(' ').slice(0, 2).join(' ');
    if (cur === wantedCmp || sameTwoWords) {
      this.log(`  Plugin type already "${cur}"`);
      await dropdown.evaluate(el => el.removeAttribute('data-xmt-plugintype')).catch(() => {});
      return true;
    }
    this.log(`  Changing plugin type from "${cur}" to "${wanted}"`);

    await dropdown.scrollIntoViewIfNeeded().catch(() => {});
    await dropdown.click({ force: true }).catch(() => {});
    await this.waitDomSettled(200, 500);

    const picked = await this.page.evaluate((want) => {
      const n = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
      const opts = Array.from(document.querySelectorAll('li[role="option"], [role="option"], .MuiMenu-list li, option'));
      let el = opts.find(o => n(o.textContent || '') === want) as HTMLElement | undefined;
      if (!el) el = opts.find(o => n(o.textContent || '').includes(want)) as HTMLElement | undefined;
      if (!el) el = opts.find(o => want.includes(n(o.textContent || '')) && n(o.textContent || '').length > 5) as HTMLElement | undefined;
      if (el) { el.click(); return el.textContent?.trim() || ''; }
      return '';
    }, wanted).catch(() => '');

    await this.page.locator('[data-xmt-plugintype="true"]').first()
      .evaluate(el => el.removeAttribute('data-xmt-plugintype')).catch(() => {});

    if (picked) {
      this.log(`  ✓ Plugin type selected: "${picked}"`);
      await this.waitDomSettled(200, 600);
      return true;
    }
    this.log(`  ⚠ Plugin type "${type}" option not found — closing dropdown`);
    await this.page.keyboard.press('Escape').catch(() => {});
    return false;
  }

  /**
   * Read the lifecycle tab labels (excluding "All"), in order. Scrolls the tab
   * strip to reveal tabs hidden behind the ">" arrow, then collects the actual
   * tab button texts from the DOM (not a hardcoded list).
   */
  private async getLifecycleTabLabels(): Promise<string[]> {
    // Reveal all tabs by clicking the ">" / next scroll arrow a few times.
    for (let i = 0; i < 6; i++) {
      const nextArrow = this.page.locator(
        'button[aria-label*="next"], button[aria-label*="Next"], button[aria-label*="scroll"], .MuiTabs-scrollButtons'
      ).last();
      if (await nextArrow.isVisible().catch(() => false) && await nextArrow.isEnabled().catch(() => false)) {
        await nextArrow.click({ force: true }).catch(() => {});
        await this.waitDomSettled(200, 500);
      } else {
        break;
      }
    }

    const labels = await this.page.evaluate(() => {
      // The exact UI tab labels (divs). Order matters.
      const KNOWN = [
        'Tenant Create',
        'Tenant Delete / Unsubscribe',
        'Tenant Activate',
        'Tenant Deactivate',
        'Subscription Upgrade',
        'Subscription Update',
      ];
      // A tab exists if an element (the tab button's <span>, or a div) with
      // that EXACT text is present.
      const els = Array.from(document.querySelectorAll('button > span, div, span'));
      const present = (text: string) => els.some(d =>
        (d.textContent || '').trim() === text
      );
      return KNOWN.filter(k => present(k));
    }).catch(() => [] as string[]);

    // Fallback to the canonical 6 if DOM discovery found nothing (we'll click by
    // xpath per label and skip the ones that aren't visible).
    if (labels.length === 0) {
      return [
        'Tenant Create',
        'Tenant Delete / Unsubscribe',
        'Tenant Activate',
        'Tenant Deactivate',
        'Subscription Upgrade',
        'Subscription Update',
      ];
    }
    return labels;
  }

  /** Pick the plugin file from the map that best matches a tab label. */
  private matchPluginFile(label: string, pluginFiles: Record<string, string>): string {
    const norm = (s: string) => s.replace(/[^a-z]/gi, '').toLowerCase();
    const target = norm(label);
    // Exact normalized match first
    for (const [k, v] of Object.entries(pluginFiles)) {
      if (norm(k) === target && v) return v;
    }
    // Contains match
    for (const [k, v] of Object.entries(pluginFiles)) {
      if ((norm(k).includes(target) || target.includes(norm(k))) && v) return v;
    }
    // Fallback: any provided file (they're typically all the same zip)
    const first = Object.values(pluginFiles).find(v => v);
    return first ?? '';
  }

  /**
   * Click a lifecycle tab by its label. The tab is a div with exact text:
   *   //div[text()='Tenant Create']
   * Single click. Scrolls the ">" arrow to reveal off-screen tabs if needed.
   */
  /**
   * Return the Frame that actually contains the lifecycle tabs. The plugin
   * panel may render inside an iframe, in which case page.evaluate (top doc)
   * can't see the buttons. Falls back to the main frame.
   */
  private async getLifecycleFrame(): Promise<Frame> {
    for (const f of this.page.frames()) {
      const has = await f.evaluate(() => {
        return Array.from(document.querySelectorAll('button')).some(b => {
          const s = b.querySelector(':scope > span');
          return s && /^(tenant create|tenant delete|tenant activate|tenant deactivate|subscription upgrade|subscription update)/i
            .test((s.textContent || '').trim());
        });
      }).catch(() => false);
      if (has) return f;
    }
    return this.page.mainFrame();
  }

  private async clickLifecycleTab(label: string): Promise<void> {
    const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const want = norm(label);
    const frame = await this.getLifecycleFrame();

    // The tab is a <button> whose FIRST <span> text equals the label:
    //   <button><span>Tenant Create</span><span>11</span></button>
    // Use a Playwright locator (not DOM marking) so Playwright handles
    // visibility/scroll/actionability and gives a precise error if it fails.
    //
    // Strategy 1: a button that CONTAINS a span with the exact label text.
    //   button:has(span:text-is("Tenant Create"))
    // text-is matches the span exactly (the badge "11" is a SEPARATE span, so
    // the label span's text is just "Tenant Create").
    const esc = label.replace(/"/g, '\\"');
    const candidates: { name: string; loc: Locator }[] = [
      { name: 'button:has(span:text-is)', loc: frame.locator(`button:has(span:text-is("${esc}"))`) },
      { name: 'button:has-text', loc: frame.locator(`button:has-text("${esc}")`) },
      { name: 'getByRole button name', loc: frame.getByRole('button', { name: label }) },
      { name: 'span:text-is', loc: frame.locator(`span:text-is("${esc}")`) },
    ];

    let clicked = false;
    let usedStrategy = '';
    for (const c of candidates) {
      const count = await c.loc.count().catch(() => 0);
      this.log(`  [tab "${label}"] strategy ${c.name}: ${count} match(es)`);
      if (count === 0) continue;
      const target = c.loc.first();
      await target.scrollIntoViewIfNeeded().catch(() => {});
      try {
        await target.click({ timeout: 5000 });
        clicked = true; usedStrategy = c.name; break;
      } catch (e) {
        this.log(`    real click failed (${c.name}): ${String(e).slice(0, 80)}`);
      }
      try {
        await target.click({ force: true, timeout: 5000 });
        clicked = true; usedStrategy = c.name + ' (force)'; break;
      } catch (e) {
        this.log(`    force click failed (${c.name}): ${String(e).slice(0, 80)}`);
      }
      // DOM click as last resort for this candidate.
      const domOk = await target.evaluate((el) => {
        // Click the button ancestor if we matched a span.
        const btn = (el.tagName.toLowerCase() === 'button' ? el : el.closest('button')) as HTMLElement | null;
        (btn || (el as HTMLElement)).click();
        return true;
      }).catch(() => false);
      if (domOk) { clicked = true; usedStrategy = c.name + ' (dom)'; break; }
    }

    if (!clicked) {
      this.log(`⚠ Tab "${label}" could not be clicked by any strategy`);
      return;
    }

    // Tab selection is a client-side toggle — confirm the selected state via a
    // short condition poll instead of a fixed settle + 8s networkidle.
    const selected = await this.waitUntil(() => this.isLifecycleTabSelected(label), 3000, 150);
    this.log(selected
      ? `  ✓ Tab "${label}" selected (via ${usedStrategy})`
      : `  ⚠ Clicked "${label}" (via ${usedStrategy}) but selected-state not confirmed — continuing`);
  }

  /**
   * Check whether a lifecycle tab is currently selected. The selected pill is
   * highlighted (blue) — detect via aria-selected, a selected class, or the
   * blue background style on the tab's div/pill.
   */
  private async isLifecycleTabSelected(label: string): Promise<boolean> {
    const frame = await this.getLifecycleFrame();
    return await frame.evaluate((lbl) => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const want = n(lbl);
      // Find the tab BUTTON whose first <span> text equals the label.
      const buttons = Array.from(document.querySelectorAll('button'));
      const tabBtn = buttons.find(b => {
        const span = b.querySelector(':scope > span');
        return span && n(span.textContent || '') === want;
      }) as HTMLElement | undefined;
      if (!tabBtn) return false;

      // Selected vs not-selected is decided ONLY by the button's own class:
      //   selected   → "bg-gradient-to-r from-[#0078d4] to-[#00a9e0] text-white shadow"
      //   unselected → "border border-slate-300 text-slate-600 ..."
      // Check the button itself (NOT ancestors — ancestors can hold unrelated
      // gradients and cause false positives).
      const cls = (tabBtn.className || '').toString().toLowerCase();
      if (tabBtn.getAttribute('aria-selected') === 'true') return true;
      if (/bg-gradient|from-\[#|to-\[#/.test(cls)) return true;
      if (cls.includes('text-white') && !cls.includes('text-slate')) return true;

      // Style fallback: gradient background image or blue background.
      const bgImg = getComputedStyle(tabBtn).backgroundImage || '';
      if (/gradient/i.test(bgImg)) return true;
      const bg = getComputedStyle(tabBtn).backgroundColor || '';
      const m = bg.match(/rgba?\(([^)]+)\)/);
      if (m) {
        const [r, g, b] = m[1].split(',').map(s => parseInt(s.trim()));
        if (b > 150 && b > r + 30 && b > g + 20) return true; // blue dominant
      }
      return false;
    }, label).catch(() => false);
  }

  /**
   * Click the "Upload Plugin" button (top-right, has an icon + text, so match
   * by contains — NOT exact text()). Waits for it to be clickable.
   */
  private async clickUploadPlugin(): Promise<void> {
    const btn = this.page.locator(
      'button:has-text("Upload Plugin"), xpath=//button[contains(normalize-space(.),"Upload Plugin")]'
    ).first();

    // One click attempt (real → force → DOM) that returns immediately.
    const clickOnce = async (): Promise<void> => {
      if (await btn.isVisible().catch(() => false)) {
        await btn.scrollIntoViewIfNeeded().catch(() => {});
        if (await btn.click({ timeout: 3000 }).then(() => true).catch(() => false)) return;
        if (await btn.click({ force: true, timeout: 3000 }).then(() => true).catch(() => false)) return;
      }
      await this.page.evaluate(() => {
        const b = Array.from(document.querySelectorAll('button'))
          .find(x => /upload plugin/i.test(x.textContent || '') && (x as HTMLElement).offsetWidth > 0);
        (b as HTMLButtonElement | undefined)?.click();
      }).catch(() => {});
    };

    // Wait (fast poll) for the button to be clickable, click the MOMENT it is,
    // then VERIFY the dialog opened — RETRY the click a few times if it didn't.
    // This removes the delay (acts immediately) and self-heals a missed click.
    for (let attempt = 1; attempt <= 4; attempt++) {
      // Wait up to 10s for the button to be visible+enabled (resolves instantly
      // once ready — no fixed delay).
      const ready = await this.waitUntil(async () =>
        (await btn.isVisible().catch(() => false)) && (await btn.isEnabled().catch(() => false)),
        10000, 100);
      if (!ready && attempt === 1) {
        // Button not found by locator — try DOM click straight away.
        this.log('  Upload Plugin button not clickable via locator — trying DOM click');
      }
      await clickOnce();

      // Did the Upload Plugin dialog open? (checks the form markers — fast)
      const opened = await this.waitUntil(async () => this.isUploadPluginDialogOpen(), 4000, 200);
      if (opened) {
        this.log(`  ✓ Clicked Upload Plugin (dialog opened, attempt ${attempt})`);
        return;
      }
      this.log(`  ⚠ Upload Plugin dialog did not open (attempt ${attempt}/4) — retrying`);
      await this.waitDomSettled(200, 600);
    }
    this.log('  ⚠ Upload Plugin dialog never opened after 4 attempts');
  }

  /** Click the "Add" button in the plugin upload dialog. */
  private async clickPluginAddButton(): Promise<void> {
    // The drawer's "ADD" button — a contained primary button with exact text
    // "Add"/"ADD" (next to CANCEL). Match exact text to avoid other "Add"
    // buttons (like "Add New Cloud Account"). Wait for it to be enabled.
    const addBtn = this.page.locator(
      'button:text-is("ADD"), button:text-is("Add"), ' +
      'button.MuiButton-contained:has-text("Add")'
    ).first();
    const start = Date.now();
    while (Date.now() - start < 30000) {
      const visible = await addBtn.isVisible().catch(() => false);
      const enabled = visible ? await addBtn.isEnabled().catch(() => false) : false;
      if (visible && enabled) {
        await addBtn.scrollIntoViewIfNeeded().catch(() => {});
        await addBtn.click({ force: true });
        await this.waitDomSettled(300, 800);
        await this.page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
        this.log('  ✓ Clicked ADD — plugin added');
        return;
      }
      if (visible && !enabled) this.log('  ADD present but disabled — waiting (needs file upload)');
      await this.waitDomSettled(200, 600);
    }
    this.log('  ⚠ Plugin ADD button never became ready');
  }

  async createSnapshot(snapshotName: string): Promise<void> {
    this.log(`Creating snapshot "${snapshotName}"`);
    await this.waitDomSettled(300, 800);

    // 1. Fill the snapshot name field. This is REQUIRED — if it can't be filled
    //    (and verified), STOP so the log stays in sync with the stuck UI instead
    //    of falsely advancing to the next step.
    if (snapshotName) {
      const filled = await this.fillSnapshotNameField(snapshotName);
      if (!filled) {
        throw new Error('[XmtFlowPage] Snapshot name could not be entered — stopping (UI still on Snapshot page)');
      }
      // Double-check the Snapshot name field holds a non-empty value before
      // clicking Create. Check the SNAPSHOT field specifically (not any input).
      const snapVal = await this.page.evaluate(() => {
        const i = Array.from(document.querySelectorAll('input'))
          .find(x => /snapshot name/i.test(x.getAttribute('placeholder') || '')) as HTMLInputElement | undefined;
        return i ? (i.value || '').trim() : '__nofield__';
      }).catch(() => '');
      this.log(`  Snapshot name field value before Create: "${snapVal}"`);
      if (snapVal === '' ) {
        throw new Error('[XmtFlowPage] Snapshot name field is empty before Create — stopping (UI still on Snapshot page)');
      }
    }

    // 2. Click the "Create Snapshot" button (NOT Proceed — that comes after
    //    success). The button is DISABLED until a valid name is present, so if
    //    it never enables, the name wasn't accepted — STOP (don't advance).
    const createBtn = this.page.locator(
      'button:has-text("Create Snapshot"), button:has-text("Create snapshot"), button:has-text("Create")'
    ).first();
    const start = Date.now();
    let clicked = false;
    while (Date.now() - start < 120000) {
      const visible = await createBtn.isVisible().catch(() => false);
      const enabled = visible ? await createBtn.isEnabled().catch(() => false) : false;
      if (visible && enabled) {
        await createBtn.scrollIntoViewIfNeeded().catch(() => {});
        await createBtn.click({ force: true });
        this.log('✓ Create Snapshot clicked');
        clicked = true;
        break;
      }
      await this.waitDomSettled(400, 3000);
    }
    if (!clicked) {
      throw new Error('[XmtFlowPage] "Create Snapshot" never became clickable (name likely not accepted) — stopping (UI still on Snapshot page)');
    }

    await this.waitDomSettled(200, 500);

    // 2b. A "Confirmation" popup appears ("Are you sure you want to create a
    //     snapshot?") — click "Yes" to confirm.
    const yesBtn = this.page.locator('button:has-text("Yes")').last();
    try {
      await yesBtn.waitFor({ state: 'visible', timeout: 10000 });
      this.log('Confirmation popup — clicking Yes');
      await yesBtn.click({ force: true });
      await this.waitDomSettled(200, 500);
    } catch {
      this.log('No confirmation popup appeared (or already confirmed)');
    }

    await this.page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    await this.waitDomSettled(300, 800);

    // 3. Wait for snapshot creation to SUCCEED (async, can take minutes).
    //    Keep the browser alive throughout. If it never succeeds, STOP so the
    //    log doesn't advance past a UI that's still on the Snapshot page.
    const ok = await this.waitForSnapshotSuccess(10 * 60 * 1000);
    if (!ok) {
      throw new Error('[XmtFlowPage] Snapshot creation did not succeed — stopping (UI still on Snapshot page)');
    }

    // 4. Click Proceed to navigate to the next page
    this.log('Snapshot created — clicking Proceed to continue');
    await this.clickProceedWhenReady(120000);
  }

  /**
   * Wait until snapshot creation succeeds. Detects success via a success message
   * ("snapshot created" / "success" / "completed"), the node-5 status showing
   * Completed, or a Proceed button becoming enabled. Polls every 5s.
   */
  private async waitForSnapshotSuccess(maxWaitMs: number): Promise<boolean> {
    this.log(`Waiting for snapshot creation to succeed (up to ${Math.round(maxWaitMs / 60000)} min)`);
    const start = Date.now();
    while (Date.now() - start < maxWaitMs) {
      await this.waitDomSettled(500, 5000);

      const state = await this.page.evaluate(() => {
        const body = document.body.innerText.toLowerCase();
        const success = body.includes('snapshot created')
          || body.includes('snapshot creation successful')
          || body.includes('successfully created')
          || body.includes('snapshot is ready');
        const node5 = document.querySelector('[data-id="node-5"]')?.textContent?.toLowerCase() || '';
        const node5Completed = node5.includes('completed');
        const inProgress = body.includes('creating snapshot')
          || body.includes('in progress')
          || body.includes('processing');
        // A Proceed button that is enabled signals we can move on
        const proceedEnabled = Array.from(document.querySelectorAll('button'))
          .some(b => /proceed|next/i.test(b.textContent || '') && !(b as HTMLButtonElement).disabled
            && (b as HTMLElement).offsetWidth > 0);
        return { success, node5Completed, inProgress, proceedEnabled };
      });

      if (state.success || state.node5Completed) {
        this.log('✓ Snapshot creation succeeded');
        await this.waitDomSettled(200, 500);
        return true;
      }
      if (state.proceedEnabled && !state.inProgress) {
        this.log('✓ Proceed enabled and not in progress — snapshot likely done');
        return true;
      }
      this.log('  ...snapshot creation in progress, waiting');
    }
    this.log('⚠ Snapshot creation success wait timed out');
    return false;
  }

  /**
   * Fill the snapshot name field. Tries placeholder match first, then label match.
   */
  private async fillSnapshotNameField(snapshotName: string): Promise<boolean> {
    await this.waitDomSettled(200, 500);
    // The Snapshot name input has maxlength="15" — truncate so the value is not
    // silently cut off (which would break the later success verification).
    snapshotName = (snapshotName || '').slice(0, 15);

    // WAIT for the "Snapshot name" input to RENDER first. On a fresh profile the
    // Snapshot page opens with only a search box; the VM Snapshot Details form
    // (with the name input) loads a moment later. Poll up to 30s.
    const nameLoc = this.page.locator('input[placeholder*="Snapshot name" i], input[placeholder*="snapshot" i]').first();
    const start = Date.now();
    while (Date.now() - start < 30000) {
      if (await nameLoc.isVisible().catch(() => false)) break;
      await this.waitDomSettled(300, 1500);
    }
    if (!(await nameLoc.isVisible().catch(() => false))) {
      this.log('  ⚠ Snapshot name input did not render within 30s');
    }

    // DIAGNOSTIC: dump every visible text input + its label/placeholder so we
    // target the RIGHT snapshot-name field (the old "*name*" placeholder match
    // wrongly hit a search box and reported success without filling the form).
    const dump = await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
      const labelOf = (el: HTMLElement): string => {
        const ref = el.getAttribute('aria-labelledby') || el.getAttribute('aria-label');
        if (ref) {
          const byId = ref.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ').trim();
          if (byId) return byId;
          return ref;
        }
        let w: HTMLElement | null = el;
        for (let i = 0; i < 5 && w; i++) {
          const lbl = w.querySelector('label, .MuiFormLabel-root, .MuiInputLabel-root');
          if (lbl && (lbl.textContent || '').trim()) return (lbl.textContent || '').trim();
          w = w.parentElement;
        }
        return '';
      };
      return Array.from(document.querySelectorAll('input'))
        .filter(i => (i as HTMLElement).offsetWidth > 0 && !(i as HTMLInputElement).disabled)
        .map((i, idx) => ({
          idx,
          type: i.getAttribute('type') || 'text',
          ph: i.getAttribute('placeholder') || '',
          label: labelOf(i as HTMLElement),
          val: n((i as HTMLInputElement).value).slice(0, 24),
        }));
    }).catch(() => [] as any[]);
    this.log('  ── SNAPSHOT INPUTS ──');
    dump.forEach((d: any) => this.log(`    in[${d.idx}] type=${d.type} ph="${d.ph}" label="${d.label}" val="${d.val}"`));

    const isSearch = (ph: string, label: string) =>
      /search/i.test(ph) || /search/i.test(label);

    // 1. Prefer an input whose LABEL or PLACEHOLDER mentions "snapshot"
    //    (exclude search boxes). Fill + VERIFY the value actually stuck.
    const marked = await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const labelOf = (el: HTMLElement): string => {
        let w: HTMLElement | null = el;
        for (let i = 0; i < 5 && w; i++) {
          const lbl = w.querySelector('label, .MuiFormLabel-root, .MuiInputLabel-root');
          if (lbl && (lbl.textContent || '').trim()) return n(lbl.textContent || '');
          w = w.parentElement;
        }
        return n(el.getAttribute('aria-label') || '');
      };
      const inputs = Array.from(document.querySelectorAll('input'))
        .filter(i => (i as HTMLElement).offsetWidth > 0 && !(i as HTMLInputElement).disabled
          && (i.getAttribute('type') || 'text') !== 'checkbox') as HTMLInputElement[];
      const target = inputs.find(i => {
        const ph = n(i.getAttribute('placeholder') || '');
        const lb = labelOf(i);
        if (/search/.test(ph) || /search/.test(lb)) return false;
        return /snapshot/.test(ph) || /snapshot/.test(lb);
      });
      if (!target) return false;
      document.querySelectorAll('[data-xmt-snapname]').forEach(e => e.removeAttribute('data-xmt-snapname'));
      target.setAttribute('data-xmt-snapname', 'true');
      return true;
    }).catch(() => false);

    if (marked) {
      const field = this.page.locator('[data-xmt-snapname="true"]').first();
      await this.reactFill(field, snapshotName);
      // Verify THIS specific field (not "any input") so we don't mis-detect and
      // then run the fallback, which would clear/overwrite a good value.
      const fieldVal = await field.evaluate(el => (el as HTMLInputElement).value).catch(() => '');
      await field.evaluate(el => el.removeAttribute('data-xmt-snapname')).catch(() => {});
      this.log(`  snapshot field value after fill: "${fieldVal}"`);
      // The input SANITIZES what it accepts (strips "_", lowercases), so
      // "XMT_Snapshot" becomes "xmtsnapshot". Require the FULL sanitized name to
      // be present — NOT a truncated prefix/suffix like "napshot".
      const sanitize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
      const wantSan = sanitize(snapshotName);
      const wantCapped = wantSan.slice(0, 15);
      const gotSan = sanitize(fieldVal);
      // Accept exact, maxlength-capped, OR prefix-aligned (the field may cap the
      // value at its own maxlength). Any of these means the name is entered —
      // do NOT run the fallback (which would type the name a SECOND time).
      const accepted = !!fieldVal && gotSan.length > 0 && (
        gotSan === wantSan || gotSan === wantCapped ||
        wantSan.startsWith(gotSan) || gotSan.startsWith(wantSan)
      );
      if (accepted) {
        this.log(`✓ Snapshot name filled (field="${fieldVal}")`);
        return true;
      }
      this.log(`  ⚠ Snapshot field holds "${fieldVal}" (expected sanitized "${wantSan}") — trying fallback`);
    }

    // 2. Fallback: first VISIBLE, enabled, NON-SEARCH text input. Fill + verify.
    for (const d of dump) {
      if (isSearch(d.ph, d.label)) continue;
      if (d.type !== 'text' && d.type !== '') continue;
      const inp = this.page.locator('input').nth(d.idx);
      if (!(await inp.isVisible().catch(() => false))) continue;
      await this.reactFill(inp, snapshotName);
      if (await this.verifyInputHasValue(snapshotName)) {
        this.log(`✓ Snapshot name filled (input #${d.idx}, non-search)`);
        return true;
      }
    }

    this.log('⚠ No snapshot name input could be filled');
    return false;
  }

  /** True if any visible input currently holds the given value. */
  private async verifyInputHasValue(value: string): Promise<boolean> {
    await this.waitDomSettled(150, 300);
    return await this.page.evaluate((v) =>
      Array.from(document.querySelectorAll('input')).some(i => (i as HTMLInputElement).value === v),
      value
    ).catch(() => false);
  }

  /**
   * React-aware input fill. React controlled inputs ignore a plain value set
   * (the component re-renders back to its state). Typing key-by-key fires the
   * native input events React listens to. We clear, focus, type, then verify;
   * if the value didn't stick we use the native value-setter + input event.
   */
  private async reactFill(input: Locator, value: string): Promise<void> {
    // The expected result AFTER the field's own sanitization (lowercase,
    // strip non-alphanumerics) — this is what we compare against, since the
    // input rejects uppercase/underscores (e.g. "XMT_Snapshot" → "xmtsnapshot").
    const expected = value.toLowerCase().replace(/[^a-z0-9]/g, '');
    const sanitize = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    // The field enforces maxlength=15 AFTER its own sanitization, so the value
    // that can actually "stick" is the sanitized name truncated to 15 chars.
    const expectedCapped = expected.slice(0, 15);
    const matches = (fieldVal: string) => {
      const g = sanitize(fieldVal);
      if (g.length === 0) return false;
      // Exact or maxlength-capped match.
      if (g === expected || g === expectedCapped) return true;
      // The field may cap at its own maxlength (e.g. 15) which can differ from
      // our slice. Accept when the field value IS the leading portion of the
      // expected name AND it's at least 15 chars (hit the field's own cap) —
      // i.e. the full typable name was entered and the field truncated it.
      if (expected.startsWith(g) && g.length >= 15) return true;
      return false;
    };

    // Accept the field value as "good enough" when it is non-empty AND its
    // sanitized form lines up with the expected sanitized name in EITHER
    // direction (prefix match covers the field's own maxlength truncation).
    // This stops needless re-typing when the field legitimately sanitized the
    // value to a shorter/cased form.
    const acceptable = (fieldVal: string) => {
      if (matches(fieldVal)) return true;
      const g = sanitize(fieldVal);
      if (g.length === 0) return false;
      return expected.startsWith(g) || g.startsWith(expected);
    };

    // If the field is ALREADY populated acceptably, do nothing (prevents the
    // "typed multiple times" symptom when a prior step/path already filled it).
    const preVal0 = await input.evaluate(el => (el as HTMLInputElement).value).catch(() => '');
    if (acceptable(preVal0)) {
      this.log(`    ✓ reactFill already populated ("${preVal0}") — not typing`);
      return;
    }

    // Type the value ONCE. Only retry if the field is still EMPTY afterward
    // (a genuine failed entry) — NOT merely because the sanitized value differs.
    for (let attempt = 0; attempt < 3; attempt++) {
      await input.scrollIntoViewIfNeeded().catch(() => {});
      await input.click({ force: true }).catch(() => {});

      // FULLY clear the field first (select-all + Backspace), and confirm empty
      // BEFORE typing — otherwise the first keystrokes race with the selection
      // and get dropped (the "napshot" bug: leading chars lost).
      await input.press('Control+a').catch(() => {});
      await input.press('Backspace').catch(() => {});
      await this.waitDomSettled(100, 200);

      // Type SLOWLY, character by character, so the sanitizing React input
      // registers every keystroke.
      await input.pressSequentially(value, { delay: 120 }).catch(() => {});
      await this.waitDomSettled(200, 500);

      const current = await input.evaluate(el => (el as HTMLInputElement).value).catch(() => '');
      this.log(`    reactFill attempt ${attempt + 1}: field="${current}" (want sanitized "${expected}"${expectedCapped !== expected ? ` or capped "${expectedCapped}"` : ''})`);

      // Accept any non-empty, aligned value — don't retype for cosmetic diffs.
      if (acceptable(current)) {
        this.log(`    ✓ reactFill accepted "${current}"`);
        return;
      }
      // Retry ONLY if the field ended up EMPTY (keystrokes dropped). If it's
      // non-empty but misaligned, fall through to the native setter instead of
      // re-typing (which produced the repeated-entry symptom).
      if ((current || '').trim() !== '') break;
    }

    // Final fallback: native value setter (sets raw; React re-sanitizes on the
    // input event). Used when typing left the field empty or misaligned.
    await input.evaluate((el, v) => {
      const inp = el as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(inp, v);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    }, value).catch(() => {});
    await this.waitDomSettled(150, 400);
    const final = await input.evaluate(el => (el as HTMLInputElement).value).catch(() => '');
    this.log(`    reactFill final (native setter): field="${final}"`);
  }

  /** Robustly set an input's value (fill with pressSequentially fallback). */
  private async setInputValue(input: Locator, value: string): Promise<void> {
    await input.scrollIntoViewIfNeeded().catch(() => {});
    await input.click({ force: true }).catch(() => {});
    await input.fill('').catch(() => {});
    await input.fill(value).catch(async () => {
      await input.pressSequentially(value, { delay: 40 }).catch(() => {});
    });
    await this.waitDomSettled(150, 400);
  }

  /**
   * Returns true if a snapshot has already been created on the Snapshot page
   * (so we skip re-creating it). Detects an existing snapshot row / success
   * state, or a disabled "Create Snapshot" button.
   */
  async isSnapshotAlreadyCreated(): Promise<boolean> {
    await this.waitDomSettled(300, 800);

    // STRONGEST signal: the Create Snapshot node (node-5) already shows
    // "Completed" in the flow diagram ⇒ snapshot was created in a prior run.
    // In that case the Snapshot page shows the created-snapshot LIST (just a
    // search box) with NO "Snapshot name" input — so trying to create again
    // would fail. Treat node-5 completed as "already created".
    const node5Completed = await this.page.evaluate(() => {
      const t = (document.querySelector('[data-id="node-5"]')?.textContent || '').toLowerCase();
      // Status badge text is glued to the label; match "completed" as substring
      // but exclude "yet to"/"not started"/"in progress" false states.
      if (/yet to|not started|not-started|in progress/.test(t)) return false;
      return t.includes('completed');
    }).catch(() => false);
    if (node5Completed) {
      this.log('Snapshot already created: true (node-5 Completed)');
      return true;
    }

    const info = await this.page.evaluate(() => {
      // IMPORTANT: do NOT scan the whole body — the flow diagram (always
      // mounted) shows node statuses like "...Completed", which would falsely
      // match. Check ONLY concrete snapshot-page signals.

      // (a) The Snapshot NAME input is still EMPTY and present ⇒ NOT created yet.
      const nameInput = Array.from(document.querySelectorAll('input'))
        .find(i => /snapshot name/i.test(i.getAttribute('placeholder') || '')) as HTMLInputElement | undefined;
      const nameInputEmptyPresent = !!nameInput && (nameInput.value || '').trim() === '';

      // (b) An explicit success toast/message on THIS page.
      const successText = /snapshot (created|creation successful)|successfully created snapshot|snapshot is ready/i
        .test(document.body.innerText || '');

      // (c) A created-snapshot ROW: the VM Snapshot Details table shows a row
      //     with a snapshot entry whose status is Available/Ready (NOT the
      //     empty "create" row). Look for a table row containing a status chip.
      let hasCreatedRow = false;
      const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
      for (const r of rows) {
        const t = (r.textContent || '').toLowerCase();
        // Skip header rows and the create row (has the name input / "node name").
        if (r.querySelector('input')) continue;
        if (/node name|source vm/.test(t)) continue;
        if (/\b(available|ready)\b/.test(t) && /snap/.test(t)) { hasCreatedRow = true; break; }
      }

      return { nameInputEmptyPresent, successText, hasCreatedRow };
    }).catch(() => ({ nameInputEmptyPresent: false, successText: false, hasCreatedRow: false }));

    // Created ONLY if there's an explicit success/row AND the empty name input
    // is not sitting there waiting. Empty name input present ⇒ definitely NOT
    // created (this was the stuck case the log skipped past).
    const done = (info.successText || info.hasCreatedRow) && !info.nameInputEmptyPresent;
    this.log(`Snapshot already created: ${done} (successText:${info.successText} createdRow:${info.hasCreatedRow} emptyNameInput:${info.nameInputEmptyPresent})`);
    return done;
  }

  // ─── Step 12: SaaSBox ─────────────────────────────────────────────────────────

  /**
   * Configure the SaaSBox: name, version, application port, application context,
   * then deploy. Deploy is an async operation, so we wait for it to complete.
   */
  /**
   * Ensure the SaaSBox configuration FORM is open (not the flow diagram).
   * Detects the form by its field labels / headings. If still on the diagram,
   * reopens node-7 up to `maxReopens` times. Returns true when the form is open.
   */
  private async ensureSaasBoxFormOpen(maxReopens: number = 3): Promise<boolean> {
    for (let attempt = 0; attempt <= maxReopens; attempt++) {
      await this.waitDomSettled(200, 500);
      const open = await this.page.evaluate(() => {
        const body = document.body.innerText;
        // React Flow keeps the diagram mounted, so DON'T use "!onDiagram".
        // The SaaSBox form is identified by its own field labels/headings.
        return /saasbox name/i.test(body)
          || /application port/i.test(body)
          || /application context/i.test(body)
          || (/saasbox/i.test(body) && (/deploy/i.test(body) || /version/i.test(body)));
      }).catch(() => false);

      if (open) {
        if (attempt > 0) this.log('✓ SaaSBox form open after reopen');
        return true;
      }

      this.log(`SaaSBox form not open (attempt ${attempt + 1}/${maxReopens + 1})`);
      if (attempt < maxReopens) {
        await this.returnToFlowDiagram(30000);
        await this.waitDomSettled(200, 500);
        await this.clickFlowNodeSetup('node-7', 'SaaSBox');
        await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
        await this.waitDomSettled(300, 800);
      }
    }
    return false;
  }

  async configureSaasBox(cfg: {
    name: string;
    version: string;
    port: string;
    context: string;
  }): Promise<void> {
    this.log(`Configuring SaaSBox — name:"${cfg.name}" version:"${cfg.version}" port:"${cfg.port}" context:"${cfg.context}"`);
    await this.waitDomSettled(300, 800);

    // GUARD: make sure the SaaSBox FORM is actually open before filling anything.
    // If we're still on the flow diagram (node didn't open), do NOT fill — that
    // would type into the global search box. Retry opening node-7 up to 3 times.
    const formReady = await this.ensureSaasBoxFormOpen(3);
    if (!formReady) {
      throw new Error('[XmtFlowPage] SaaSBox form did not open — aborting to avoid typing into the global search box');
    }

    // SaaSBox name
    if (cfg.name) {
      const nameFilled = await this.tryFillByPlaceholderOrLabel(
        ['input[placeholder*="SaaSBox"], input[placeholder*="Box Name"]'],
        'SaaSBox Name',
        cfg.name
      );
      if (!nameFilled) this.log('⚠ SaaSBox name field not found');
    }

    // Version (often a dropdown defaulting to "default")
    if (cfg.version && cfg.version.toLowerCase() !== 'default') {
      await this.selectDropdownByValue(cfg.version).catch(() => {});
    }

    // Application Port
    if (cfg.port) {
      await this.tryFillByPlaceholderOrLabel(
        ['input[placeholder*="Port"], input[placeholder*="port"]'],
        'Application Port',
        cfg.port
      );
    }

    // Application Context
    if (cfg.context) {
      await this.tryFillByPlaceholderOrLabel(
        ['input[placeholder*="Context"], input[placeholder*="context"]'],
        'Application Context',
        cfg.context
      );
    }

    // Deploy / Proceed
    const deployBtn = this.page.locator(
      'button:has-text("Deploy"), button:has-text("Create SaaSBox"), button:has-text("Proceed"), button:has-text("Next")'
    ).last();
    const start = Date.now();
    while (Date.now() - start < 120000) {
      const visible = await deployBtn.isVisible().catch(() => false);
      const enabled = visible ? await deployBtn.isEnabled().catch(() => false) : false;
      if (visible && enabled) {
        await deployBtn.scrollIntoViewIfNeeded().catch(() => {});
        await deployBtn.click({ force: true });
        this.log('✓ SaaSBox deploy/proceed clicked');
        break;
      }
      await this.waitDomSettled(400, 3000);
    }
    await this.page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    await this.waitDomSettled(300, 800);

    // Deploy runs async — wait for completion. Keep browser alive.
    await this.waitForNodeCompletedOrDiagram('node-7', 15 * 60 * 1000);
  }

  /**
   * Try to fill an input by a list of CSS selectors (placeholders); if none
   * visible, fall back to a label-based fill. Returns true if filled.
   */
  /**
   * Fill the Script "Description" box ONLY. The description control is a large
   * multi-line box (textarea OR a contenteditable div) with placeholder
   * "Description" — NOT the "Script Name" input. We target it specifically and
   * NEVER fall back to a generic input (which previously put the description
   * into the Script Name field).
   */
  private async fillScriptDescription(value: string): Promise<void> {
    this.log(`Filling Script Description = "${value}"`);
    // Confirm the Add/Edit Script dialog is still open before filling.
    const dialogOpen = await this.page.evaluate(() =>
      /add script|edit script|script name|upload file/i.test(document.body.innerText || '')
    ).catch(() => false);
    if (!dialogOpen) {
      this.log('  ⚠ Script dialog is not open — cannot fill Description');
      return;
    }

    // DIAGNOSTIC: dump all candidate description fields so we can target the
    // right one. Shows textareas, inputs (ph/label), and contenteditables.
    const fieldDump = await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
      const out: string[] = [];
      Array.from(document.querySelectorAll('textarea')).forEach((t, i) => {
        if ((t as HTMLElement).offsetWidth > 0)
          out.push(`textarea[${i}] ph="${t.getAttribute('placeholder') || ''}" val="${n((t as HTMLTextAreaElement).value).slice(0, 20)}"`);
      });
      Array.from(document.querySelectorAll('input')).forEach((t, i) => {
        if ((t as HTMLElement).offsetWidth > 0)
          out.push(`input[${i}] ph="${t.getAttribute('placeholder') || ''}" val="${n((t as HTMLInputElement).value).slice(0, 20)}"`);
      });
      Array.from(document.querySelectorAll('[contenteditable="true"], [role="textbox"]')).forEach((t, i) => {
        if ((t as HTMLElement).offsetWidth > 0)
          out.push(`editable[${i}] dph="${t.getAttribute('data-placeholder') || ''}" aria="${t.getAttribute('aria-label') || ''}" text="${n(t.textContent || '').slice(0, 20)}"`);
      });
      return out;
    }).catch(() => [] as string[]);
    this.log('  ── SCRIPT DIALOG FIELDS ──');
    fieldDump.forEach(l => this.log('     ' + l));
    this.log('  ── END FIELDS ──');

    const marked = await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const visibleTAs = Array.from(document.querySelectorAll('textarea'))
        .filter(t => (t as HTMLElement).offsetWidth > 0) as HTMLTextAreaElement[];

      // PREFER TEXTAREAS (the Description box is a textarea). This avoids
      // clicking a contenteditable/div that sits near the Type dropdown, which
      // was accidentally opening the Script Type dropdown.
      // Candidate 1: textarea whose placeholder mentions "description".
      let target: HTMLElement | undefined = visibleTAs
        .find(t => /description/i.test(t.getAttribute('placeholder') || ''));

      // Candidate 2: textarea whose NEARBY label text is "Description".
      if (!target) {
        target = visibleTAs.find(t => {
          let p: HTMLElement | null = t;
          for (let i = 0; i < 4 && p; i++) {
            if (/description/i.test(p.textContent || '')
              || /description/i.test(p.getAttribute('aria-label') || '')) return true;
            const prev = p.previousElementSibling;
            if (prev && /description/i.test(prev.textContent || '')) return true;
            p = p.parentElement;
          }
          return false;
        });
      }

      // Candidate 3: the FIRST empty textarea (Description starts empty).
      if (!target) target = visibleTAs.find(t => !t.value) || visibleTAs[0];

      // Candidate 4 (LAST resort): a contenteditable with a Description hint —
      // only if there is NO textarea at all.
      if (!target && visibleTAs.length === 0) {
        target = Array.from(document.querySelectorAll('[contenteditable="true"], [role="textbox"]'))
          .find(e => {
            const ph = n(e.getAttribute('data-placeholder') || e.getAttribute('aria-label') || '');
            return ph.includes('description');
          }) as HTMLElement | undefined;
      }

      if (!target) return false;
      document.querySelectorAll('[data-xmt-desc]').forEach(e => e.removeAttribute('data-xmt-desc'));
      target.setAttribute('data-xmt-desc', 'true');
      return true;
    }).catch(() => false);

    if (!marked) {
      this.log('⚠ Script Description box not found — skipping (NOT writing to Script Name)');
      return;
    }

    const field = this.page.locator('[data-xmt-desc="true"]').first();
    await field.scrollIntoViewIfNeeded().catch(() => {});
    const tag = await field.evaluate(el => el.tagName.toLowerCase()).catch(() => '');
    if (tag === 'textarea' || tag === 'input') {
      await field.fill('').catch(() => {});
      await field.fill(value).catch(async () => { await field.pressSequentially(value, { delay: 20 }); });
    } else {
      // contenteditable
      await field.click({ force: true }).catch(() => {});
      await field.evaluate((el, v) => {
        (el as HTMLElement).textContent = '';
        (el as HTMLElement).focus();
      }, value).catch(() => {});
      await field.pressSequentially(value, { delay: 20 }).catch(() => {});
      await field.evaluate((el) => {
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }).catch(() => {});
    }
    await field.evaluate(el => el.removeAttribute('data-xmt-desc')).catch(() => {});
    await this.waitDomSettled(150, 400);
    this.log('✓ Script Description filled');
  }

  private async tryFillByPlaceholderOrLabel(selectors: string[], label: string, value: string): Promise<boolean> {
    // 1. Placeholder/CSS selectors
    for (const sel of selectors) {
      const input = this.page.locator(sel).first();
      if (await input.isVisible().catch(() => false)) {
        await this.setInputValue(input, value);
        this.log(`✓ Filled "${label}" = "${value}" (placeholder)`);
        return true;
      }
    }

    // 2. MUI-style: label text sits in the same field container as the input.
    //    Find an input whose associated label/text matches the wanted label
    //    (ignoring case, spaces, asterisks).
    const filled = await this.fillByNearbyLabel(label, value);
    if (filled) {
      this.log(`✓ Filled "${label}" = "${value}" (nearby label)`);
      return true;
    }

    // 3. Original strict label resolver
    await this.fillFieldByLabel(label, value);
    const ok = await this.page.evaluate((val) =>
      Array.from(document.querySelectorAll('input, textarea')).some(i => (i as HTMLInputElement).value === val),
      value
    ).catch(() => false);
    if (ok) {
      this.log(`✓ Filled "${label}" = "${value}" (label resolver)`);
      return true;
    }

    this.log(`⚠ Could not fill "${label}"`);
    return false;
  }

  /**
   * Fill an input by matching label text anywhere in the input's field
   * container (MUI form controls, floating labels, labels above inputs).
   * Matching ignores case, spaces, underscores and asterisks.
   */
  private async fillByNearbyLabel(label: string, value: string): Promise<boolean> {
    const marked = await this.page.evaluate(({ wantedLabel }) => {
      const norm = (s: string) => s.replace(/[\s_*]+/g, '').toLowerCase();
      const want = norm(wantedLabel);

      const inputs = Array.from(document.querySelectorAll('input, textarea')) as HTMLInputElement[];
      for (const inp of inputs) {
        if (inp.offsetWidth === 0 || inp.disabled) continue;

        // NEVER match the global search box (top of page). Skip search-type
        // inputs and any input whose placeholder/attributes say "search".
        const ph = (inp.getAttribute('placeholder') || '').toLowerCase();
        const nm = (inp.getAttribute('name') || '').toLowerCase();
        const tp = (inp.getAttribute('type') || '').toLowerCase();
        if (tp === 'search' || ph.includes('search') || nm.includes('search')) continue;

        // Gather candidate label text: aria-label, placeholder, nearby labels.
        const texts: string[] = [];
        if (inp.getAttribute('aria-label')) texts.push(inp.getAttribute('aria-label') as string);
        if (inp.placeholder) texts.push(inp.placeholder);

        // Walk up a few ancestors and collect label/legend/span text.
        let el: HTMLElement | null = inp.parentElement;
        for (let i = 0; i < 4 && el; i++) {
          const labels = el.querySelectorAll('label, legend, span, p');
          labels.forEach(l => {
            const t = (l.textContent || '').trim();
            if (t && t.length < 60) texts.push(t);
          });
          el = el.parentElement;
        }

        if (texts.some(t => norm(t).includes(want) || want.includes(norm(t)))) {
          document.querySelectorAll('[data-fill-target]').forEach(e => e.removeAttribute('data-fill-target'));
          inp.setAttribute('data-fill-target', 'true');
          return true;
        }
      }
      return false;
    }, { wantedLabel: label }).catch(() => false);

    if (!marked) return false;

    const target = this.page.locator('[data-fill-target="true"]').first();
    await this.setInputValue(target, value);
    await target.evaluate(el => el.removeAttribute('data-fill-target')).catch(() => {});
    return true;
  }

  /** Select an MUI dropdown option by its visible text value. */
  private async selectDropdownByValue(value: string): Promise<void> {
    const dropdown = this.page.locator('div.MuiSelect-select, [class*="MuiSelect-select"]').first();
    if (await dropdown.isVisible().catch(() => false)) {
      await dropdown.click({ force: true });
      await this.waitDomSettled(200, 500);
      const option = this.page.locator(`li[role="option"]:has-text("${value}"), [role="option"]:has-text("${value}")`).first();
      if (await option.isVisible().catch(() => false)) {
        await option.click();
        await this.waitDomSettled(200, 500);
      } else {
        await this.page.keyboard.press('Escape').catch(() => {});
      }
    }
  }

  /**
   * Wait for an async node operation to complete: either the given node shows
   * "Completed" on the flow diagram, or the flow diagram reappears with the node
   * no longer in progress. Polls every 5s. Keeps the browser alive.
   */
  private async waitForNodeCompletedOrDiagram(nodeDataId: string, maxWaitMs: number): Promise<void> {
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

  // ─── Step 13: Stream & UBB ───────────────────────────────────────────────────

  /**
   * Configure a Stream on the Stream & UBB page, in this exact order:
   *   1. Enter the Stream Name (the "Stream Name" input in the table row)
   *   2. (optional) Select the Frequency from its dropdown (e.g. "05 Minutes")
   *   3. Click the "+" icon in the ACTIONS column to add the stream
   *   4. Select the stream TYPE given in the flow sheet
   *      (KB Stream / Custom Stream / AI Stream)
   */
  async configureStreamUbb(cfg: {
    displayName: string;
    frequency: string;
    streamType: string;
    fieldType?: string;
    fieldName?: string;
    fieldDisplayName?: string;
    ruleName?: string;
    ruleFrequency?: string;
    ruleAggregation?: string;
    ruleUnitField?: string;
    ruleUsageReduction?: string;
    ruleCumulativeQuantize?: string;
    notificationName?: string;
    notificationThreshold?: string;
    notificationCondition?: string;
    notificationUnitField?: string;
    meteringName?: string;
    meteringType?: string;
    meteringChargeModel?: string;
    meteringStart?: string;
    meteringEnd?: string;
    meteringPrice?: string;
    invoiceDisplayName?: string;
    monitoringScript?: string;
  }): Promise<void> {
    // Keep the field/rule/notification/metering config available to the creators.
    this.streamCfg = cfg;
    this.log(`Configuring Stream & UBB — name:"${cfg.displayName}" freq:"${cfg.frequency}" type:"${cfg.streamType}"`);
    await this.waitDomSettled(300, 800);

    // Frequency default detection (used each attempt).
    const freqNorm = (cfg.frequency || '').toLowerCase().replace(/\s+/g, '');
    const isDefault = !cfg.frequency || freqNorm === '05minutes' || freqNorm === '5min'
      || freqNorm === '5minutes' || freqNorm === '5';

    let streamName = cfg.displayName;

    // PRIORITY: if ANY existing stream row still has a column showing
    // "Configure" (not fully "Manage"), work on THAT stream — complete its
    // pending columns. This handles the case where the target stream is fully
    // done but another stream was left partially configured.
    const pendingStream = await this.findStreamWithPendingColumn();
    if (pendingStream) {
      this.log(`✓ Found stream "${pendingStream}" with pending Configure column(s) — completing it`);
      this.streamCfg.displayName = pendingStream;
      await this.configureStreamColumn(pendingStream, 'FIELDS');
      await this.configureStreamColumn(pendingStream, 'RULES');
      await this.configureStreamColumn(pendingStream, 'NOTIFICATION');
      await this.configureStreamColumn(pendingStream, 'METERING');
      await this.configureStreamColumn(pendingStream, 'MONITORING');
      this.log(`✓ Pending stream "${pendingStream}" columns configured`);
      return;
    }

    // REUSE: if a stream with this name already exists (and all are done), DO
    // NOT create a new one — just configure any of its remaining columns.
    if (await this.streamRowExists(streamName)) {
      this.log(`✓ Stream "${streamName}" already exists — reusing it (skip creation)`);
      this.streamCfg.displayName = streamName;
      await this.configureStreamColumn(streamName, 'FIELDS');
      await this.configureStreamColumn(streamName, 'RULES');
      await this.configureStreamColumn(streamName, 'NOTIFICATION');
      await this.configureStreamColumn(streamName, 'METERING');
      await this.configureStreamColumn(streamName, 'MONITORING');
      this.log('✓ Existing stream columns configured');
      return;
    }

    // Create the stream, retrying with an incremented name if "already exists".
    // IMPORTANT: the duplicate-name error is only raised AFTER the stream is
    // actually submitted — i.e. after selecting the TYPE in the modal (NOT
    // right after clicking "+", which only opens the type modal). So the full
    // create sequence (name → "+" → type) must be inside the retry loop and the
    // duplicate check must run AFTER the type is chosen.
    let created = false;
    for (let attempt = 0; attempt < 5; attempt++) {
      this.log(`  Creating stream "${streamName}" (attempt ${attempt + 1})`);

      // 1. Stream Name
      if (streamName) await this.fillStreamName(streamName);

      // 2. Frequency (only if non-default)
      if (!isDefault) {
        await this.selectStreamFrequency(cfg.frequency).catch((e) =>
          this.log(`  ⚠ Frequency select skipped (${e}) — keeping default`));
      }

      // 3. Click the "+" in ACTIONS → opens the stream TYPE modal.
      await this.clickStreamAddAction();
      await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await this.waitDomSettled(300, 800);

      // 4. Select the stream TYPE (KB / Custom / AI). This SUBMITS the stream.
      if (cfg.streamType) {
        await this.selectStreamType(cfg.streamType);
      }
      await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await this.waitDomSettled(300, 800);

      // 5. NOW check for an "already exists" / duplicate name error (it only
      //    appears after submit). If duplicate → +1 and retry the whole create.
      const duplicate = await this.isStreamNameDuplicateError(streamName)
        || await this.hasDuplicateNameError();
      if (duplicate) {
        // Regenerate the stream name with a NEW RANDOM NUMBER and retry.
        const next = this.uniqueName(cfg.displayName || streamName, 40, true);
        this.log(`  ⚠ Stream name "${streamName}" already exists — retrying as "${next}"`);
        streamName = next;
        // Dismiss any open modal/error so the next attempt starts clean.
        await this.dismissStreamTypeModal();
        await this.waitDomSettled(200, 500);
        continue;
      }

      // 6. Confirm the stream row was actually created: FIELDS Configure must
      //    become ready. If it does, we're done; if not (and no duplicate), it
      //    may still be settling — treat as created and let the wait below
      //    verify.
      const readyNow = await this.waitForStreamConfigureReady(streamName, 'FIELDS', 20000);
      if (readyNow) {
        created = true;
        break;
      }
      // Not ready and no duplicate detected — re-check duplicate once more after
      // a longer settle (some builds show the error late).
      const lateDup = await this.hasDuplicateNameError();
      if (lateDup) {
        const next = this.uniqueName(cfg.displayName || streamName, 40, true);
        this.log(`  ⚠ (late) Stream name "${streamName}" already exists — retrying as "${next}"`);
        streamName = next;
        await this.dismissStreamTypeModal();
        await this.waitDomSettled(200, 500);
        continue;
      }
      // No duplicate, not ready yet — accept and let the final wait confirm.
      created = true;
      break;
    }

    // Use the actually-created name for the rest of the flow.
    cfg.displayName = streamName;
    this.streamCfg.displayName = streamName;
    if (!created) this.log('⚠ Could not create a uniquely-named stream after retries');

    // The FIELDS "Configure" link on the created row becomes CLICKABLE only
    // after creation finishes — WAIT for it before proceeding.
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await this.waitDomSettled(300, 800);
    const ready = await this.waitForStreamConfigureReady(cfg.displayName, 'FIELDS', 60000);
    if (!ready) {
      this.log('⚠ FIELDS Configure never became ready — stream may not have been created');
    }

    this.log('✓ Stream added — configuring Fields, Rules, Notification, Metering, Monitoring');

    // Configure each column in order via its "Configure" link. Each column's
    // Configure becomes enabled after the previous is done:
    //   FIELDS → RULES → NOTIFICATION → METERING → MONITORING
    await this.configureStreamColumn(cfg.displayName, 'FIELDS');
    await this.configureStreamColumn(cfg.displayName, 'RULES');
    await this.configureStreamColumn(cfg.displayName, 'NOTIFICATION');
    await this.configureStreamColumn(cfg.displayName, 'METERING');
    await this.configureStreamColumn(cfg.displayName, 'MONITORING');

    this.log('✓ Stream Fields, Rules, Notification, Metering & Monitoring configured');
  }

  /**
   * Returns true if a Stream config dialog/panel for the given column is open.
   * Detected by a MUI dialog/modal being present AND column-specific markers,
   * so we never try to fill the stream TABLE (which would type into the wrong
   * row). Polls briefly to allow the dialog to render.
   */
  private async isStreamConfigDialogOpen(columnHeader: string): Promise<boolean> {
    for (let i = 0; i < 6; i++) {
      const open = await this.page.evaluate((col) => {
        const body = document.body.innerText.toLowerCase();
        const c = col.toLowerCase();
        // The config panels open as DRAWERS with a heading like "Manage Rules",
        // "Add Custom Stream Fields", etc. Detect by the panel heading first.
        const headings = ['manage rules', 'add custom stream fields', 'manage notifications',
          'manage notification', 'metering component', 'metering components', 'manage monitoring',
          'add monitoring', 'manage fields'];
        const hasHeading = headings.some(h => body.includes(h));

        let marker = false;
        if (c.includes('field')) marker = body.includes('add custom stream fields');
        else if (c.includes('rule')) marker = body.includes('manage rules') || body.includes('define a rule to quantize');
        else if (c.includes('notification')) marker = body.includes('threshold limit') || body.includes('manage notification');
        else if (c.includes('metering')) marker = body.includes('metering component') || body.includes('charge model');
        else if (c.includes('monitoring')) marker = body.includes('add monitoring') || body.includes('upload') && body.includes('browse');
        return marker || hasHeading;
      }, columnHeader).catch(() => false);
      if (open) return true;
      await this.waitDomSettled(300, 1000);
    }
    return false;
  }

  /**
   * Returns true if a stream with the given name already exists as a CREATED
   * row in the stream table (i.e. a data row showing the name and Configure/
   * Manage action links — NOT the empty "Stream Name" input row).
   */
  /**
   * Find the DISPLAY NAME of a created stream row that still has at least one
   * column showing "Configure" (not all "Manage"). Returns '' if none.
   * Prefers the FIRST such stream (top of the table).
   */
  private async findStreamWithPendingColumn(): Promise<string> {
    await this.waitDomSettled(300, 800);
    const name = await this.page.evaluate(() => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
      for (const r of rows) {
        // Skip the empty "add stream" input row and header rows.
        if (r.querySelector('input[placeholder*="stream name" i]')) continue;
        const t = norm(r.textContent || '');
        if (!t) continue;
        // A data row has Configure/Manage actions. Pending = has "configure".
        const hasConfigure = Array.from(r.querySelectorAll('a, button, span'))
          .some(e => e.children.length === 0 && norm(e.textContent || '').includes('configure')
            && !norm(e.textContent || '').includes('yet to configure')); // exclude status text
        if (!hasConfigure) continue;

        // Extract the DISPLAY NAME = first non-empty cell text that isn't a
        // control/status word.
        const cells = Array.from(r.querySelectorAll('td, [role="cell"], [role="gridcell"]'));
        for (const c of cells) {
          const ct = (c.textContent || '').trim();
          if (ct && ct.length > 1 && ct.length < 60
            && !/configure|manage|^na$|minutes?$/i.test(ct)) {
            return ct;
          }
        }
      }
      return '';
    }).catch(() => '');
    if (name) this.log(`Stream with pending Configure: "${name}"`);
    return name;
  }

  private async streamRowExists(streamName: string): Promise<boolean> {
    if (!streamName) return false;
    await this.waitDomSettled(300, 800);
    const exists = await this.page.evaluate((name) => {
      const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
      const want = norm(name);
      const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
      return rows.some(r => {
        const t = norm(r.textContent || '');
        // Must contain the exact name, NOT be the empty new-stream input row,
        // and have at least one Configure/Manage action (a created row).
        const isInputRow = !!r.querySelector('input[placeholder]');
        const hasActions = t.includes('configure') || t.includes('manage') || t.includes('na');
        return t.includes(want) && !isInputRow && hasActions;
      });
    }, streamName).catch(() => false);
    this.log(`Stream "${streamName}" exists as a row: ${exists}`);
    return exists;
  }

  /**
   * Returns true if a column in the created stream's row already shows "Manage"
   * (i.e. it has been configured). When a column is done, its "Configure" link
   * changes to "Manage" (e.g. "Manage(1)"). Such columns must be SKIPPED.
   */
  private async isStreamColumnDone(streamName: string, columnHeader: string): Promise<boolean> {
    await this.waitDomSettled(200, 500);
    return await this.page.evaluate(({ col, name }) => {
      const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
      const bare = (s: string) => s.replace(/[^a-z]/g, '');
      const wantBare = bare(norm(col));

      const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
      const dataRow = rows.find(r => {
        const t = norm(r.textContent || '');
        return name && t.includes(norm(name)) && !r.querySelector('input[placeholder]');
      });
      if (!dataRow) return false;

      const cells = Array.from(dataRow.querySelectorAll('td, [role="cell"], [role="gridcell"]'));
      const headerCells = Array.from(document.querySelectorAll('th, [role="columnheader"]'));
      const headerIdx = headerCells.findIndex(h => {
        const hn = bare(norm(h.textContent || ''));
        return hn === wantBare || hn.startsWith(wantBare);
      });

      if (headerIdx >= 0 && headerIdx < cells.length) {
        const txt = norm(cells[headerIdx].textContent || '');
        // Only trust the cell if it actually holds an action word.
        if (txt.includes('manage') || txt.includes('configure')) {
          return txt.includes('manage') && !txt.includes('configure');
        }
      }
      // If the header-indexed cell wasn't conclusive, we do NOT guess by
      // Configure-only ordering (that mis-indexed earlier). Treat as NOT done
      // so the caller attempts to configure (idempotent — it re-checks).
      return false;
    }, { col: columnHeader, name: streamName }).catch(() => false);
  }

  /**
   * Wait until a given column's "Configure" link is present AND clickable on the
   * created stream's data row. After creating a stream, the FIELDS Configure
   * link (and later each column's) only becomes enabled once the previous step
   * finishes. Polls every 2s up to timeoutMs. Returns true when ready.
   */
  private async waitForStreamConfigureReady(streamName: string, columnHeader: string, timeoutMs: number): Promise<boolean> {
    this.log(`Waiting for "${columnHeader}" Configure to be ready for "${streamName}"`);
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const ready = await this.page.evaluate(({ col, name }) => {
        const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
        // Strip all non-alpha chars (removes ⓘ icons, symbols) for header matching
        const bare = (s: string) => s.replace(/[^a-z]/g, '');
        const wantCol = norm(col);
        const wantBare = bare(wantCol);

        // Find the created stream's data row (has the display name, not the
        // empty "Stream Name" input row).
        const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
        const dataRow = rows.find(r => {
          const t = norm(r.textContent || '');
          return name && t.includes(norm(name)) && !r.querySelector('input[placeholder]');
        });
        if (!dataRow) return false;

        // Locate the ACTION cell for this column by HEADER-INDEX alignment
        const cells = Array.from(dataRow.querySelectorAll('td, [role="cell"], [role="gridcell"]'));
        const headerCells = Array.from(document.querySelectorAll('th, [role="columnheader"]'));
        const headerIdx = headerCells.findIndex(h => {
          const hn = norm(h.textContent || '');
          return bare(hn) === wantBare || bare(hn).startsWith(wantBare);
        });

        let cell: Element | undefined;
        if (headerIdx >= 0 && headerIdx < cells.length) cell = cells[headerIdx];
        if (!cell) return false;

        // The Configure link inside THIS column's cell.
        const target = Array.from(cell.querySelectorAll('a, button, span'))
          .find(e => norm(e.textContent || '').includes('configure') && e.children.length === 0) as HTMLElement | undefined;
        if (!target) {
          // Already "Manage" in this cell ⇒ considered ready/done (don't block).
          return norm(cell.textContent || '').includes('manage');
        }
        const style = getComputedStyle(target);
        const cursorOk = style.cursor === 'pointer';
        const notDisabled = !(target as HTMLButtonElement).disabled
          && !target.classList.contains('Mui-disabled')
          && style.cursor !== 'not-allowed'
          && parseFloat(style.opacity || '1') > 0.5;
        return cursorOk && notDisabled;
      }, { col: columnHeader, name: streamName }).catch(() => false);

      if (ready) {
        this.log(`✓ "${columnHeader}" Configure is ready`);
        return true;
      }
      await this.waitDomSettled(400, 2000);
    }
    this.log(`⚠ "${columnHeader}" Configure not ready within ${Math.round(timeoutMs / 1000)}s`);
    return false;
  }

  /**
   * Click the "Configure" link in a given column (FIELDS / RULES / NOTIFICATION
   * / METERING / MONITORING) of the created stream row, opening its config
   * dialog. The created row is identified by its DISPLAY NAME; we locate the
   * column by its header index and click the "Configure" link in that cell.
   */
  private async configureStreamColumn(streamName: string, columnHeader: string): Promise<void> {
    // SKIP if this column already shows "Manage" (already configured). We only
    // click columns that still show "Configure".
    if (await this.isStreamColumnDone(streamName, columnHeader)) {
      this.log(`✓ "${columnHeader}" already shows Manage — skipping`);
      return;
    }

    // Ensure this column's Configure link is ready before clicking it.
    await this.waitForStreamConfigureReady(streamName, columnHeader, 60000);
    this.log(`Opening "${columnHeader}" Configure for stream "${streamName}"`);
    await this.waitDomSettled(200, 500);

    // Find and click the correct "Configure" link by column header + row.
    const clicked = await this.page.evaluate(({ col, name }) => {
      const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
      const bare = (s: string) => s.replace(/[^a-z]/g, '');
      const wantCol = norm(col);
      const wantBare = bare(wantCol);

      const headerCells = Array.from(document.querySelectorAll('th, [role="columnheader"]'));
      let colIndex = headerCells.findIndex(h => {
        const hn = bare(norm(h.textContent || ''));
        return hn === wantBare || hn.startsWith(wantBare);
      });

      // Find the data row for this stream (the one showing its display name,
      // NOT the empty "Stream Name" input row).
      const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
      const dataRow = rows.find(r => {
        const t = norm(r.textContent || '');
        return name && t.includes(norm(name)) && !r.querySelector('input[placeholder]');
      }) || rows.find(r => (r.textContent || '').includes('Configure'));
      if (!dataRow) return 'no-row';

      const cells = Array.from(dataRow.querySelectorAll('td, [role="cell"], [role="gridcell"]'));

      // The Configure link text may include an emoji prefix ("🛠️ Configure"),
      // so match CONTAINS "configure" on a leaf element.
      const isConfigure = (e: Element) =>
        norm(e.textContent || '').includes('configure') && e.children.length === 0;

      const findConfigure = (root: Element | undefined) => {
        if (!root) return null;
        const links = Array.from(root.querySelectorAll('a, button, span, div')).filter(isConfigure);
        return links[0] as HTMLElement | undefined;
      };

      // Click the Configure link in THIS column's cell, located by HEADER-INDEX
      // alignment (colIndex). Do NOT fall back to Configure-only ordering — that
      // mis-indexed once FIELDS/RULES switched to "Manage" (the exact bug that
      // left NOTIFICATION/METERING/MONITORING unconfigured).
      let cell: Element | undefined;
      if (colIndex >= 0 && colIndex < cells.length) cell = cells[colIndex];
      let link = findConfigure(cell);
      if (!link) return 'no-configure';

      link.setAttribute('data-xmt-configure', 'true');
      return 'ok';
    }, { col: columnHeader, name: streamName }).catch(() => 'error');

    if (clicked !== 'ok') {
      this.log(`  ⚠ Could not find "${columnHeader}" Configure link (${clicked})`);
      // DIAGNOSTIC: dump header texts + data-row cell texts so we can see the
      // header↔cell alignment when a column can't be located.
      const dump = await this.page.evaluate(({ name }) => {
        const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
        const headers = Array.from(document.querySelectorAll('th, [role="columnheader"]'))
          .map(h => norm(h.textContent || '').slice(0, 20));
        const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
        const n = (s: string) => norm(s).toLowerCase();
        const dataRow = rows.find(r => n(r.textContent || '').includes(n(name)) && !r.querySelector('input[placeholder]'));
        const cells = dataRow
          ? Array.from(dataRow.querySelectorAll('td, [role="cell"], [role="gridcell"]')).map(c => norm(c.textContent || '').slice(0, 20))
          : [];
        return { headers, cells };
      }, { name: streamName }).catch(() => ({ headers: [], cells: [] }));
      this.log(`    headers=[${dump.headers.join(' | ')}]`);
      this.log(`    cells  =[${dump.cells.join(' | ')}]`);
      return;
    }

    const link = this.page.locator('[data-xmt-configure="true"]').first();
    await link.scrollIntoViewIfNeeded().catch(() => {});
    await link.click({ force: true }).catch(() => {});
    await link.evaluate(el => el.removeAttribute('data-xmt-configure')).catch(() => {});
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await this.waitDomSettled(300, 800);

    // VERIFY the config dialog actually OPENED before filling anything. If it
    // didn't open, the stream table is still showing — filling now would type
    // into the wrong row (the empty "Stream Name" input). Abort in that case.
    const dialogOpen = await this.isStreamConfigDialogOpen(columnHeader);
    if (!dialogOpen) {
      this.log(`  ⚠ "${columnHeader}" dialog did NOT open — skipping to avoid wrong-field entry`);
      return;
    }
    this.log(`  ✓ Opened "${columnHeader}" configuration dialog`);

    // After opening, create the entry for this column. The exact form fields
    // are handled by the dedicated builders once their layout is known.
    if (/fields/i.test(columnHeader)) {
      await this.createStreamField();
    } else if (/rules/i.test(columnHeader)) {
      await this.createStreamRule();
    } else if (/notification/i.test(columnHeader)) {
      await this.createStreamNotification();
    } else if (/metering/i.test(columnHeader)) {
      this.meteringFilled = false;
      await this.createStreamMetering();
      // Do NOT close the metering drawer if the NAME/slab weren't filled —
      // closing would discard the data. Leave it open for inspection.
      if (!this.meteringFilled) {
        this.log('  ⚠ Metering not filled — leaving drawer OPEN (not closing)');
        return;
      }
    } else if (/monitoring/i.test(columnHeader)) {
      await this.createStreamMonitoring();
    }

    // Close the config drawer to return to the STREAM TABLE (not flow diagram).
    await this.closeStreamSubDrawer(columnHeader);

    // SAFETY: closing a sub-drawer must NOT close the whole Stream & UBB panel.
    // If the stream table is gone (panel accidentally closed), reopen the
    // Stream node so the remaining columns (e.g. MONITORING) can still run.
    if (!(await this.isStreamTableVisible())) {
      this.log(`  ⚠ Stream table not visible after closing "${columnHeader}" — reopening Stream node`);
      await this.reopenStreamPanel();
    }
  }

  /** True if the Stream & UBB table (with Configure/Manage links) is visible. */
  private async isStreamTableVisible(): Promise<boolean> {
    return await this.page.evaluate(() => {
      const b = (document.body.innerText || '').toLowerCase();
      // The stream table shows the column headers and Configure/Manage links.
      const hasCols = b.includes('fields') && b.includes('metering') && b.includes('monitoring');
      const hasAction = b.includes('configure') || b.includes('manage');
      const hasStreamUi = b.includes('stream name') || b.includes('stream & ubb') || b.includes('custom stream');
      return (hasCols && hasAction) || hasStreamUi;
    }).catch(() => false);
  }

  /** Reopen the Stream & UBB (node-12) panel after an accidental close. */
  private async reopenStreamPanel(): Promise<void> {
    await this.returnToFlowDiagram(20000).catch(() => {});
    await this.waitDomSettled(200, 500);
    await this.clickFlowNodeSetup('node-12', 'Stream & UBB').catch(() => {});
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await this.waitDomSettled(300, 800);
  }

  /**
   * Close a stream sub-config drawer (Fields/Rules/Notification/Metering/
   * Monitoring) and return to the stream TABLE. Clicks the drawer's X/Close
   * (top-right red "×"), or Escape, then waits for the stream table (the row
   * with Configure/Manage links) to be visible again.
   */
  private async closeStreamSubDrawer(columnHeader: string): Promise<void> {
    this.log(`  Closing "${columnHeader}" drawer`);

    // Markers that indicate a sub-drawer is still OPEN (its heading/content).
    const drawerOpen = async () => this.page.evaluate(() => {
      const b = document.body.innerText.toLowerCase();
      return b.includes('manage rules') || b.includes('define a rule to quantize')
        || b.includes('add custom stream fields')
        || b.includes('manage notification') || b.includes('threshold limit')
        || b.includes('metering component') || b.includes('charge model')
        || b.includes('add monitoring');
    }).catch(() => false);

    for (let attempt = 0; attempt < 5; attempt++) {
      if (!(await drawerOpen())) { this.log('  ✓ Drawer closed — back on stream table'); return; }

      // Click the SUB-DRAWER's close "X" — but ONLY the X that belongs to the
      // sub-config drawer, NEVER the main Stream & UBB panel's X (which would
      // close the whole stream section). We identify the sub-drawer CONTAINER
      // by its heading text (e.g. "Manage Rules", "Metering Component", "Add
      // Monitoring") and click the X inside THAT container only.
      const clicked = await this.page.evaluate(() => {
        const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
        // Heading markers that uniquely identify each sub-drawer.
        const subMarkers = [
          'manage rules', 'define a rule to quantize', 'add custom stream fields',
          'manage notification', 'threshold limit', 'metering component',
          'charge model', 'add monitoring', 'manage metering',
        ];
        // Find the element that contains a sub-drawer heading.
        const headingEl = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6,p,span,div'))
          .find(e => {
            const t = n(e.textContent || '');
            return subMarkers.some(m => t === m || t.startsWith(m)) && t.length < 60;
          });
        if (!headingEl) return 'no-heading';

        // Walk UP to the sub-drawer CONTAINER: the MUI Dialog/Drawer/Modal
        // paper that wraps this heading. This container is NOT the main panel.
        let container: HTMLElement | null = headingEl as HTMLElement;
        for (let i = 0; i < 8 && container; i++) {
          const cls = (container.className || '').toString();
          if (/MuiDialog-paper|MuiDrawer-paper|MuiModal-root|MuiDialog-container/.test(cls)) break;
          container = container.parentElement;
        }
        if (!container) container = headingEl.parentElement as HTMLElement;

        // Within the container, the close X is an icon button (X svg path) OR a
        // button with aria-label close. Pick the one in the container only.
        const btns = Array.from(container.querySelectorAll('button')) as HTMLButtonElement[];
        const xBtn = btns.find(b => {
          const p = b.querySelector('svg path');
          const d = p?.getAttribute('d') || '';
          return d.includes('M19 6.41') || d.includes('6.41 5 12 10.59') || d.includes('M6 18L18 6');
        });
        const target = xBtn
          || btns.find(b => (b.getAttribute('aria-label') || '').toLowerCase().includes('close'));
        if (target) { target.click(); return 'ok'; }
        return 'no-x-in-container';
      }).catch(() => 'error');

      this.log(`    sub-drawer close attempt: ${clicked}`);
      if (clicked !== 'ok') {
        // Do NOT press Escape blindly — on some builds Escape closes the whole
        // stream panel. Instead click the backdrop of the sub-drawer if any.
        const backdropClicked = await this.page.evaluate(() => {
          const bd = document.querySelector('.MuiBackdrop-root');
          if (bd) { (bd as HTMLElement).click(); return true; }
          return false;
        }).catch(() => false);
        if (!backdropClicked) {
          await this.page.keyboard.press('Escape').catch(() => {});
        }
      }
      await this.waitDomSettled(400, 2000);
    }
    this.log('  ⚠ Could not confirm drawer closed — continuing');
  }

  /**
   * Create a FIELD inside the Fields configuration dialog. Clicks an add/create
   * control and fills the field form. (Field details come from the sheet once
   * the form layout is confirmed.)
   */
  private async createStreamField(): Promise<void> {
    const fType = this.streamCfg.fieldType || 'Integer';
    const fName = this.streamCfg.fieldName || '';
    const fDisplay = this.streamCfg.fieldDisplayName || '';
    this.log(`  Creating stream field — type:"${fType}" name:"${fName}" display:"${fDisplay}"`);
    await this.waitDomSettled(300, 800);

    // Data Type dropdown (MUI Select, default "Integer"). Only change if needed.
    if (fType && fType.toLowerCase() !== 'integer') {
      const typeDd = this.page.locator('div.MuiSelect-select[role="combobox"], [role="combobox"]').first();
      if (await typeDd.isVisible().catch(() => false)) {
        await typeDd.click({ force: true }).catch(() => {});
        await this.waitDomSettled(200, 500);
        const opt = this.page.locator(`li[role="option"]:has-text("${fType}"), [role="option"]:has-text("${fType}")`).first();
        if (await opt.isVisible().catch(() => false)) { await opt.click().catch(() => {}); }
        else await this.page.keyboard.press('Escape').catch(() => {});
        await this.waitDomSettled(200, 500);
      }
    }

    // The FIELDS form is a right-side DRAWER ("Add Custom Stream Fields") with
    // columns DATA TYPE | NAME | DISPLAY NAME | ACTIONS. It is NOT a role=dialog.
    // Anchor on the panel heading, take the text inputs AFTER the DATA TYPE
    // dropdown (excluding the stream-table "Stream Name" input).
    const marked = await this.page.evaluate(() => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();

      // Find the panel that contains the "Add Custom Stream Fields" heading.
      const headingEl = Array.from(document.querySelectorAll('div, span, p, h1, h2, h3, h4'))
        .find(e => norm(e.textContent || '').includes('add custom stream fields')) as HTMLElement | undefined;

      // Panel = a reasonably-sized ancestor of the heading; fallback = document.
      let panel: HTMLElement | Document = document;
      if (headingEl) {
        let el: HTMLElement | null = headingEl;
        for (let i = 0; i < 6 && el; i++) {
          if (el.querySelectorAll('input').length >= 2) { panel = el; break; }
          el = el.parentElement;
        }
      }

      const root: ParentNode = panel as ParentNode;
      const inputs = Array.from(root.querySelectorAll('input'))
        .filter(i => {
          const el = i as HTMLInputElement;
          const ph = (el.getAttribute('placeholder') || '').toLowerCase();
          const type = (el.getAttribute('type') || 'text').toLowerCase();
          const hidden = el.getAttribute('aria-hidden') === 'true';
          return el.offsetWidth > 0 && !el.disabled && !hidden
            && (type === 'text' || type === '')
            && !ph.includes('stream name') && !ph.includes('search');
        }) as HTMLInputElement[];

      if (inputs.length === 0) return 0;
      inputs.forEach(e => e.removeAttribute('data-xmt-field'));
      // NAME is the first text input, DISPLAY NAME the second.
      if (inputs[0]) inputs[0].setAttribute('data-xmt-field', 'name');
      if (inputs[1]) inputs[1].setAttribute('data-xmt-field', 'display');
      return inputs.length;
    }).catch(() => 0);
    this.log(`  (field inputs found in panel: ${marked})`);

    if (fName && marked >= 1) {
      await this.setInputValue(this.page.locator('[data-xmt-field="name"]').first(), fName);
      this.log(`  ✓ Field Name = "${fName}"`);
    }
    if (fDisplay && marked >= 2) {
      await this.setInputValue(this.page.locator('[data-xmt-field="display"]').first(), fDisplay);
      this.log(`  ✓ Field Display Name = "${fDisplay}"`);
    }
    await this.page.evaluate(() =>
      document.querySelectorAll('[data-xmt-field]').forEach(e => e.removeAttribute('data-xmt-field'))
    ).catch(() => {});

    // Only ONE field is needed, so DO NOT click the "+" (that adds an extra
    // empty row). Click SAVE directly after filling NAME + DISPLAY NAME.
    // (The "+" would only be used to add additional fields.)
    const saveBtn = this.page.locator('button:has-text("SAVE"), button:has-text("Save")').first();
    const start = Date.now();
    while (Date.now() - start < 20000) {
      const visible = await saveBtn.isVisible().catch(() => false);
      const enabled = visible ? await saveBtn.isEnabled().catch(() => false) : false;
      if (visible && enabled) {
        await saveBtn.scrollIntoViewIfNeeded().catch(() => {});
        await saveBtn.click({ force: true }).catch(() => {});
        await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
        await this.waitDomSettled(300, 800);
        this.log('  ✓ Clicked SAVE — field saved');
        return;
      }
      await this.waitDomSettled(300, 1500);
    }
    this.log('  ⚠ SAVE button not ready');
  }

  /**
   * Detect a "stream name already exists / duplicate" error after clicking "+".
   * Looks for common error phrases and MUI error-colored helper text.
   */
  private async isStreamNameDuplicateError(name: string): Promise<boolean> {
    await this.waitDomSettled(300, 800);
    return await this.page.evaluate((streamName) => {
      const body = document.body.innerText.toLowerCase();
      const phrases = [
        'already exists', 'already exist', 'already taken', 'duplicate',
        'name exists', 'stream name exists', 'must be unique', 'already in use',
      ];
      const hasPhrase = phrases.some(p => body.includes(p));
      // MUI error helper text (red) near an input.
      const hasError = !!document.querySelector('.Mui-error, .MuiFormHelperText-root.Mui-error, [class*="error"][class*="Helper"]');
      // Still shows the just-typed name in the stream-name INPUT (not yet added
      // to a row) — a sign the add was rejected.
      const nameStillInInput = Array.from(document.querySelectorAll('input'))
        .some(i => (i as HTMLInputElement).value === streamName);
      return hasPhrase || (hasError && nameStillInInput);
    }, name).catch(() => false);
  }

  /**
   * Increment a stream name's trailing number: "Custom Stream" → "Custom
   * Stream1" → "Custom Stream2"; "XMT1" → "XMT2".
   */
  private incrementStreamName(name: string): string {
    const m = name.match(/^(.*?)(\d+)\s*$/);
    if (m) return `${m[1]}${parseInt(m[2]) + 1}`;
    return `${name}1`;
  }

  /** Alias — increment any name's trailing number (+1). */
  private incrementName(name: string): string {
    return this.incrementStreamName(name);
  }

  /**
   * Detect a generic "already exists / duplicate / must be unique" error
   * anywhere on the page (field/rule/notification/metering name collisions).
   */
  private async hasDuplicateNameError(): Promise<boolean> {
    await this.waitDomSettled(200, 600);
    return await this.page.evaluate(() => {
      const b = document.body.innerText.toLowerCase();
      const phrases = [
        'already exists', 'already exist', 'already taken', 'duplicate',
        'name exists', 'must be unique', 'already in use', 'name is taken',
        'is already', 'exists already',
      ];
      return phrases.some(p => b.includes(p));
    }).catch(() => false);
  }

  /**
   * Return a locator for the Nth text input INSIDE the active config
   * dialog/drawer, EXCLUDING the stream-table "Stream Name" input. This
   * prevents Rule/Notification names from being typed into the stream row.
   * Returns null if not found.
   */
  private async panelTextInput(index: number): Promise<Locator | null> {
    const found = await this.page.evaluate((idx) => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();

      // ANCHOR on the open config drawer's heading. These drawers have a title
      // like "Manage Rules", "Add Custom Stream Fields", "Manage Notifications",
      // "Metering Components", "Add Monitoring".
      const headings = ['manage rules', 'add custom stream fields', 'manage notifications',
        'manage notification', 'metering components', 'metering component', 'add monitoring',
        'manage fields', 'manage monitoring'];
      const headingEl = Array.from(document.querySelectorAll('div, span, p, h1, h2, h3, h4, button'))
        .find(e => {
          const t = norm(e.textContent || '');
          return headings.some(h => t === h || t.startsWith(h + ' '));
        }) as HTMLElement | undefined;

      // Panel = ancestor of the heading that holds the form inputs.
      let panel: HTMLElement | Document = document;
      if (headingEl) {
        let el: HTMLElement | null = headingEl;
        for (let i = 0; i < 8 && el; i++) {
          if (el.querySelectorAll('input').length >= 1) { panel = el; break; }
          el = el.parentElement;
        }
      }

      const inStreamTableRow = (el: HTMLElement): boolean => {
        // Exclude ONLY the main stream TABLE row — identified by the empty
        // "Stream Name" placeholder input in the same row. Do NOT exclude on
        // "configure"/"manage" text, since the Rules/Notification drawer rows
        // also contain "Yet to Configure" etc.
        let p: HTMLElement | null = el;
        for (let i = 0; i < 6 && p; i++) {
          if (p.matches('tr, [role="row"]')) {
            const hasStreamNameInput = !!p.querySelector('input[placeholder="Stream Name" i], input[placeholder*="stream name" i]');
            if (hasStreamNameInput) return true;
          }
          p = p.parentElement;
        }
        return false;
      };

      const collect = (root: ParentNode) =>
        Array.from(root.querySelectorAll('input'))
          .filter(i => {
            const el = i as HTMLInputElement;
            const ph = (el.getAttribute('placeholder') || '').toLowerCase();
            const type = (el.getAttribute('type') || 'text').toLowerCase();
            const hidden = el.getAttribute('aria-hidden') === 'true';
            return el.offsetWidth > 0 && !el.disabled && !hidden
              && (type === 'text' || type === '')
              && !ph.includes('stream name') && !ph.includes('search')
              && !inStreamTableRow(el);
          }) as HTMLInputElement[];

      let inputs = collect(panel as ParentNode);
      // Fallback: if the heading-anchored panel yielded nothing, scan the whole
      // document — still excluding the stream-name input and stream-table rows.
      if (inputs.length === 0) inputs = collect(document);

      if (idx >= inputs.length) return false;
      document.querySelectorAll('[data-xmt-panel-input]').forEach(e => e.removeAttribute('data-xmt-panel-input'));
      inputs[idx].setAttribute('data-xmt-panel-input', String(idx));
      return true;
    }, index).catch(() => false);

    if (!found) return null;
    return this.page.locator(`[data-xmt-panel-input="${index}"]`).first();
  }

  /**
   * Click the circular "+" (AddCircle) icon button that adds a field/rule row
   * inside a Stream config dialog. Waits for it to be enabled (it's disabled
   * until the required inputs are filled).
   */
  private async clickStreamRowPlus(): Promise<void> {
    // The ACTIONS "+" is a GREEN success-colored IconButton (MuiIconButton-
    // colorSuccess). It becomes enabled after required inputs are filled.
    // Find it via the DOM (mark it) so we click the exact green add button in
    // the drawer's ACTIONS column — not some other icon button.
    const start = Date.now();
    while (Date.now() - start < 25000) {
      const state = await this.page.evaluate(() => {
        // Candidate "+" add buttons, most-specific first.
        const candidates = [
          ...Array.from(document.querySelectorAll('button.MuiIconButton-colorSuccess')),
          ...Array.from(document.querySelectorAll('button[aria-label*="add" i]')),
          // IconButtons whose svg path looks like AddCircle (has "M12 2C6.48").
          ...Array.from(document.querySelectorAll('button.MuiIconButton-root')).filter(b => {
            const p = b.querySelector('svg path');
            return p && (p.getAttribute('d') || '').includes('M12 2C6.48');
          }),
        ] as HTMLButtonElement[];

        // Pick the LAST visible, enabled one (the ACTIONS add in the data row).
        const usable = candidates.filter(b =>
          (b as HTMLElement).offsetWidth > 0 && !b.disabled
          && !b.classList.contains('Mui-disabled'));
        if (usable.length === 0) {
          return { found: false, anyDisabled: candidates.length > 0 };
        }
        document.querySelectorAll('[data-xmt-plus]').forEach(e => e.removeAttribute('data-xmt-plus'));
        usable[usable.length - 1].setAttribute('data-xmt-plus', 'true');
        return { found: true, anyDisabled: false };
      }).catch(() => ({ found: false, anyDisabled: false }));

      if (state.found) {
        const plus = this.page.locator('[data-xmt-plus="true"]').first();
        await plus.scrollIntoViewIfNeeded().catch(() => {});
        await plus.click({ force: true }).catch(() => {});
        await plus.evaluate(el => el.removeAttribute('data-xmt-plus')).catch(() => {});
        this.log('  ✓ Clicked "+" add button (ACTIONS)');
        await this.waitDomSettled(300, 800);
        return;
      }
      if (state.anyDisabled) this.log('  "+" present but disabled — waiting');
      await this.waitDomSettled(300, 1500);
    }
    this.log('  ⚠ "+" add button not enabled/visible');
  }

  /**
   * Create a RULE inside the Rules configuration dialog. Clicks an add/create
   * control and fills the rule form. (Rule details come from the sheet once the
   * form layout is confirmed.)
   */
  private async createStreamRule(): Promise<void> {
    const rName = this.streamCfg.ruleName || '';
    const rFreq = this.streamCfg.ruleFrequency || 'Daily';
    const rAgg = this.streamCfg.ruleAggregation || 'Sum';
    // Unit Field may be a template like "${field Display Name}" → resolve to the
    // actual field display name we created.
    let rUnit = this.streamCfg.ruleUnitField || '';
    if (/\$\{.*field.*display.*\}/i.test(rUnit)) rUnit = this.streamCfg.fieldDisplayName || rUnit;
    const rReduction = this.streamCfg.ruleUsageReduction || '0';
    const rCumulative = (this.streamCfg.ruleCumulativeQuantize || 'NO').toUpperCase() === 'YES';

    this.log(`  Creating stream rule — name:"${rName}" freq:"${rFreq}" agg:"${rAgg}" unit:"${rUnit}" reduction:"${rReduction}" cumulative:${rCumulative}`);
    await this.waitDomSettled(300, 800);

    // 1. Rule Name — first text input INSIDE the rule dialog (NOT the stream
    //    table's "Stream Name" input).
    if (rName) {
      // Retry finding + filling the Rule Name input (the drawer may still be
      // rendering right after Configure opens it).
      let filled = false;
      for (let attempt = 0; attempt < 6 && !filled; attempt++) {
        const nameInput = await this.panelTextInput(0);
        if (nameInput) {
          // Type character-by-character + fire React events so the controlled
          // input commits (plain fill may not update React state / enable "+").
          await nameInput.scrollIntoViewIfNeeded().catch(() => {});
          await nameInput.click({ force: true }).catch(() => {});
          await nameInput.fill('').catch(() => {});
          await nameInput.pressSequentially(rName, { delay: 50 }).catch(async () => {
            await nameInput.fill(rName).catch(() => {});
          });
          await nameInput.evaluate((el) => {
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
          }).catch(() => {});
          await this.waitDomSettled(200, 600);
          const val = await nameInput.inputValue().catch(() => '');
          await nameInput.evaluate(el => el.removeAttribute('data-xmt-panel-input')).catch(() => {});
          if (val === rName || (val && val.trim().length > 0)) {
            filled = true;
            this.log(`  ✓ Rule Name = "${val}"`);
            break;
          }
        } else {
          this.log(`  (rule name input not found yet, attempt ${attempt + 1})`);
        }
        await this.waitDomSettled(300, 1000);
      }
      if (!filled) {
        // Diagnostic: dump visible text inputs so we can see the drawer's RULE
        // NAME input and why it wasn't matched.
        const dump = await this.page.evaluate(() =>
          Array.from(document.querySelectorAll('input'))
            .filter(i => (i as HTMLElement).offsetWidth > 0)
            .map(i => ({
              id: i.id, ph: i.getAttribute('placeholder') || '',
              type: i.getAttribute('type') || '', val: (i as HTMLInputElement).value,
            }))
        ).catch(() => []);
        this.log(`  ⚠ Rule Name not entered — visible inputs: ${JSON.stringify(dump)}`);
        this.log('  ⚠ NOT clicking "+" to avoid empty rule');
        return;
      }
    }

    // 2-4. Dropdowns default to Daily / SUM / <field> which usually match the
    //      sheet, so each SKIPS if already matching. NON-FATAL — a dropdown
    //      issue must NOT close the page before we click "+".
    if (rFreq) await this.selectRuleCombobox(0, rFreq, 'Frequency').catch((e) => this.log(`  ⚠ Frequency skip (${e})`));

    if (rAgg) await this.selectRuleCombobox(1, rAgg, 'Aggregation').catch((e) => this.log(`  ⚠ Aggregation skip (${e})`));
    if (rUnit) await this.selectRuleCombobox(2, rUnit, 'Unit Field').catch((e) => this.log(`  ⚠ Unit Field skip (${e})`));

    // 5. Usage Reduction (number input, min 0 max 100)
    if (rReduction && rReduction !== '0') {
      const numInput = this.page.locator('input[type="number"]').first();
      if (await numInput.isVisible().catch(() => false)) {
        await this.setInputValue(numInput, rReduction).catch(() => {});
        this.log(`  ✓ Usage Reduction = "${rReduction}"`);
      }
    }

    // 6. Cumulative Quantize checkbox — tick only if "YES"
    if (rCumulative) {
      const checkbox = this.page.locator('input[type="checkbox"]').first();
      if (await checkbox.isVisible().catch(() => false)) {
        const checked = await checkbox.isChecked().catch(() => false);
        if (!checked) { await checkbox.click({ force: true }).catch(() => {}); this.log('  ✓ Cumulative Quantize checked'); }
      }
    }

    // 7. Click the "+" to add the rule, then wait for creation to register
    //    (the rule row should appear / the input row should clear) before the
    //    caller closes the drawer.
    await this.clickStreamRowPlus();
    await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    await this.waitDomSettled(300, 800);

    // Confirm the rule was added (name appears in a committed row, or the name
    // input cleared), so we don't close before creation succeeds.
    for (let i = 0; i < 6; i++) {
      const ok = await this.page.evaluate((name) => {
        const body = document.body.toLowerCase ? '' : '';
        void body;
        // The name input should no longer hold the typed value (added to list),
        // OR a committed row containing the name exists.
        const inputs = Array.from(document.querySelectorAll('input')) as HTMLInputElement[];
        const nameStillInInput = inputs.some(i => i.value === name);
        const txt = (document.body.innerText || '');
        const appearsAsRow = txt.includes(name);
        return !nameStillInInput || appearsAsRow;
      }, rName).catch(() => true);
      if (ok) break;
      await this.waitDomSettled(300, 1500);
    }
    this.log('  ✓ Rule added');
  }

  /**
   * Select a value in one of the rule row's MUI comboboxes by POSITION.
   * index 0 = Frequency, 1 = Aggregation, 2 = Unit Field (order on screen).
   * Matches the option case-insensitively (e.g. sheet "Sum" → option "SUM").
   */
  private async selectRuleCombobox(index: number, value: string, label: string): Promise<void> {
    // Mark only the comboboxes INSIDE the rules drawer (anchored on its heading
    // "Manage Rules" / "Define a rule...") so we never touch the main stream
    // table's Frequency dropdown.
    const n = await this.page.evaluate(() => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      // Find the drawer panel containing the rules form.
      const headingEl = Array.from(document.querySelectorAll('div, span, p, h1, h2, h3, h4'))
        .find(e => {
          const t = norm(e.textContent || '');
          return t === 'manage rules' || t.includes('define a rule to quantize');
        }) as HTMLElement | undefined;
      let panel: HTMLElement | Document = document;
      if (headingEl) {
        let el: HTMLElement | null = headingEl;
        for (let i = 0; i < 8 && el; i++) {
          if (el.querySelectorAll('[role="combobox"], .MuiSelect-select').length >= 2) { panel = el; break; }
          el = el.parentElement;
        }
      }
      const combos = Array.from((panel as ParentNode).querySelectorAll('div.MuiSelect-select[role="combobox"], [role="combobox"]'))
        .filter(c => (c as HTMLElement).offsetWidth > 0) as HTMLElement[];
      combos.forEach((c, i) => c.setAttribute('data-xmt-rulecombo', String(i)));
      return combos.length;
    }).catch(() => 0);

    if (index >= n) {
      this.log(`  ⚠ ${label} combobox #${index} not present in rules drawer (found ${n})`);
      return;
    }
    const combo = this.page.locator(`[data-xmt-rulecombo="${index}"]`).first();
    const normCmp = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const current = normCmp((await combo.textContent().catch(() => '')) ?? '');
    const want = normCmp(value);
    // Already matching (case/space-insensitive, or one contains the other) →
    // skip the dropdown interaction entirely (defaults already correct).
    if (current && (current === want || current.includes(want) || want.includes(current))) {
      this.log(`  ${label} already "${current}" — no change`);
      return;
    }
    await combo.scrollIntoViewIfNeeded().catch(() => {});
    await combo.click({ force: true }).catch(() => {});
    await this.waitDomSettled(200, 500);

    // Match the option case-insensitively in the open menu.
    const picked = await this.page.evaluate((val) => {
      const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
      const want = norm(val);
      const opts = Array.from(document.querySelectorAll('li[role="option"], .MuiMenu-list li'));
      let el = opts.find(o => norm(o.textContent || '') === want) as HTMLElement | undefined;
      if (!el) el = opts.find(o => norm(o.textContent || '').includes(want)) as HTMLElement | undefined;
      if (el) { el.click(); return el.textContent?.trim() || ''; }
      return '';
    }, value).catch(() => '');

    if (picked) {
      this.log(`  ✓ ${label} = "${picked}"`);
    } else {
      await this.page.keyboard.press('Escape').catch(() => {});
      this.log(`  ⚠ ${label} option "${value}" not found — kept current`);
    }
    await this.waitDomSettled(200, 500);
  }

  /**
   * Create a NOTIFICATION inside the Notification dialog.
   * Fields: Notification Name (text), Threshold Limit (decimal text),
   * Condition (combobox, default "≥"), Unit Field (dropdown), then "+".
   */
  private async createStreamNotification(): Promise<void> {
    // Notification names must be unique on the server; prior runs already took
    // "Threshold limit reach" and its +1 variants. Use a per-run unique suffix.
    const nName = this.uniqueName(this.streamCfg.notificationName || '', 40);
    const nThreshold = this.streamCfg.notificationThreshold || '';
    let nCondition = this.streamCfg.notificationCondition || '>=';
    let nUnit = this.streamCfg.notificationUnitField || '';
    if (/\$\{.*field.*display.*\}/i.test(nUnit)) nUnit = this.streamCfg.fieldDisplayName || nUnit;

    // Map textual conditions to the symbol the UI shows.
    const condMap: Record<string, string> = {
      '>=': '≥', '=>': '≥', 'gte': '≥', 'greater than or equal': '≥',
      '<=': '≤', '=<': '≤', 'lte': '≤', 'less than or equal': '≤',
      '>': '>', 'gt': '>', 'greater than': '>',
      '<': '<', 'lt': '<', 'less than': '<',
      '=': '=', '==': '=', 'equal': '=',
    };
    const condKey = nCondition.trim().toLowerCase();
    const condSymbol = condMap[condKey] || nCondition;

    this.log(`  Creating notification — name:"${nName}" threshold:"${nThreshold}" condition:"${condSymbol}" unit:"${nUnit}"`);
    await this.waitDomSettled(300, 800);

    // 1. Notification Name — first text input INSIDE the dialog (NOT the stream
    //    table's "Stream Name" input).
    if (nName) {
      const nameInput = await this.panelTextInput(0);
      if (nameInput) {
        await this.setInputValue(nameInput, nName);
        await nameInput.evaluate(el => el.removeAttribute('data-xmt-panel-input')).catch(() => {});
        this.log(`  ✓ Notification Name = "${nName}"`);
      } else {
        this.log('  ⚠ Notification Name input not found in dialog');
      }
    }

    // 2. Threshold Limit (decimal input — inputmode="decimal", type=text)
    if (nThreshold) {
      const thr = this.page.locator('input[inputmode="decimal"], input[type="number"]').first();
      if (await thr.isVisible().catch(() => false)) {
        await this.setInputValue(thr, nThreshold);
        this.log(`  ✓ Threshold Limit = "${nThreshold}"`);
      }
    }

    // Comboboxes INSIDE the notification drawer (scoped on its heading) so we
    // never touch the main stream table's Frequency dropdown. Index 0 =
    // Condition, index 1 = Unit Field (left-to-right order in the row).
    const markNotifCombos = async () => this.page.evaluate(() => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const headingEl = Array.from(document.querySelectorAll('div, span, p, h1, h2, h3, h4'))
        .find(e => {
          const t = norm(e.textContent || '');
          return t.includes('manage notification') || t.includes('threshold limit');
        }) as HTMLElement | undefined;
      let panel: HTMLElement | Document = document;
      if (headingEl) {
        let el: HTMLElement | null = headingEl;
        for (let i = 0; i < 8 && el; i++) {
          if (el.querySelectorAll('[role="combobox"], .MuiSelect-select').length >= 1) { panel = el; break; }
          el = el.parentElement;
        }
      }
      const combos = Array.from((panel as ParentNode).querySelectorAll('div.MuiSelect-select[role="combobox"], [role="combobox"]'))
        .filter(c => (c as HTMLElement).offsetWidth > 0) as HTMLElement[];
      combos.forEach((c, i) => c.setAttribute('data-xmt-notifcombo', String(i)));
      return combos.length;
    }).catch(() => 0);

    const nCount = await markNotifCombos();

    const selectNotifCombo = async (idx: number, symbol: string, label: string) => {
      const combo = this.page.locator(`[data-xmt-notifcombo="${idx}"]`).first();
      if (!(await combo.isVisible().catch(() => false))) { this.log(`  ⚠ ${label} combobox not in drawer`); return; }
      const cur = ((await combo.textContent().catch(() => '')) ?? '').trim();
      const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
      if (cur && (norm(cur) === norm(symbol) || norm(cur).includes(norm(symbol)))) {
        this.log(`  ${label} already "${cur}" — no change`); return;
      }
      await combo.click({ force: true }).catch(() => {});
      await this.waitDomSettled(200, 500);
      const picked = await this.page.evaluate((val) => {
        const n = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
        const want = n(val);
        const opts = Array.from(document.querySelectorAll('li[role="option"], .MuiMenu-list li'));
        let el = opts.find(o => n(o.textContent || '') === want) as HTMLElement | undefined;
        if (!el) el = opts.find(o => n(o.textContent || '').includes(want)) as HTMLElement | undefined;
        if (el) { el.click(); return el.textContent?.trim() || ''; }
        return '';
      }, symbol).catch(() => '');
      if (picked) this.log(`  ✓ ${label} = "${picked}"`);
      else { await this.page.keyboard.press('Escape').catch(() => {}); this.log(`  ⚠ ${label} "${symbol}" not found — kept current`); }
      await this.waitDomSettled(150, 400);
    };

    // 3. Condition dropdown (index 0, default "≥") — non-fatal.
    if (condSymbol && nCount >= 1) await selectNotifCombo(0, condSymbol, 'Condition').catch(() => {});

    // 4. Unit Field dropdown (index 1) — select "CPU Usage" — non-fatal.
    if (nUnit && nCount >= 2) await selectNotifCombo(1, nUnit, 'Unit Field').catch(() => {});

    // Clean up combobox markers
    await this.page.evaluate(() =>
      document.querySelectorAll('[data-xmt-notifcombo]').forEach(e => e.removeAttribute('data-xmt-notifcombo'))
    ).catch(() => {});

    // 5. Click SAVE. If a "name already exists" error shows, bump the name +1
    //    and re-save (retry up to 4 times).
    let currentName = nName;
    for (let attempt = 0; attempt < 4; attempt++) {
      const saveBtn = this.page.locator('button:has-text("SAVE"), button:has-text("Save")').first();
      let clickedSave = false;
      const start = Date.now();
      while (Date.now() - start < 15000) {
        const visible = await saveBtn.isVisible().catch(() => false);
        const enabled = visible ? await saveBtn.isEnabled().catch(() => false) : false;
        if (visible && enabled) {
          await saveBtn.scrollIntoViewIfNeeded().catch(() => {});
          await saveBtn.click({ force: true }).catch(() => {});
          clickedSave = true;
          await this.waitDomSettled(300, 800);
          break;
        }
        await this.waitDomSettled(300, 1000);
      }
      if (!clickedSave) { this.log('  ⚠ Notification SAVE button not ready'); return; }

      if (!(await this.hasDuplicateNameError())) {
        this.log('  ✓ Clicked SAVE — notification added');
        return;
      }

      // Duplicate → regenerate the name with a NEW RANDOM NUMBER and refill.
      currentName = this.uniqueName(this.streamCfg.notificationName || '', 40, true);
      this.log(`  ⚠ Notification name exists — retrying as "${currentName}"`);
      const nameInput = await this.panelTextInput(0);
      if (nameInput) {
        await this.setInputValue(nameInput, currentName);
        await nameInput.evaluate(el => el.removeAttribute('data-xmt-panel-input')).catch(() => {});
      }
      await this.waitDomSettled(300, 800);
    }
    this.log('  ⚠ Notification could not be saved after duplicate retries');
  }

  /**
   * Configure METERING inside the Metering dialog. Clicks the add/create/enable
   * control. (Metering details come from the sheet once the form is confirmed.)
   */
  private async createStreamMetering(): Promise<void> {
    // Metering component names must be globally unique on the server. Previous
    // test runs already created "CPU Usage metering", "...1".."...4", so a plain
    // +1 retry collides every time. Use a per-run unique suffix (maxlength=30).
    const mName = this.uniqueName(this.streamCfg.meteringName || '', 30);
    const mType = this.streamCfg.meteringType || 'Bill & Notify';
    const mCharge = this.streamCfg.meteringChargeModel || 'Volume';
    const invoiceName = this.streamCfg.invoiceDisplayName || mName;

    // Parse slabs from the Start/Price strings:
    //   Start: "1-10 , 10-20 , 20-30 ,50 - infinite"
    //   Price: "slab 1 = 10 ,slab 2 = 5 , slab 3 = 3 , after all 2"
    const slabs = this.parseMeteringSlabs(this.streamCfg.meteringStart || '', this.streamCfg.meteringPrice || '');

    this.log(`  Configuring metering — name:"${mName}" type:"${mType}" charge:"${mCharge}" slabs:${slabs.length}`);
    await this.waitDomSettled(300, 800);

    // 0. The Metering "Configure" opens a "Metering Components" page with a
    //    quantization-rule row and a "REVIEW & SETUP" button. Click it to open
    //    the actual metering form (NAME / TYPE / CHARGE MODEL / slabs).
    const reviewBtn = this.page.locator(
      'button:has-text("REVIEW & SETUP"), button:has-text("Review & Setup"), button:has-text("Review and Setup")'
    ).first();
    // DIAGNOSTIC: dump state BEFORE clicking REVIEW & SETUP.
    const before = await this.page.evaluate(() => ({
      reviewBtns: Array.from(document.querySelectorAll('button')).filter(b => /review\s*&?\s*setup/i.test(b.textContent || '')).length,
      snippet: document.body.innerText.replace(/\s+/g, ' ').slice(0, 200),
    })).catch(() => ({ reviewBtns: 0, snippet: '' }));
    this.log(`  [before REVIEW] reviewBtns=${before.reviewBtns} | "${before.snippet}"`);

    if (await reviewBtn.isVisible().catch(() => false)) {
      await reviewBtn.scrollIntoViewIfNeeded().catch(() => {});
      await reviewBtn.click({ force: true }).catch(() => {});
      await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await this.waitDomSettled(300, 800);
      this.log('  ✓ Clicked REVIEW & SETUP');

      // DIAGNOSTIC: dump state AFTER the click to see where we landed.
      const after = await this.page.evaluate(() => ({
        hasNameInput: !!document.querySelector('input[maxlength="30"]'),
        snippet: document.body.innerText.replace(/\s+/g, ' ').slice(0, 220),
      })).catch(() => ({ hasNameInput: false, snippet: '' }));
      this.log(`  [after REVIEW] nameInput=${after.hasNameInput} | "${after.snippet}"`);
    } else {
      this.log('  (no REVIEW & SETUP button — may already be on the metering form)');
    }

    // WAIT for the metering FORM to render. The form is identified by its NAME
    // input (required, maxlength=30), TYPE/CHARGE MODEL radios, or the slab
    // table (INVOICE DISPLAY NAME / CHARGE MODEL). Keep re-clicking REVIEW &
    // SETUP while the list page is still showing.
    let formReady = false;
    for (let i = 0; i < 15; i++) {
      const state = await this.page.evaluate(() => {
        const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const b = document.body.innerText.toLowerCase();
        // Form is open only when CHARGE MODEL / INVOICE DISPLAY NAME is present
        // (maxlength=30 alone matches the stream-name input, so don't use it).
        const hasFormText = b.includes('charge model') || b.includes('invoice display name');

        // Also confirm the metering NAME field exists INSIDE the form container.
        let hasNameField = false;
        if (hasFormText) {
          const marker = Array.from(document.querySelectorAll('div, p, span, legend, fieldset'))
            .find(e => {
              const t = norm(e.textContent || '');
              return t.includes('charge model') || t.includes('invoice display name');
            }) as HTMLElement | undefined;
          if (marker) {
            let el: HTMLElement | null = marker;
            for (let i = 0; i < 8 && el; i++) {
              if (el.querySelector('input[maxlength="30"]')) { hasNameField = true; break; }
              el = el.parentElement;
            }
          }
        }

        const onForm = hasFormText && hasNameField;
        const onList = (b.includes('review & setup') || b.includes('review and setup')) && !onForm;
        return { onForm, onList };
      }).catch(() => ({ onForm: false, onList: false }));

      if (state.onForm) { formReady = true; break; }

      if (state.onList) {
        const rb = this.page.locator('button:has-text("REVIEW & SETUP"), button:has-text("Review & Setup")').first();
        if (await rb.isVisible().catch(() => false)) {
          await rb.click({ force: true }).catch(() => {});
          this.log('  (re-clicking REVIEW & SETUP)');
        }
      }
      await this.waitDomSettled(300, 1500);
    }
    if (!formReady) {
      this.log('  ⚠ Metering form not detected — will still try the maxlength=30 NAME input if present');
    } else {
      this.log('  ✓ Metering form rendered');
    }

    // Hard guard: the metering FORM must be open AND its NAME field (maxlength=
    // 30 inside the form) must be present. The stream-name input is ALSO
    // maxlength=30, so we require the NAME field to sit inside the CHARGE MODEL
    // / INVOICE DISPLAY NAME form container.
    const onMeteringForm = await this.page.evaluate(() => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const b = document.body.innerText.toLowerCase();
      if (!(b.includes('charge model') || b.includes('invoice display name'))) return false;
      const marker = Array.from(document.querySelectorAll('div, p, span, legend, fieldset'))
        .find(e => {
          const t = norm(e.textContent || '');
          return t.includes('charge model') || t.includes('invoice display name');
        }) as HTMLElement | undefined;
      if (!marker) return false;
      let el: HTMLElement | null = marker;
      for (let i = 0; i < 8 && el; i++) {
        if (el.querySelector('input[maxlength="30"]')) return true;
        el = el.parentElement;
      }
      return false;
    }).catch(() => false);
    if (!onMeteringForm) {
      this.log('  ⚠ Metering form / NAME field not ready — aborting metering fill');
      return;
    }
    this.log('  ✓ Metering NAME field present inside Review & Setup form');

    // 1. NAME — the metering component NAME input INSIDE the form (maxlength=30
    //    / id _r_3fa_), EXCLUDING the stream-table "Stream Name" input.
    if (mName) {
      // The metering NAME input is maxlength=30 BUT so is the stream-table
      // "Stream Name" input — so we must target the one INSIDE the metering
      // FORM (anchored on "charge model"/"invoice display name"/"metering
      // component"), excluding any stream-table row input.
      const marked = await this.page.evaluate(() => {
        const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();

        // Find the metering form container (ancestor that holds CHARGE MODEL /
        // INVOICE DISPLAY NAME and the NAME input).
        const marker = Array.from(document.querySelectorAll('div, p, span, legend, fieldset'))
          .find(e => {
            const t = norm(e.textContent || '');
            return t.includes('charge model') || t.includes('invoice display name');
          }) as HTMLElement | undefined;

        let form: HTMLElement | Document = document;
        if (marker) {
          let el: HTMLElement | null = marker;
          for (let i = 0; i < 8 && el; i++) {
            if (el.querySelector('input[maxlength="30"]')) { form = el; break; }
            el = el.parentElement;
          }
        }

        const inStreamRow = (el: HTMLElement) => {
          let p: HTMLElement | null = el;
          for (let k = 0; k < 6 && p; k++) {
            if (p.matches('tr, [role="row"]')) {
              // The stream table row has a Frequency dropdown + Configure/Manage.
              const t = norm(p.textContent || '');
              if (t.includes('configure') || t.includes('manage') || t.includes(' na ')
                || p.querySelector('input[placeholder*="stream name" i]')) return true;
            }
            p = p.parentElement;
          }
          return false;
        };

        // The NAME input inside the metering form, not in a stream row.
        const candidates = Array.from((form as ParentNode).querySelectorAll('input[maxlength="30"]')) as HTMLInputElement[];
        const target = candidates.find(i =>
          (i as HTMLElement).offsetWidth > 0 && !i.disabled && !inStreamRow(i));
        if (!target) return false;
        document.querySelectorAll('[data-xmt-metername]').forEach(e => e.removeAttribute('data-xmt-metername'));
        target.setAttribute('data-xmt-metername', 'true');
        return true;
      }).catch(() => false);

      if (!marked) {
        this.log('  ⚠ Metering NAME input not found inside the form — aborting metering fill');
        return;
      }
      const nameInput = this.page.locator('[data-xmt-metername="true"]').first();
      await nameInput.scrollIntoViewIfNeeded().catch(() => {});
      await nameInput.click({ force: true }).catch(() => {});
      await nameInput.fill('').catch(() => {});
      await nameInput.pressSequentially(mName.slice(0, 30), { delay: 40 }).catch(async () => {
        await nameInput.fill(mName.slice(0, 30)).catch(() => {});
      });
      await nameInput.evaluate((el) => {
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.removeAttribute('data-xmt-metername');
      }).catch(() => {});
      await this.waitDomSettled(200, 500);
      this.log(`  ✓ Metering Name = "${mName}"`);
    }

    // 2. TYPE radio (Bill & Notify / Bill)
    await this.selectRadioByLabel(mType);

    // 3. CHARGE MODEL radio (Volume / Definite Volume / Fixed Volume / Overage / Per Unit)
    await this.selectRadioByLabel(mCharge);

    // 4. Slab rows: fill START / END / PRICE / INVOICE DISPLAY NAME. Click the
    //    green "+" (aria-label="Add slab") to add a new row for each extra slab.
    for (let i = 0; i < slabs.length; i++) {
      const s = slabs[i];
      this.log(`    Slab ${i + 1}: start="${s.start}" end="${s.end}" price="${s.price}"`);
      await this.fillMeteringSlabRow(i, s.start, s.end, s.price, invoiceName);

      // Add a new slab row for the next slab (except after the last one).
      if (i < slabs.length - 1) {
        const addSlab = this.page.locator('button[aria-label="Add slab"], button[aria-label*="slab" i]').first();
        if (await addSlab.isVisible().catch(() => false)) {
          await addSlab.click({ force: true }).catch(() => {});
          await this.waitDomSettled(200, 500);
        } else {
          this.log('    ⚠ "Add slab" button not found — stopping slab loop');
          break;
        }
      }
    }

    // VERIFY the metering NAME and at least one slab PRICE were actually
    // entered BEFORE finishing/closing. If not filled, do NOT click Setup (and
    // the caller will not close the drawer) — so the data isn't lost.
    const verify = await this.page.evaluate((wantName) => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();

      // Locate the metering FORM (anchored on CHARGE MODEL / INVOICE DISPLAY NAME).
      const marker = Array.from(document.querySelectorAll('div, p, span, legend, fieldset'))
        .find(e => {
          const t = norm(e.textContent || '');
          return t.includes('charge model') || t.includes('invoice display name');
        }) as HTMLElement | undefined;
      let form: HTMLElement | Document = document;
      if (marker) {
        let el: HTMLElement | null = marker;
        for (let i = 0; i < 8 && el; i++) {
          if (el.querySelector('input[maxlength="30"]')) { form = el; break; }
          el = el.parentElement;
        }
      }

      const inStreamRow = (el: HTMLElement) => {
        let p: HTMLElement | null = el;
        for (let k = 0; k < 6 && p; k++) {
          if (p.matches('tr, [role="row"]') && p.querySelector('input[placeholder*="stream name" i]')) return true;
          p = p.parentElement;
        }
        return false;
      };

      // NAME input inside the form (not a stream row).
      const nameInput = Array.from((form as ParentNode).querySelectorAll('input[maxlength="30"]'))
        .find(i => !inStreamRow(i as HTMLElement)) as HTMLInputElement | undefined;
      const nameOk = !!nameInput && norm(nameInput.value) === norm(wantName) && nameInput.value.length > 0;

      // Slab PRICE values inside the form. The PRICE column defaults to "0.00";
      // a filled slab has a numeric price > 0 OR a START value. Count filled slabs.
      const formInputs = Array.from((form as ParentNode).querySelectorAll('input'))
        .filter(i => (i as HTMLElement).offsetWidth > 0 && !inStreamRow(i as HTMLElement)) as HTMLInputElement[];
      const numericVals = formInputs.map(i => (i.value || '').trim())
        .filter(v => /^\d+(\.\d+)?$/.test(v));
      const nonZero = numericVals.filter(v => parseFloat(v) > 0);
      const slabsOk = nonZero.length > 0; // at least one filled (non-zero) slab value

      return { nameOk, nameVal: nameInput?.value || '', slabsOk, numericCount: numericVals.length, nonZeroCount: nonZero.length };
    }, mName).catch(() => ({ nameOk: false, nameVal: '', slabsOk: false, numericCount: 0, nonZeroCount: 0 }));

    this.meteringFilled = verify.nameOk && verify.slabsOk;
    this.log(`  Metering verify — name:"${verify.nameVal}" nameOk:${verify.nameOk} slabsOk:${verify.slabsOk} (numeric:${verify.numericCount}, nonZero:${verify.nonZeroCount})`);

    if (!this.meteringFilled) {
      this.log('  ⚠ Metering NAME/slab not filled — NOT clicking Setup / NOT closing (data would be lost)');
      return;
    }

    // 5. Click "Setup Metering Component". If a "name already exists" error
    //    appears, bump the metering NAME +1 and retry (up to 4 times).
    let currentName = mName;
    for (let attempt = 0; attempt < 4; attempt++) {
      const setupBtn = this.page.locator(
        'button:has-text("Setup Metering Component"), button:has-text("SETUP METERING COMPONENT")'
      ).first();
      if (!(await setupBtn.isVisible().catch(() => false))) {
        this.log('  ⚠ Setup Metering Component button not found');
        return;
      }
      await setupBtn.scrollIntoViewIfNeeded().catch(() => {});
      await setupBtn.click({ force: true }).catch(() => {});
      await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await this.waitDomSettled(300, 800);

      // SUCCESS if the metering drawer closed OR this column now shows "Manage".
      const meteringClosed = await this.page.evaluate(() => {
        const b = (document.body.innerText || '').toLowerCase();
        // Drawer heading gone ⇒ setup succeeded and drawer closed.
        return !/metering component|charge model|invoice display name|review & setup/i.test(b);
      }).catch(() => false);

      // Only treat as duplicate if there's an ACTUAL duplicate error near the
      // metering name (red helper text / explicit phrase in the OPEN drawer),
      // NOT any "exists" word elsewhere on the page.
      const duplicate = !meteringClosed && await this.isMeteringDuplicateError();

      if (meteringClosed || !duplicate) {
        this.log('  ✓ Clicked Setup Metering Component');
        this.log('  ✓ Metering configured');
        return;
      }

      // Duplicate metering name → regenerate with a NEW RANDOM NUMBER and refill.
      currentName = this.uniqueName(this.streamCfg.meteringName || '', 30, true);
      this.log(`  ⚠ Metering name exists — retrying as "${currentName}"`);
      const nameInput = this.page.locator('input[maxlength="30"]').first();
      // Re-scope: fill the form's NAME input (maxlength=30 inside the form).
      const marked = await this.page.evaluate(() => {
        const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const marker = Array.from(document.querySelectorAll('div, p, span, legend, fieldset'))
          .find(e => { const t = norm(e.textContent || ''); return t.includes('charge model') || t.includes('invoice display name'); }) as HTMLElement | undefined;
        let form: HTMLElement | Document = document;
        if (marker) { let el: HTMLElement | null = marker; for (let i = 0; i < 8 && el; i++) { if (el.querySelector('input[maxlength="30"]')) { form = el; break; } el = el.parentElement; } }
        const inStreamRow = (el: HTMLElement) => { let p: HTMLElement | null = el; for (let k = 0; k < 6 && p; k++) { if (p.matches('tr, [role="row"]') && p.querySelector('input[placeholder*="stream name" i]')) return true; p = p.parentElement; } return false; };
        const target = Array.from((form as ParentNode).querySelectorAll('input[maxlength="30"]')).find(i => !inStreamRow(i as HTMLElement)) as HTMLInputElement | undefined;
        if (!target) return false;
        document.querySelectorAll('[data-xmt-metername]').forEach(e => e.removeAttribute('data-xmt-metername'));
        target.setAttribute('data-xmt-metername', 'true');
        return true;
      }).catch(() => false);
      if (marked) {
        const t = this.page.locator('[data-xmt-metername="true"]').first();
        await this.setInputValue(t, currentName.slice(0, 30));
        await t.evaluate(el => el.removeAttribute('data-xmt-metername')).catch(() => {});
      } else {
        await this.setInputValue(nameInput, currentName.slice(0, 30)).catch(() => {});
      }
      await this.waitDomSettled(300, 800);
    }
    this.log('  ⚠ Metering could not be set up after duplicate retries');
  }

  /**
   * Detect a REAL duplicate-name error in the OPEN metering drawer only. Looks
   * for an explicit duplicate phrase combined with the metering drawer still
   * being open, or MUI error helper text near the name input. Avoids false
   * positives from unrelated "exists" text elsewhere on the page.
   */
  private async isMeteringDuplicateError(): Promise<boolean> {
    await this.waitDomSettled(200, 500);
    const info = await this.page.evaluate(() => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const drawerOpen = /metering component|charge model|invoice display name|review & setup/i
        .test(document.body.innerText || '');
      if (!drawerOpen) return { dup: false, reason: 'drawer-closed(success)' };

      const phrases = ['already exists', 'already exist', 'already taken', 'duplicate',
        'name exists', 'must be unique', 'already in use', 'name is taken'];
      const body = norm(document.body.innerText || '');
      const matched = phrases.find(p => body.includes(p)) || '';

      const errHelpers = Array.from(document.querySelectorAll('.Mui-error, .MuiFormHelperText-root.Mui-error'))
        .filter(e => (e as HTMLElement).offsetWidth > 0 && (e.textContent || '').trim().length > 0)
        .map(e => (e.textContent || '').trim().slice(0, 40));

      const dup = !!matched || errHelpers.length > 0;
      return { dup, reason: matched ? `phrase:"${matched}"` : (errHelpers.length ? `helper:"${errHelpers[0]}"` : 'drawer-open-no-error') };
    }).catch(() => ({ dup: false, reason: 'error' }));
    this.log(`    metering dup-check: dup=${info.dup} (${info.reason})`);
    // IMPORTANT: if the drawer is still open but there's NO explicit duplicate
    // error, the Setup click simply hasn't settled — that is NOT a duplicate.
    return info.dup;
  }

  /**
   * Parse the sheet's Start + Price strings into slab objects.
   *   Start: "1-10 , 10-20 , 20-30 ,50 - infinite"
   *   Price: "slab 1 = 10 ,slab 2 = 5 , slab 3 = 3 , after all 2"
   * Returns [{start:'1', end:'10', price:'10'}, ... {start:'50', end:'', price:'2'}]
   * (End blank = infinite.)
   */
  private parseMeteringSlabs(startStr: string, priceStr: string): { start: string; end: string; price: string }[] {
    // Split ranges on commas
    const ranges = startStr.split(',').map(s => s.trim()).filter(Boolean);

    // Extract numeric prices in order (any number after "=" or standalone).
    const priceTokens = priceStr.split(',').map(s => s.trim()).filter(Boolean);
    const prices = priceTokens.map(tok => {
      const m = tok.match(/(\d+(?:\.\d+)?)\s*$/); // last number in the token
      return m ? m[1] : '';
    });

    const slabs: { start: string; end: string; price: string }[] = [];
    for (let i = 0; i < ranges.length; i++) {
      const r = ranges[i];
      // "1-10", "50 - infinite"
      const parts = r.split('-').map(p => p.trim());
      const start = (parts[0] || '').replace(/[^\d.]/g, '');
      let end = (parts[1] || '').trim();
      end = /infinite|inf|∞/i.test(end) ? '' : end.replace(/[^\d.]/g, ''); // blank = infinite
      slabs.push({ start, end, price: prices[i] ?? '' });
    }
    return slabs;
  }

  /** Fill a metering slab row (by row index) with start/end/price/invoice name. */
  private async fillMeteringSlabRow(rowIndex: number, start: string, end: string, price: string, invoiceName: string): Promise<void> {
    // The slab table has headers START | END | PRICE | INVOICE DISPLAY NAME |
    // ACTIONS. We anchor on that header row, then take the rowIndex-th data row
    // of inputs UNDER it — so we NEVER touch the metering NAME field (which is
    // above the slab table and is also maxlength=30) or the stream-name input.
    const marked = await this.page.evaluate((idx) => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();

      // Find the slab-table header cells to locate the table container.
      const headerCells = Array.from(document.querySelectorAll('th, td, div, span'))
        .filter(e => e.children.length === 0 && ['start', 'end', 'price', 'invoice display name'].includes(norm(e.textContent || '')));
      // Identify the common table container that holds the slab inputs.
      // Walk up from a "PRICE" header to a container that also holds inputs.
      const priceHeader = headerCells.find(e => norm(e.textContent || '') === 'price');
      let table: HTMLElement | null = priceHeader as HTMLElement | null;
      for (let i = 0; i < 8 && table; i++) {
        if (table.querySelectorAll('input').length >= 3) break;
        table = table.parentElement;
      }
      if (!table) return 'no-table';

      // Collect slab-row inputs within the table (exclude the metering NAME
      // maxlength=30 input and any stream-name input).
      const inputs = Array.from(table.querySelectorAll('input'))
        .filter(i => {
          const el = i as HTMLInputElement;
          const ph = (el.getAttribute('placeholder') || '').toLowerCase();
          return (el as HTMLElement).offsetWidth > 0 && !el.disabled
            && el.getAttribute('maxlength') !== '30'
            && !ph.includes('stream name') && !ph.includes('search');
        }) as HTMLInputElement[];

      const base = idx * 4;
      if (base >= inputs.length) return 'row-out-of-range';
      const mark = (el: HTMLInputElement | undefined, attr: string) => {
        if (!el) return;
        document.querySelectorAll(`[${attr}]`).forEach(e => e.removeAttribute(attr));
        el.setAttribute(attr, 'true');
      };
      mark(inputs[base + 0], 'data-slab-start');
      mark(inputs[base + 1], 'data-slab-end');
      mark(inputs[base + 2], 'data-slab-price');
      mark(inputs[base + 3], 'data-slab-invoice');
      return 'ok';
    }, rowIndex).catch(() => 'error');

    if (marked !== 'ok') {
      this.log(`    ⚠ Slab row ${rowIndex} inputs not found (${marked})`);
      return;
    }

    // Fill START, END (blank for infinite), PRICE, INVOICE DISPLAY NAME.
    if (start) await this.setInputValue(this.page.locator('[data-slab-start="true"]').first(), start);
    if (end) await this.setInputValue(this.page.locator('[data-slab-end="true"]').first(), end);
    if (price) await this.setInputValue(this.page.locator('[data-slab-price="true"]').first(), price);
    if (invoiceName) await this.setInputValue(this.page.locator('[data-slab-invoice="true"]').first(), invoiceName);

    await this.page.evaluate(() => {
      ['data-slab-start', 'data-slab-end', 'data-slab-price', 'data-slab-invoice']
        .forEach(a => document.querySelectorAll(`[${a}]`).forEach(e => e.removeAttribute(a)));
    }).catch(() => {});
    this.log(`    ✓ Slab ${rowIndex + 1} filled (start=${start}, end=${end || '∞'}, price=${price})`);
  }

  /**
   * Select a radio button by its visible label text (e.g. "Bill & Notify",
   * "Volume"). Matches case/space/ampersand tolerantly.
   */
  private async selectRadioByLabel(label: string): Promise<void> {
    if (!label) return;
    const ok = await this.page.evaluate((wanted) => {
      const norm = (s: string) => s.replace(/\s+/g, ' ').replace(/&/g, 'and').trim().toLowerCase();
      const want = norm(wanted);
      const labels = Array.from(document.querySelectorAll('label.MuiFormControlLabel-root, label'));
      const lab = labels.find(l => {
        const txt = l.querySelector('.MuiFormControlLabel-label')?.textContent || l.textContent || '';
        return norm(txt) === want;
      });
      if (!lab) return false;
      const radio = lab.querySelector('input[type="radio"]') as HTMLInputElement | null;
      if (radio) { radio.click(); return true; }
      (lab as HTMLElement).click();
      return true;
    }, label).catch(() => false);
    this.log(`  ${ok ? '✓' : '⚠'} Radio "${label}" ${ok ? 'selected' : 'not found'}`);
    await this.waitDomSettled(200, 500);
  }

  /**
   * Configure MONITORING inside the Monitoring dialog. Clicks the add/create/
   * activate control. (Monitoring details come from the sheet once confirmed.)
   */
  private async createStreamMonitoring(): Promise<void> {
    const scriptFile = this.streamCfg.monitoringScript || '';
    this.log(`  Configuring stream monitoring — script:"${scriptFile}"`);
    await this.waitDomSettled(300, 800);

    // 1. Upload the monitoring script via the hidden file input (the "Browse"
    //    button triggers it). Resolve the file name to a path in test-data.
    //    IMPORTANT: scope to the LAST file input (the monitoring drawer's one),
    //    not the first on the page (which may belong to another panel).
    const resolved = this.resolveScriptFilePath(scriptFile);
    if (resolved) {
      // The monitoring form's ADD button only enables when React's file-change
      // handler fires. Setting the hidden input directly attaches the file
      // (files=1) but may NOT trigger React's onChange, so ADD stays disabled.
      // PREFER the real file chooser via the "Browse" button — that fires the
      // native change event React listens to.
      const browse = this.page.locator(
        'button:has-text("Browse"), button:has-text("BROWSE"), label:has-text("Browse")'
      ).first();

      let usedChooser = false;
      if (await browse.isVisible().catch(() => false)) {
        const [chooser] = await Promise.all([
          this.page.waitForEvent('filechooser', { timeout: 10000 }).catch(() => null),
          browse.click({ force: true }),
        ]);
        if (chooser) {
          await chooser.setFiles(resolved).catch(() => {});
          usedChooser = true;
          this.log('  Monitoring file set via Browse file chooser');
        }
      }

      // Fallback: set the hidden input directly + dispatch a proper change event
      // with the files, so React updates even without the chooser.
      if (!usedChooser) {
        const allInputs = this.page.locator('input[type="file"]');
        const inputCount = await allInputs.count().catch(() => 0);
        let targetInput = inputCount > 0 ? allInputs.nth(inputCount - 1) : allInputs.first();
        for (let i = 0; i < inputCount; i++) {
          const accept = (await allInputs.nth(i).getAttribute('accept').catch(() => '')) ?? '';
          if (accept.toLowerCase().includes('zip')) { targetInput = allInputs.nth(i); break; }
        }
        await targetInput.setInputFiles(resolved).catch(() => {});
        await targetInput.evaluate((el) => {
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }).catch(() => {});
        this.log('  Monitoring file set via hidden input (chooser not available)');
      }

      await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await this.waitDomSettled(300, 800);
      this.log(`  ✓ Monitoring script uploaded: ${resolved.split(/[\\/]/).pop()}`);
    } else {
      this.log(`  ⚠ Monitoring script "${scriptFile}" not found in test-data`);
    }

    // DIAGNOSTIC: screenshot + full button/field dump of the monitoring drawer
    // so we can see what ADD is waiting on.
    await this.page.screenshot({ path: 'reports/screenshots/monitoring-drawer.png', fullPage: true }).catch(() => {});
    const btnDump = await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
      return Array.from(document.querySelectorAll('button'))
        .filter(b => (b as HTMLElement).offsetWidth > 0)
        .map(b => `btn "${n(b.textContent || '').slice(0, 24)}" disabled=${(b as HTMLButtonElement).disabled}`)
        .filter(s => /monitoring|add|upload|save|browse|submit/i.test(s));
    }).catch(() => [] as string[]);
    this.log('  ── MONITORING BUTTONS ──');
    btnDump.forEach(l => this.log('    ' + l));

    // 2. Wait for "Add Monitoring" to become ENABLED (disabled until uploaded),
    //    then click it.
    const addBtn = this.page.locator('button:has-text("Add Monitoring")').first();
    const start = Date.now();
    while (Date.now() - start < 30000) {
      const visible = await addBtn.isVisible().catch(() => false);
      const enabled = visible ? await addBtn.isEnabled().catch(() => false) : false;
      if (visible && enabled) {
        await addBtn.scrollIntoViewIfNeeded().catch(() => {});
        await addBtn.click({ force: true });
        await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
        await this.waitDomSettled(300, 800);
        this.log('  ✓ Clicked Add Monitoring');
        return;
      }
      if (visible && !enabled) this.log('  Add Monitoring disabled — waiting for upload to register');
      await this.waitDomSettled(400, 2000);
    }
    this.log('  ⚠ Add Monitoring never became enabled');

    // DIAGNOSTIC: dump the monitoring drawer's fields + the filename shown, so
    // we can see what ADD is waiting on (e.g. a required name, or the upload
    // didn't attach).
    const dump = await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
      const inputs = Array.from(document.querySelectorAll('input'))
        .filter(i => (i as HTMLElement).offsetWidth > 0 || i.type === 'file')
        .map(i => `in[type=${i.type}] ph="${i.getAttribute('placeholder') || ''}" val="${(i as HTMLInputElement).value.slice(0, 24)}" files=${(i as HTMLInputElement).files?.length || 0}`);
      const showsZip = /\.zip\b/i.test(document.body.innerText || '');
      const addBtn = Array.from(document.querySelectorAll('button')).find(b => /add monitoring/i.test(b.textContent || ''));
      return { inputs, showsZip, addDisabled: addBtn ? (addBtn as HTMLButtonElement).disabled : 'no-btn' };
    }).catch(() => ({ inputs: [], showsZip: false, addDisabled: 'err' }));
    this.log(`    monitoring showsZip=${dump.showsZip} addDisabled=${dump.addDisabled}`);
    dump.inputs.forEach(l => this.log('    ' + l));
  }

  /**
   * Fill the Stream Name field. The input may not use the exact "Stream Name"
   * placeholder, so we try several strategies:
   *   1. placeholder contains "stream"
   *   2. the first visible text input inside the stream table row
   *   3. the first visible, enabled, empty text input on the page that is NOT
   *      the global search box
   * A diagnostic dump of candidate inputs is logged if nothing matches.
   */
  private async fillStreamName(name: string): Promise<void> {
    // Try by placeholder first
    const byPlaceholder = this.page.locator(
      'input[placeholder*="stream" i], input[placeholder="Stream Name"], #_r_a3_'
    ).first();
    if (await byPlaceholder.isVisible().catch(() => false)) {
      await byPlaceholder.scrollIntoViewIfNeeded().catch(() => {});
      await this.reactFill(byPlaceholder, name);
      this.log(`  ✓ Stream Name = "${name}" (placeholder/id)`);
      return;
    }

    // 2. First text input inside a table row (not search)
    const marked = await this.page.evaluate(() => {
      const isSearch = (el: HTMLInputElement) => {
        const ph = (el.getAttribute('placeholder') || '').toLowerCase();
        return (el.getAttribute('type') || '') === 'search' || ph.includes('search');
      };
      const visible = (el: HTMLElement) => el.offsetWidth > 0 && el.offsetHeight > 0;
      const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
      for (const row of rows) {
        const inp = row.querySelector('input[type="text"], input:not([type])') as HTMLInputElement | null;
        if (inp && visible(inp) && !inp.disabled && !isSearch(inp)) {
          document.querySelectorAll('[data-xmt-streamname]').forEach(e => e.removeAttribute('data-xmt-streamname'));
          inp.setAttribute('data-xmt-streamname', 'true');
          return true;
        }
      }
      return false;
    }).catch(() => false);

    if (marked) {
      const target = this.page.locator('[data-xmt-streamname="true"]').first();
      await this.reactFill(target, name);
      await target.evaluate(el => el.removeAttribute('data-xmt-streamname')).catch(() => {});
      this.log(`  ✓ Stream Name = "${name}" (row input)`);
      return;
    }

    const dump = await this.page.evaluate(() =>
      Array.from(document.querySelectorAll('input'))
        .filter(i => (i as HTMLElement).offsetWidth > 0)
        .map(i => ({ placeholder: i.getAttribute('placeholder') || '', type: i.getAttribute('type') || '' }))
    ).catch(() => []);
    this.log(`  ⚠ Stream Name input not found. Visible inputs: ${JSON.stringify(dump)}`);
  }

  /**
   * Select the stream type tab/button (KB Stream / Custom Stream / AI Stream).
   * Finds the exact-text element and clicks its nearest clickable ancestor.
   */
  /**
   * Dismiss the stream-type modal and/or a duplicate-name error so a retry can
   * start from a clean state. Clicks Cancel/Close if present, else Escape.
   */
  private async dismissStreamTypeModal(): Promise<void> {
    const cancel = this.page.locator(
      '.MuiDialog-root button:has-text("Cancel"), .MuiModal-root button:has-text("Cancel"), ' +
      'button[aria-label="close"], button[aria-label="Close"]'
    ).first();
    if (await cancel.isVisible().catch(() => false)) {
      await cancel.click({ force: true }).catch(() => {});
    } else {
      await this.page.keyboard.press('Escape').catch(() => {});
    }
    await this.waitDomSettled(300, 800);
  }

  private async selectStreamType(streamType: string): Promise<void> {
    this.log(`  Selecting stream type "${streamType}"`);
    // A MUI modal opens after "+" — wait for the dialog/backdrop to render.
    await this.waitDomSettled(300, 800);

    const marked = await this.page.evaluate((wantedRaw) => {
      const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

      // Map sheet values to the EXACT option title shown in the modal.
      // Modal options (from the <p class="MuiTypography-body2"> title):
      //   "Custom"      → upload a custom monitoring script
      //   "Custom API"  → SaaS Link API
      //   "KB"          → predefined monitoring stream from the library
      // NOTE: "Custom" is a prefix of "Custom API", so we MUST match EXACTLY.
      let w = norm(wantedRaw);
      if (w === 'custom stream') w = 'custom';
      else if (w === 'kb stream') w = 'kb';
      else if (w === 'custom api' || w === 'api') w = 'custom api';
      else if (w === 'ai' || w === 'ai stream') w = 'kb'; // AI image uses KB label in some builds; prefer explicit

      // The option title lives in <p class="MuiTypography-body2">. Find the <p>
      // whose EXACT trimmed text equals the wanted label.
      const titles = Array.from(document.querySelectorAll('p.MuiTypography-body2, p'));
      const titleEl = titles.find(p => norm(p.textContent || '') === w) as HTMLElement | undefined;
      if (!titleEl) return false;

      // Click target = the option CARD: walk up to the clickable MuiBox ancestor.
      let el: HTMLElement | null = titleEl;
      let target: HTMLElement = titleEl;
      for (let i = 0; i < 5 && el; i++) {
        const style = getComputedStyle(el);
        const cls = (el.className || '').toString();
        if (style.cursor === 'pointer' || /MuiBox-root/.test(cls)) {
          target = el;
          if (style.cursor === 'pointer') break; // prefer the pointer element
        }
        el = el.parentElement;
      }
      document.querySelectorAll('[data-xmt-streamtype]').forEach(e => e.removeAttribute('data-xmt-streamtype'));
      target.setAttribute('data-xmt-streamtype', 'true');
      return true;
    }, streamType).catch(() => false);

    if (!marked) {
      this.log(`  ⚠ Stream type "${streamType}" not found`);
      return;
    }

    const tab = this.page.locator('[data-xmt-streamtype="true"]').first();
    await tab.scrollIntoViewIfNeeded().catch(() => {});
    await tab.click({ force: true }).catch(() => {});
    await tab.evaluate(el => el.removeAttribute('data-xmt-streamtype')).catch(() => {});
    await this.page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    await this.waitDomSettled(300, 800);
    this.log(`  ✓ Stream type "${streamType}" selected`);
  }

  /** Select the Frequency value from the Stream row dropdown. */
  private async selectStreamFrequency(freq: string): Promise<void> {
    this.log(`  Selecting frequency "${freq}"`);

    // Scope the dropdown to the stream table ROW so we don't grab an unrelated
    // MuiSelect elsewhere on the page (which could close the panel on click).
    const rowDropdown = this.page.locator(
      'tr:has(input) div.MuiSelect-select, [role="row"]:has(input) div.MuiSelect-select, ' +
      'tr:has(input) [class*="MuiSelect-select"]'
    ).first();
    const dropdown = (await rowDropdown.isVisible().catch(() => false))
      ? rowDropdown
      : this.page.locator('div.MuiSelect-select, [class*="MuiSelect-select"]').first();

    if (!(await dropdown.isVisible().catch(() => false))) {
      this.log('  ⚠ Frequency dropdown not found');
      return;
    }
    await dropdown.scrollIntoViewIfNeeded().catch(() => {});
    await dropdown.click({ force: true }).catch(() => {});
    await this.waitDomSettled(200, 500);

    // Pick the option from the OPEN MUI menu (li[role="option"]). Match the
    // option text exactly, then by contains. Clicking a menu item must NOT
    // close the stream panel.
    const option = this.page.locator(
      `li[role="option"]:text-is("${freq}"), ` +
      `li[role="option"]:has-text("${freq}"), ` +
      `.MuiMenu-list li:has-text("${freq}")`
    ).first();

    if (await option.isVisible().catch(() => false)) {
      await option.click();
      await this.waitDomSettled(200, 500);
      this.log(`  ✓ Frequency "${freq}" selected`);
    } else {
      // Close the menu WITHOUT selecting (keeps the default, keeps panel open).
      await this.page.keyboard.press('Escape').catch(() => {});
      this.log(`  ⚠ Frequency option "${freq}" not found — kept default`);
    }
  }

  /**
   * Click the "+" add icon in the ACTIONS column of the Stream row.
   * The "+" is DISABLED until the Stream Name is entered, so we WAIT for it to
   * become enabled (up to 30s) before clicking.
   */
  private async clickStreamAddAction(): Promise<void> {
    const addIcon = this.page.locator(
      'button[aria-label*="add"], button[aria-label*="Add"], ' +
      'td:last-child button, [role="gridcell"]:last-child button, ' +
      'button:has(svg[data-testid*="Add"]), button:has(svg[data-testid*="AddCircle"])'
    ).first();

    // Wait for the "+" to become visible AND enabled (enabled only after the
    // stream name is filled).
    const start = Date.now();
    while (Date.now() - start < 30000) {
      const visible = await addIcon.isVisible().catch(() => false);
      const enabled = visible ? await addIcon.isEnabled().catch(() => false) : false;
      if (visible && enabled) {
        await addIcon.scrollIntoViewIfNeeded().catch(() => {});
        await addIcon.click({ force: true });
        this.log('  ✓ Clicked "+" Actions to add stream');
        return;
      }
      if (visible && !enabled) this.log('  "+" present but disabled — waiting (needs stream name)');
      await this.waitDomSettled(400, 2000);
    }

    // Fallback: click the last ENABLED button in the stream table row via JS.
    const clicked = await this.page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
      for (const row of rows) {
        if (row.querySelector('input')) {
          const btns = Array.from(row.querySelectorAll('button')) as HTMLButtonElement[];
          const enabledBtn = btns.reverse().find(b => !b.disabled);
          if (enabledBtn) { enabledBtn.click(); return true; }
        }
      }
      return false;
    }).catch(() => false);
    this.log(`  "+" Actions clicked (fallback, enabled only): ${clicked}`);
  }

  // ─── Step 14: Subscription Plan ──────────────────────────────────────────────

  /**
   * On the Subscription Plan page: click the "+" icon to open the Create
   * Subscription Plan form, then fill the General Information fields from the
   * sheet. The form is a multi-tab wizard (General Information → Feature
   * Visibility → ... → Summary); we fill General Information and advance.
   */
  async createSubscriptionPlan(cfg: {
    publishmentName: string;
    planName: string;
    description: string;
    marketplaceCategory: string;
    billingMethod: string;
    paymentGateway: string;
    currency: string;
    setupFee: string;
    recurringPeriod: string;
    recurringCost: string;
    billingPeriodEndDate: string;
    refundPolicy: string;
    subscriptionValidity: string;
    manageAutoRenewal: string;
  }): Promise<void> {
    this.log(`Creating subscription plan "${cfg.planName}"`);
    await this.waitDomSettled(300, 800);

    // 1. Click the "+" icon to open the Create Subscription Plan form
    await this.clickAddSubscriptionPlan();

    // 2. Verify the Create form opened
    const formOpen = await this.page.evaluate(() =>
      /create subscription plan/i.test(document.body.innerText)
      || /marketplace type/i.test(document.body.innerText)
    ).catch(() => false);
    if (!formOpen) {
      this.log('⚠ Create Subscription Plan form did not open');
      return;
    }

    // 3. Fill the General Information tab fields (exact element targeting).
    await this.waitDomSettled(200, 500);

    // Publishment Name (#_r_gk_ — autocomplete combobox, maxlength 60).
    // 1st plan: field is EMPTY → fill it. 2nd+ plan: field is AUTO-FILLED →
    // SKIP (don't append, which would make "BackofficeBackoffice").
    const pubName = cfg.publishmentName || cfg.planName;
    const pubInput = this.page.locator('#_r_gk_, input[maxlength="60"][role="combobox"]').first();
    if (await pubInput.isVisible().catch(() => false)) {
      // Wait a moment in case the field auto-fills after the form renders.
      await this.waitDomSettled(300, 800);
      const existing = ((await pubInput.inputValue().catch(() => '')) ?? '').trim();
      if (existing.length > 0) {
        this.log(`  Publishment Name already filled ("${existing}") — skipping (not appending)`);
      } else {
        // Empty → fill it. Clear first to avoid any residual, then type.
        await pubInput.scrollIntoViewIfNeeded().catch(() => {});
        await pubInput.click({ force: true }).catch(() => {});
        await pubInput.fill('').catch(() => {});
        await pubInput.pressSequentially(pubName, { delay: 30 }).catch(async () => { await pubInput.fill(pubName).catch(() => {}); });
        await pubInput.evaluate((el) => { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }).catch(() => {});
        await this.waitDomSettled(150, 400);
        this.log(`  ✓ Publishment Name = "${pubName}"`);
      }
    } else {
      this.log('  ⚠ Publishment Name input not found');
    }

    // Plan Name (#_r_gp_ — maxlength 100)
    await this.fillSubPlanInput('#_r_gp_, input[maxlength="100"]', cfg.planName, 'Plan Name');

    // Description — rich text contenteditable (.pe-editor)
    if (cfg.description) {
      const editor = this.page.locator('.pe-editor[contenteditable="true"], [contenteditable="true"]').first();
      if (await editor.isVisible().catch(() => false)) {
        await editor.click({ force: true }).catch(() => {});
        await editor.evaluate((el, txt) => { (el as HTMLElement).innerText = txt; }, cfg.description).catch(async () => {
          await editor.pressSequentially(cfg.description, { delay: 15 }).catch(() => {});
        });
        await editor.evaluate((el) => el.dispatchEvent(new Event('input', { bubbles: true }))).catch(() => {});
        this.log(`  ✓ Description = "${cfg.description}"`);
      }
    }

    // MARKETPLACE (right after Description): check "Publish in Marketplace",
    // then enter the Category ("Enter New / Select Category" = #_r_u0_).
    await this.checkSubPlanCheckboxByLabel('Publish in Marketplace');
    await this.waitDomSettled(200, 500);
    if (cfg.marketplaceCategory) {
      // Category input: #_r_u0_ — MUI Autocomplete combobox, maxlength=30
      // (distinct from Publishment maxlength=60 and Plan Name maxlength=100).
      const catInput = this.page.locator(
        '#_r_u0_, input.MuiAutocomplete-input[maxlength="30"][role="combobox"], input[maxlength="30"][role="combobox"]'
      ).first();
      await catInput.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
      if (await catInput.isVisible().catch(() => false)) {
        await catInput.scrollIntoViewIfNeeded().catch(() => {});
        await catInput.click({ force: true }).catch(() => {});
        await catInput.fill('').catch(() => {});
        await catInput.pressSequentially(cfg.marketplaceCategory, { delay: 50 }).catch(async () => {
          await catInput.fill(cfg.marketplaceCategory).catch(() => {});
        });
        await catInput.evaluate((el) => {
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }).catch(() => {});
        await this.waitDomSettled(200, 500);
        // "Enter New / Select Category": pick a matching option if present, else
        // press Enter to commit the new value.
        const opt = this.page.locator(
          `li[role="option"]:text-is("${cfg.marketplaceCategory}"), .MuiAutocomplete-popper li:has-text("${cfg.marketplaceCategory}")`
        ).first();
        if (await opt.isVisible().catch(() => false)) await opt.click().catch(() => {});
        else await catInput.press('Enter').catch(() => {});
        await this.waitDomSettled(200, 500);
        const v = await catInput.inputValue().catch(() => '');
        this.log(`  ✓ Marketplace Category = "${v || cfg.marketplaceCategory}"`);
      } else {
        this.log('  ⚠ Marketplace Category input (#_r_u0_) not found');
      }
    }

    // MARKETPLACE TYPE defaults to SaaSOps (already selected) — leave as-is.
    // MAP TO SAASBOX (#resourceid) defaults to a SaaSBox — leave as-is.

    // BILLING SETUP dropdowns — select by their aria-labelledby ids.
    //   Billing Method  → #recurringbillingmodeid  (default "Prepaid")
    //   Payment Gateway → #paymentspecid           (empty → must select)
    //   Currency        → #currencyid              (empty → must select)
    if (cfg.billingMethod) await this.selectSubPlanDropdown('recurringbillingmodeid', cfg.billingMethod, 'Billing Method');
    if (cfg.paymentGateway) await this.selectSubPlanDropdown('paymentspecid', cfg.paymentGateway, 'Payment Gateway');
    if (cfg.currency) await this.selectSubPlanDropdown('currencyid', cfg.currency, 'Currency');

    // Setup Fee / Recurring every / Recurring Cost — decimal inputs. The first
    // two share id _r_h4_ (duplicate), Recurring Cost is _r_h8_. Fill the three
    // "inputmode=decimal" inputs positionally: [0]=Setup Fee, [1]=Recurring
    // every (period value), [2]=Recurring Cost.
    await this.fillSubPlanBillingNumbers(cfg.setupFee, cfg.recurringPeriod, cfg.recurringCost);

    // Checkboxes (BILLING PERIOD END DATE / REFUND / VALIDITY / AUTO-RENEWAL)
    //   - Billing Period End Date "yes"  → check "Show Billing Period End Date"
    //   - Subscription Validity "NO"     → leave "Never Expires" (default)
    //   - Manage Auto-Renewal "NO"       → leave unchecked
    if (/^y(es)?$/i.test(cfg.billingPeriodEndDate || '')) {
      await this.checkSubPlanCheckboxByLabel('Show Billing Period End Date');
    }

    this.log('✓ General Information filled — clicking Save');

    // 4. Click Save (bottom-right) to create the plan. The backend sometimes
    //    returns a TRANSIENT error toast ("Cannot invoke ... httpResponse is
    //    null"). On that error we RETRY the Save a few times.
    const saveBtn = this.page.locator('button:has-text("Save")').last();
    const maxSaveTries = 4;
    for (let tryNo = 1; tryNo <= maxSaveTries; tryNo++) {
      // Wait for Save to be clickable (fast poll; resolves the moment it's ready).
      const ready = await this.waitUntil(async () =>
        (await saveBtn.isVisible().catch(() => false)) && (await saveBtn.isEnabled().catch(() => false)),
        30000, 300);
      if (!ready) { this.log('  ⚠ Save button not ready'); return; }

      await saveBtn.scrollIntoViewIfNeeded().catch(() => {});
      await saveBtn.click({ force: true }).catch(() => {});
      await this.waitDomSettled(300, 800);
      this.log(`  ✓ Clicked Save (attempt ${tryNo}/${maxSaveTries})`);

      // A confirmation popup appears — click Confirm/Create/Yes to finalize.
      await this.confirmSubscriptionPlanCreate();
      await this.page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});

      // Check for the transient backend error toast.
      const hadError = await this.hasTransientBackendError();
      if (!hadError) {
        this.log('  ✓ Subscription plan submitted');
        return;
      }

      this.log(`  ⚠ Transient backend error on Save (attempt ${tryNo}) — dismissing and retrying`);
      await this.dismissErrorToast();
      await this.waitDomSettled(500, 2000);
    }

    this.log(`  ⚠ Subscription plan Save kept failing after ${maxSaveTries} attempts`);
  }

  /**
   * Detect a TRANSIENT backend error toast (e.g. the "Cannot invoke
   * org.apache.http.HttpResponse.getStatusLine() because httpResponse is null"
   * or a generic server/500 error) that warrants a retry rather than a hard
   * failure.
   */
  private async hasTransientBackendError(): Promise<boolean> {
    return await this.page.evaluate(() => {
      const b = (document.body.innerText || '').toLowerCase();
      return /httpresponse is null|cannot invoke .*getstatusline|internal server error|something went wrong|request failed|unexpected error|status code 5\d\d/.test(b);
    }).catch(() => false);
  }

  /** Dismiss a visible error toast/snackbar (click its × / close control). */
  private async dismissErrorToast(): Promise<void> {
    const closeBtn = this.page.locator(
      '.MuiAlert-root button, [role="alert"] button, .Toastify__close-button, ' +
      'button[aria-label="Close"], button[aria-label="close"]'
    ).first();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click({ force: true }).catch(() => {});
    } else {
      // Toasts usually auto-dismiss; wait for it to clear.
      await this.waitUntil(async () => !(await this.hasTransientBackendError()), 8000, 500).catch(() => {});
    }
  }

  /**
   * After creating the plan, the form redirects to the SUMMARY tab which shows
   * the "Registration URL" (the provisioning URL used for tenant creation).
   * Wait for it, capture it, and open it in a NEW browser tab. Returns the URL.
   */
  async captureAndOpenRegistrationUrl(timeoutMs: number = 60000): Promise<string> {
    this.log('Waiting for Summary page / Registration URL');

    let url = '';
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      url = await this.page.evaluate(() => {
        const body = document.body.innerText;
        const m = body.match(/https?:\/\/[^\s]+provision[^\s]*/i);
        if (m) return m[0];
        const a = Array.from(document.querySelectorAll('a[href*="provision"]'))
          .map(el => (el as HTMLAnchorElement).href)[0];
        return a || '';
      }).catch(() => '');
      if (url) break;
      await this.waitDomSettled(400, 2000);
    }

    if (!url) {
      this.log('⚠ Registration URL not found on Summary page');
      return '';
    }
    this.log(`✓ Registration URL: ${url}`);

    const context = this.page.context();
    const newTab = await context.newPage();
    await newTab.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch((e) =>
      this.log(`⚠ New tab navigation issue: ${e}`));
    await newTab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    this.log('✓ Opened Registration URL in a new tab');

    this.registrationTab = newTab;
    this.registrationUrl = url;
    return url;
  }

  /** The Registration (provisioning) URL captured from the Summary page. */
  public registrationUrl = '';
  /** The new tab opened at the Registration URL (for tenant creation). */
  public registrationTab: Page | null = null;

  /**
   * Fill the tenant Registration ("Welcome Aboard") page on the registration
   * tab, accept the terms, and click "Create My Account".
   * Fields: Account Name, Country (dropdown), Username, Password, Confirm
   * Password, agreement checkbox.
   */
  async fillTenantRegistration(cfg: {
    accountName: string; country: string; username: string; password: string;
    email?: string; challengeQuestion?: string; challengeAnswer?: string;
  }): Promise<boolean> {
    const tab = this.registrationTab;
    if (!tab) { this.log('⚠ No registration tab available'); return false; }
    this.log(`Filling tenant registration — account:"${cfg.accountName}" country:"${cfg.country}" user:"${cfg.username}"`);
    await tab.bringToFront().catch(() => {});
    await tab.waitForLoadState('domcontentloaded', { timeout: 30000 }).catch(() => {});
    await tab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});

    const fill = async (selectors: string[], value: string, label: string) => {
      if (!value) return;
      for (const sel of selectors) {
        const inp = tab.locator(sel).first();
        if (await inp.isVisible().catch(() => false)) {
          await inp.scrollIntoViewIfNeeded().catch(() => {});
          await inp.click({ force: true }).catch(() => {});
          await inp.fill('').catch(() => {});
          await inp.pressSequentially(value, { delay: 25 }).catch(async () => { await inp.fill(value).catch(() => {}); });
          this.log(`  ✓ ${label} = "${label.toLowerCase().includes('password') ? '••••' : value}"`);
          return;
        }
      }
      this.log(`  ⚠ ${label} field not found`);
    };

    // Account Name
    await fill(['input[placeholder*="account name" i]', 'input[name*="account" i]'], cfg.accountName, 'Account Name');

    // Country — dropdown ("Select country"). Click and pick the matching option.
    if (cfg.country) {
      const countryCtl = tab.locator(
        'input[placeholder*="Select country" i], [role="combobox"]:has-text("Select country"), ' +
        'div.MuiSelect-select, [role="combobox"], select'
      ).first();
      if (await countryCtl.isVisible().catch(() => false)) {
        await countryCtl.click({ force: true }).catch(() => {});
        await tab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
        // Type to filter if it's a searchable autocomplete.
        await tab.keyboard.type(cfg.country, { delay: 40 }).catch(() => {});
        await tab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
        const picked = await tab.evaluate((c) => {
          const n = (s: string) => (s || '').trim().toLowerCase();
          const want = n(c);
          const opts = Array.from(document.querySelectorAll('li[role="option"], .MuiMenu-list li, li, option'));
          let el = opts.find(o => n(o.textContent || '') === want) as HTMLElement | undefined;
          if (!el) el = opts.find(o => n(o.textContent || '').includes(want)) as HTMLElement | undefined;
          if (el) { el.click(); return el.textContent?.trim() || ''; }
          return '';
        }, cfg.country).catch(() => '');
        if (picked) this.log(`  ✓ Country = "${picked}"`);
        else { await tab.keyboard.press('Enter').catch(() => {}); this.log(`  Country: typed "${cfg.country}" (no option matched — pressed Enter)`); }
        await tab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
      } else {
        this.log('  ⚠ Country dropdown not found');
      }
    }

    // Username
    await fill(['input[placeholder*="username" i]', 'input[name*="user" i]', 'input[type="email"]'], cfg.username, 'Username');

    // Password + Confirm Password
    const pwInputs = tab.locator('input[type="password"]');
    const pwCount = await pwInputs.count().catch(() => 0);
    if (cfg.password && pwCount >= 1) {
      await pwInputs.nth(0).fill(cfg.password).catch(() => {});
      this.log('  ✓ Password = "••••"');
    }
    if (cfg.password && pwCount >= 2) {
      await pwInputs.nth(1).fill(cfg.password).catch(() => {});
      this.log('  ✓ Confirm Password = "••••"');
    }

    // Email
    await fill(['input[placeholder*="email" i]', 'input[type="email"]', 'input[name*="email" i]'], cfg.email, 'Email');

    // Challenge Question
    await fill(
      ['input[placeholder*="challenge question" i]', 'input[placeholder*="question" i]', 'input[name*="question" i]'],
      cfg.challengeQuestion, 'Challenge Question'
    );

    // Challenge Answer
    await fill(
      ['input[placeholder*="challenge answer" i]', 'input[placeholder*="answer" i]', 'input[name*="answer" i]'],
      cfg.challengeAnswer, 'Challenge Answer'
    );

    // Agreement checkbox — "I agree to the End User License Agreement...".
    // Clicking it opens the EULA popup which must be scrolled + accepted.
    const agree = tab.locator('input[type="checkbox"]').first();
    if (await agree.isVisible().catch(() => false)) {
      const checked = await agree.isChecked().catch(() => false);
      if (!checked) { await agree.click({ force: true }).catch(() => {}); }
      this.log('  ✓ Agreement checkbox clicked');
    }
    await tab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});

    // EULA & Privacy Policy popup: click "Scroll Down to Accept" (the down
    // chevron) repeatedly until the "Accept" button becomes ENABLED, then click
    // Accept.
    await this.acceptEulaPopup(tab);

    // Click "Create My Account". If "account/tenant name already exists", bump
    // the Account Name +1 and resubmit (retry up to 4 times).
    let currentAccount = cfg.accountName;
    for (let attempt = 0; attempt < 4; attempt++) {
      const createBtn = tab.locator(
        'button.tp-btn:has-text("Create My Account"), button:has-text("Create My Account"), ' +
        'button:has-text("Create Account")'
      ).first();
      let clicked = false;
      const start = Date.now();
      while (Date.now() - start < 20000) {
        const visible = await createBtn.isVisible().catch(() => false);
        const enabled = visible ? await createBtn.isEnabled().catch(() => false) : false;
        if (visible && enabled) {
          await createBtn.scrollIntoViewIfNeeded().catch(() => {});
          await createBtn.click({ force: true }).catch(() => {});
          clicked = true;
          await tab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
          break;
        }
        await tab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
      }
      if (!clicked) { this.log('  ⚠ Create My Account button not ready'); return false; }

      // Check for a duplicate account-name error on the registration tab.
      const dup = await tab.evaluate(() => {
        const b = document.body.innerText.toLowerCase();
        return /already exist|already taken|already in use|name exists|must be unique|is taken/.test(b);
      }).catch(() => false);

      if (!dup) {
        await tab.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
        this.log('  ✓ Clicked Create My Account — tenant submitted');
        return true;
      }

      // Duplicate → bump Account Name +1 and refill it.
      currentAccount = this.incrementName(currentAccount);
      this.log(`  ⚠ Account name exists — retrying as "${currentAccount}"`);
      const acctInput = tab.locator('input[placeholder*="account name" i], input[name*="account" i]').first();
      if (await acctInput.isVisible().catch(() => false)) {
        await acctInput.click({ force: true }).catch(() => {});
        await acctInput.fill('').catch(() => {});
        await acctInput.pressSequentially(currentAccount, { delay: 25 }).catch(async () => { await acctInput.fill(currentAccount).catch(() => {}); });
      }
      await tab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    }
    this.log('  ⚠ Tenant could not be created after duplicate retries');
    return false;
  }

  /**
   * Handle the EULA & Privacy Policy popup: click the "Scroll Down to Accept"
   * chevron until the "Accept" button is enabled, then click Accept.
   */
  private async acceptEulaPopup(tab: Page): Promise<void> {
    // Wait for the popup to appear.
    const popupPresent = await tab.evaluate(() =>
      /end user license agreement|eula|privacy policy/i.test(document.body.innerText)
      && !!Array.from(document.querySelectorAll('button')).find(b => /accept|scroll down to accept/i.test(b.textContent || ''))
    ).catch(() => false);
    if (!popupPresent) { this.log('  (no EULA popup appeared)'); return; }
    this.log('  EULA popup — scrolling to accept');

    // The "Accept" text button is DISABLED until the EULA is scrolled to the
    // bottom. The scroll control is the DOWN-CHEVRON icon button (svg path
    // "M16.59 8.59 ..."). We also scroll the dialog content directly.
    const acceptBtn = tab.locator('button:has-text("Accept")').first();

    const start = Date.now();
    while (Date.now() - start < 60000) {
      // Accept enabled? click it and finish.
      const accVisible = await acceptBtn.isVisible().catch(() => false);
      const accEnabled = accVisible ? await acceptBtn.isEnabled().catch(() => false) : false;
      if (accVisible && accEnabled) {
        await acceptBtn.scrollIntoViewIfNeeded().catch(() => {});
        await acceptBtn.click({ force: true }).catch(() => {});
        await tab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
        this.log('  ✓ Clicked Accept (EULA)');
        return;
      }

      // Scroll the EULA: (a) click the down-chevron icon button, AND (b) scroll
      // the dialog content to the bottom — whichever works enables Accept.
      const chevronClicked = await tab.evaluate(() => {
        // Find the chevron IconButton by its svg path (down arrow).
        const btns = Array.from(document.querySelectorAll('button')) as HTMLButtonElement[];
        const chevron = btns.find(b => {
          const p = b.querySelector('svg path');
          const d = p?.getAttribute('d') || '';
          return d.includes('16.59 8.59') || d.includes('M16.59 8.59');
        });
        if (chevron && !chevron.disabled) { chevron.click(); return true; }
        return false;
      }).catch(() => false);

      // Scroll the dialog's scrollable content to the bottom as well.
      await tab.evaluate(() => {
        const dlg = document.querySelector('[role="dialog"], .MuiDialog-root, .MuiPaper-root') as HTMLElement | null;
        if (!dlg) return;
        // Scroll every scrollable descendant to bottom.
        const all = [dlg, ...Array.from(dlg.querySelectorAll('*'))] as HTMLElement[];
        for (const el of all) {
          if (el.scrollHeight > el.clientHeight + 10) el.scrollTop = el.scrollHeight;
        }
      }).catch(() => {});

      if (!chevronClicked) {
        // Also try wheel-scrolling over the dialog center.
        const box = await tab.locator('[role="dialog"], .MuiDialog-root, .MuiPaper-root').first().boundingBox().catch(() => null);
        if (box) {
          await tab.mouse.move(box.x + box.width / 2, box.y + box.height / 2).catch(() => {});
          await tab.mouse.wheel(0, 800).catch(() => {});
        }
      }
      await tab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    }
    this.log('  ⚠ EULA Accept did not become enabled');
  }

  /**
   * Handle the confirmation popup after Save on the subscription plan form.
   * Clicks "Confirm Create" / "Confirm" / "Create" / "Yes".
   */
  private async confirmSubscriptionPlanCreate(): Promise<void> {
    const confirmBtn = this.page.locator(
      'button:has-text("Confirm & Create"), button:has-text("Confirm Create"), ' +
      'button:has-text("Confirm"), button:has-text("Create"), button:has-text("Yes")'
    ).last();
    const start = Date.now();
    while (Date.now() - start < 15000) {
      const visible = await confirmBtn.isVisible().catch(() => false);
      const enabled = visible ? await confirmBtn.isEnabled().catch(() => false) : false;
      if (visible && enabled) {
        const txt = ((await confirmBtn.textContent().catch(() => '')) ?? '').trim();
        await confirmBtn.scrollIntoViewIfNeeded().catch(() => {});
        await confirmBtn.click({ force: true }).catch(() => {});
        await this.waitDomSettled(300, 800);
        this.log(`  ✓ Clicked confirmation "${txt || 'Confirm Create'}"`);
        return;
      }
      await this.waitDomSettled(300, 1000);
    }
    this.log('  (no confirmation popup appeared)');
  }

  /** Fill a subscription-plan text input by selector, firing React events. */
  private async fillSubPlanInput(selector: string, value: string, label: string): Promise<void> {
    if (!value) return;
    const input = this.page.locator(selector).first();
    if (!(await input.isVisible().catch(() => false))) { this.log(`  ⚠ ${label} input not found`); return; }
    await input.scrollIntoViewIfNeeded().catch(() => {});
    await input.click({ force: true }).catch(() => {});
    await input.fill('').catch(() => {});
    await input.pressSequentially(value, { delay: 30 }).catch(async () => { await input.fill(value).catch(() => {}); });
    await input.evaluate((el) => {
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }).catch(() => {});
    await this.waitDomSettled(200, 500);
    // Autocomplete (Publishment Name) — pick the matching option if a list opened.
    const opt = this.page.locator(`li[role="option"]:text-is("${value}"), .MuiAutocomplete-popper li:has-text("${value}")`).first();
    if (await opt.isVisible().catch(() => false)) { await opt.click().catch(() => {}); }
    this.log(`  ✓ ${label} = "${value}"`);
  }

  /** Select a subscription-plan MUI dropdown by its combobox id + option text. */
  private async selectSubPlanDropdown(comboId: string, value: string, label: string): Promise<void> {
    const combo = this.page.locator(`#${comboId}`).first();
    if (!(await combo.isVisible().catch(() => false))) { this.log(`  ⚠ ${label} dropdown (#${comboId}) not found`); return; }
    const norm = (s: string) => s.replace(/[_\s]+/g, ' ').trim().toLowerCase();
    const cur = norm(((await combo.textContent().catch(() => '')) ?? ''));
    const want = norm(value);

    // SKIP if already matching (case/underscore-insensitive, or one contains
    // the other). This avoids opening the dropdown unnecessarily (which can
    // freeze if the option click is flaky).
    if (cur && (cur === want || cur.includes(want) || want.includes(cur))) {
      this.log(`  ${label} already "${cur}" — no change`);
      return;
    }

    await combo.scrollIntoViewIfNeeded().catch(() => {});
    await combo.click({ force: true }).catch(() => {});
    await this.waitDomSettled(200, 500);

    // Wait briefly for the menu options to render, then pick.
    const optionLoc = this.page.locator('li[role="option"], .MuiMenu-list li');
    for (let i = 0; i < 5; i++) {
      if (await optionLoc.count().catch(() => 0) > 0) break;
      await this.waitDomSettled(200, 500);
    }
    const picked = await this.page.evaluate((val) => {
      const n = (s: string) => s.replace(/[_\s]+/g, ' ').trim().toLowerCase();
      const w = n(val);
      const opts = Array.from(document.querySelectorAll('li[role="option"], .MuiMenu-list li'));
      let el = opts.find(o => n(o.textContent || '') === w) as HTMLElement | undefined;
      if (!el) el = opts.find(o => n(o.textContent || '').includes(w) || w.includes(n(o.textContent || ''))) as HTMLElement | undefined;
      if (el) { el.click(); return el.textContent?.trim() || ''; }
      return '';
    }, value).catch(() => '');

    if (picked) {
      this.log(`  ✓ ${label} = "${picked}"`);
    } else {
      // Close the menu so it can't block subsequent steps (avoid freeze).
      await this.page.keyboard.press('Escape').catch(() => {});
      await this.page.mouse.click(5, 5).catch(() => {}); // click away to dismiss
      this.log(`  ⚠ ${label} option "${value}" not found — kept current, menu closed`);
    }
    await this.waitDomSettled(150, 400);
  }

  /**
   * Fill the billing numbers. The BILLING SETUP row has decimal inputs:
   *   Setup Fee (first), then the Recurring block (period count + Monthly
   *   dropdown), then Recurring Cost (last). "Recurring Period" here is the
   *   dropdown value "Monthly" (NOT a number). So we fill:
   *     - Setup Fee      → the FIRST decimal input
   *     - Recurring Cost → the LAST decimal input
   *     - Recurring Period ("Monthly") → the period dropdown (if present)
   */
  private async fillSubPlanBillingNumbers(setupFee: string, recurringPeriod: string, recurringCost: string): Promise<void> {
    const decimals = this.page.locator('input[inputmode="decimal"]');
    const count = await decimals.count().catch(() => 0);
    this.log(`  (billing decimal inputs: ${count})`);

    // Setup Fee → first decimal input.
    if (setupFee && count >= 1) {
      await this.setInputValue(decimals.first(), setupFee);
      this.log(`  ✓ Setup Fee = "${setupFee}"`);
    }

    // Recurring Cost → LAST decimal input (distinct from Setup Fee).
    if (recurringCost && count >= 2) {
      await this.setInputValue(decimals.nth(count - 1), recurringCost);
      this.log(`  ✓ Recurring Cost = "${recurringCost}"`);
    } else if (recurringCost && count === 1) {
      this.log('  ⚠ Only one decimal input found — cannot fill Recurring Cost separately');
    }

    // Recurring Period ("Monthly") — a dropdown, not a number. Select it if a
    // period dropdown is present and differs from the current value.
    if (recurringPeriod && recurringPeriod.toLowerCase() !== 'monthly') {
      // Find a combobox whose current text looks like a period (Monthly/Yearly…)
      const periodCombo = this.page.locator(
        'div.MuiSelect-select[role="combobox"]:has-text("Monthly"), [role="combobox"]:has-text("Monthly")'
      ).first();
      if (await periodCombo.isVisible().catch(() => false)) {
        await periodCombo.click({ force: true }).catch(() => {});
        await this.waitDomSettled(200, 500);
        const opt = this.page.locator(`li[role="option"]:has-text("${recurringPeriod}"), [role="option"]:has-text("${recurringPeriod}")`).first();
        if (await opt.isVisible().catch(() => false)) { await opt.click().catch(() => {}); this.log(`  ✓ Recurring Period = "${recurringPeriod}"`); }
        else await this.page.keyboard.press('Escape').catch(() => {});
      }
    } else {
      this.log('  Recurring Period left at default (Monthly)');
    }
  }

  /**
   * Check a subscription-plan checkbox by its nearby label text. The checkbox
   * often has aria-label="controlled" (not the visible text), and the label
   * text ("Publish in Marketplace") sits as a sibling — so we locate the text
   * element and find the checkbox in its containing row.
   */
  private async checkSubPlanCheckboxByLabel(labelText: string): Promise<void> {
    const result = await this.page.evaluate((lbl) => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const want = norm(lbl);

      // 1. MuiFormControlLabel / label whose text includes the wanted text.
      const labels = Array.from(document.querySelectorAll('label.MuiFormControlLabel-root, label'));
      let cb = labels.find(l => norm(l.textContent || '').includes(want))
        ?.querySelector('input[type="checkbox"]') as HTMLInputElement | undefined;

      // 2. Otherwise find the text node element, walk up to a container that
      //    holds a checkbox.
      if (!cb) {
        const textEl = Array.from(document.querySelectorAll('span, p, div, label'))
          .find(e => norm(e.textContent || '') === want
            || (norm(e.textContent || '').includes(want) && (e.textContent || '').length < want.length + 30));
        if (textEl) {
          let p: HTMLElement | null = textEl as HTMLElement;
          for (let i = 0; i < 5 && p; i++) {
            const found = p.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
            if (found) { cb = found; break; }
            p = p.parentElement;
          }
        }
      }

      if (!cb) return 'not-found';
      if (cb.checked) return 'already-checked';
      cb.click();
      return cb.checked ? 'checked' : 'click-failed';
    }, labelText).catch(() => 'error');
    this.log(`  ${result === 'checked' || result === 'already-checked' ? '✓' : '⚠'} Checkbox "${labelText}": ${result}`);
  }

  /** Click the "+" (Create New Plan) icon on the Subscription Plan page. */
  private async clickAddSubscriptionPlan(): Promise<void> {
    // Exact button: aria-label="Create New Plan".
    const addBtn = this.page.locator(
      'button[aria-label="Create New Plan"], button[aria-label*="Create New Plan" i], ' +
      'button[aria-label*="new plan" i], button[aria-label*="add" i]'
    ).first();

    if (await addBtn.isVisible().catch(() => false)) {
      await addBtn.scrollIntoViewIfNeeded().catch(() => {});
      await addBtn.click({ force: true });
      await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await this.waitDomSettled(300, 800);
      this.log('Clicked "Create New Plan" (+)');
      return;
    }

    // Fallback: find the icon button via its aria-label in the DOM.
    const clicked = await this.page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const plus = btns.find(b => /create new plan|new plan|add/i.test(b.getAttribute('aria-label') || ''));
      if (plus) { (plus as HTMLButtonElement).click(); return true; }
      return false;
    }).catch(() => false);
    this.log(`"Create New Plan" (+) clicked (fallback): ${clicked}`);
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await this.waitDomSettled(300, 800);
  }

  /** Fill the rich-text Description editor (contenteditable body). */
  private async fillRichTextDescription(text: string): Promise<void> {
    this.log('Filling Description (rich text)');
    const editor = this.page.locator(
      '[contenteditable="true"], .ql-editor, .tox-edit-area iframe, textarea[placeholder*="Details"]'
    ).first();
    if (await editor.isVisible().catch(() => false)) {
      await editor.click({ force: true }).catch(() => {});
      await editor.fill(text).catch(async () => {
        await editor.pressSequentially(text, { delay: 20 }).catch(() => {});
      });
      await this.waitDomSettled(200, 500);
    } else {
      this.log('⚠ Description editor not found');
    }
  }

  /**
   * Fill a field by label if it's a text input, or select it if it's a
   * dropdown. Tolerant of either control type.
   */
  private async fillOrSelectField(label: string, value: string): Promise<void> {
    // First try to fill as a text input via nearby-label matching.
    const filled = await this.fillByNearbyLabel(label, value);
    if (filled) {
      this.log(`✓ ${label} = "${value}" (input)`);
      return;
    }
    // Otherwise try selecting it as a dropdown value.
    await this.selectDropdownByValue(value).catch(() => {});
    this.log(`  ${label}: attempted dropdown select "${value}"`);
  }
}
