import { Page } from '@playwright/test';
import { FlowPage } from '../flow.page';
import { FlowStepDef } from '../flow.types';

/**
 * SubscriptionPlanStepPage — Subscription Plan step (inside the flow diagram).
 */
export class SubscriptionPlanStepPage extends FlowPage {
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
   * Handle the confirmation popup after Save on the subscription plan form.
   * Clicks "Confirm Create" / "Confirm" / "Create" / "Yes".
   */
  protected async confirmSubscriptionPlanCreate(): Promise<void> {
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
  protected async fillSubPlanInput(selector: string, value: string, label: string): Promise<void> {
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
  protected async selectSubPlanDropdown(comboId: string, value: string, label: string): Promise<void> {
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
  protected async fillSubPlanBillingNumbers(setupFee: string, recurringPeriod: string, recurringCost: string): Promise<void> {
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
  protected async checkSubPlanCheckboxByLabel(labelText: string): Promise<void> {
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
  protected async clickAddSubscriptionPlan(): Promise<void> {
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
  protected async fillRichTextDescription(text: string): Promise<void> {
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
  protected async fillOrSelectField(label: string, value: string): Promise<void> {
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
