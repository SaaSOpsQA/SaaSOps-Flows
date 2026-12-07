import { Page, Locator } from '@playwright/test';
import { FlowPage } from '../flow.page';
import { HealCandidate } from '../../../utils/self-healing-locator';
import { FlowStepDef } from '../flow.types';

/**
 * ProfilePage — SaaS Operations navigation + profile selection/creation (flow chooser, group/app names).
 */
export class ProfilePage extends FlowPage {
  // ─── Self-healing candidate strategies for critical locators ─────────────────
  // Ordered lists (primary first). If the primary breaks the engine auto-falls
  // back AND persists the working strategy to reports/healed-locators.json.
  protected readonly saasOpsMenuCandidates: HealCandidate[] = [
    { by: 'css', value: '#menuCLinkForm\\:appsaascCmdLink' },
    { by: 'text', value: 'SaaS Operation' },
    { by: 'css', value: 'a:has-text("SaaS Operation")' },
    { by: 'css', value: 'li:has-text("SaaS Operation")' },
  ];

  protected readonly createProfileCandidates: HealCandidate[] = [
    { by: 'role', value: 'button', name: 'Create Profile' },
    { by: 'css', value: 'button:has-text("Create Profile")' },
    { by: 'text', value: 'Create Profile' },
  ];

  protected readonly groupNameCandidates: HealCandidate[] = [
    { by: 'css', value: '#profilecreationForm\\:existingClustername_input' },
    { by: 'placeholder', value: 'Type or select a group name' },
    { by: 'placeholder', value: 'Enter/Select Group' },
  ];

  protected readonly applicationNameCandidates: HealCandidate[] = [
    { by: 'css', value: '#profilecreationForm\\:existingAppusername_input' },
    { by: 'placeholder', value: 'Type or select an application name' },
    { by: 'placeholder', value: 'Enter/Select Application' },
  ];

  protected readonly createAppProfileCandidates: HealCandidate[] = [
    { by: 'css', value: '#profilecreationForm\\:create_application_profile_sidebar' },
    { by: 'role', value: 'button', name: 'Create Application Profile' },
    { by: 'css', value: 'button:has-text("Create Application Profile")' },
  ];

  // Lazily-resolved self-healing locators (resolved at action time).
  protected saasOperationsMenu(): Promise<Locator> {
    return this.healLocator('saasOps.menu', this.saasOpsMenuCandidates);
  }

  protected createProfileButton(): Promise<Locator> {
    return this.healLocator('saasOps.createProfile', this.createProfileCandidates);
  }

  protected groupNameInput(): Promise<Locator> {
    return this.healLocator('profile.groupName', this.groupNameCandidates);
  }

  protected applicationNameInput(): Promise<Locator> {
    return this.healLocator('profile.applicationName', this.applicationNameCandidates);
  }

  protected createApplicationProfileButton(): Promise<Locator> {
    return this.healLocator('profile.createAppProfile', this.createAppProfileCandidates);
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
  protected async selectManagedApplicationModel(): Promise<void> {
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
  protected async scrollDrawerToElement(target: Locator): Promise<void> {
    await target.evaluate((el) => {
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' as ScrollBehavior });
    }).catch(() => {});
    await this.waitDomSettled(200, 500);
  }
}
