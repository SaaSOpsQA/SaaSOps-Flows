import { Page, Locator } from '@playwright/test';
import { FlowPage } from '../flow.page';
import { FlowStepDef } from '../flow.types';

/**
 * CloudAccountPage — Register Cloud Account step: account selection/creation, sync, VM selection.
 */
export class CloudAccountPage extends FlowPage {
  // Backend cloud-account list — captured from the app's own network call so we
  // can read existing accounts WITHOUT opening the UI dropdown.
  //   Endpoint: GET /opsapi/cloud/provideraccount/?account=<id>&provider=azurearm...
  // We store the last seen request URL + XML body as the page makes them.
  protected _providerAccountUrl: string = '';

  protected _providerAccountXml: string = '';

  constructor(page: Page, flowSteps: FlowStepDef[]) {
    super(page, flowSteps);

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
  protected async waitForCloudAccountSectionReady(timeoutMs = 60000): Promise<boolean> {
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
  protected async ensureEndpointFilled(endpoint: string): Promise<void> {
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
  protected async nextIncrementedAccountName(baseName: string): Promise<string> {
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
  protected async readAllAccountNames(): Promise<string[]> {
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
  protected async readAccountNamesFromBackend(): Promise<string[]> {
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
  protected async buildProviderAccountUrl(): Promise<string> {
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
  protected async hasAnyVmRow(): Promise<boolean> {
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
  protected async hasExistingCloudAccount(): Promise<boolean> {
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
  protected async getExistingAccountNames(): Promise<string[]> {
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
  protected async ensureRegisterCloudSectionReady(maxReopens: number = 2): Promise<boolean> {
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
  protected async reopenRegisterCloudSection(): Promise<void> {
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
  protected async isVmConfirmed(vmName: string): Promise<boolean> {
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
  protected async selectLastAccountInDropdown(): Promise<void> {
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
   * Wait until any "sync in progress" / loading state on the Register Cloud
   * page has finished, so the account dropdown is ready to interact with.
   */
  protected async waitForSyncIdle(): Promise<void> {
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
  protected pickLatestAccount(accounts: string[]): string {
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
  protected accountSuffixNumber(name: string): number {
    const m = name.match(/(\d+)$/);
    return m ? parseInt(m[1]) : 0;
  }

  /** Name of the account last selected (set by selectLastAccountInDropdown) */
  protected lastSelectedAccountName = '';

  /** Get the name of the last account that was selected */
  protected async getLastAccountName(): Promise<string> {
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
  protected async waitForVmListReady(): Promise<void> {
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
  protected async clickSync(): Promise<void> {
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
  protected async findAvailableVm(): Promise<string> {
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
  protected async selectVmByName(vmName: string): Promise<void> {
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
  protected async selectAccountInDropdown(accountName: string): Promise<void> {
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
  protected incrementAccountName(name: string): string {
    const match = name.match(/^(.*?)(\d+)$/);
    if (match) {
      return match[1] + (parseInt(match[2]) + 1);
    }
    return name + '1';
  }

  /** Click Proceed to Setup SaaSOps and handle the Confirm Setup popup */
  protected async proceedToSetupSaasOps(): Promise<void> {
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
  protected async waitForAcquisitionComplete(): Promise<void> {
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
}
