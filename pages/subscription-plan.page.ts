import { Page, Locator } from '@playwright/test';
import { BasePage } from './base.page';

export interface SubscriptionPlanFormData {
  planName: string;
  description: string;
  marketplace: string;
  billingMethod: string;
  paymentGateway: string;
  currency: string;
  setupFee: string;
  recurringPeriod: string;
  recurringCost: string;
  billingPeriodEndDate: boolean;
  refundPolicy: boolean;
  subscriptionValidity: boolean;
  autoRenewal: boolean;
  visibility: string;
  startDate: string;
  // Trial sub-options (when subscriptionValidity is true / "Allow Trail")
  trialPeriodDays?: string;
  trialCost?: string;
  validityPeriodDays?: string;
  validityAction?: string;
}

/**
 * SubscriptionPlanPage — Page Object for creating Subscription Plans.
 *
 * Form field IDs (from inspection):
 * - Plan Name: #_r_12_
 * - Setup Fee: #_r_1f_
 * - Recurring Cost: #_r_1j_
 * - Billing Method dropdown: #recurringbillingmodeid
 * - Payment Gateway dropdown: #paymentspecid
 * - Currency dropdown: #currencyid
 * - Recurring every dropdown: #recurringperiodtypeid
 * - Marketplace radio: name="_r_11_" (SaaSOps/Azure/AWS/IBM)
 * - Save button: button:has-text("Save")
 */
export class SubscriptionPlanPage extends BasePage {
  // ─── Create Plan Button ────────────────────────────────────────────────────

  private readonly createPlanButton: Locator;

  // ─── Plan Form Fields ──────────────────────────────────────────────────────

  private readonly planNameInput: Locator;
  private readonly setupFeeInput: Locator;
  private readonly recurringCostInput: Locator;

  // ─── MUI Dropdowns ─────────────────────────────────────────────────────────

  private readonly billingMethodDropdown: Locator;
  private readonly paymentGatewayDropdown: Locator;
  private readonly currencyDropdown: Locator;
  private readonly recurringPeriodDropdown: Locator;

  // ─── Buttons ───────────────────────────────────────────────────────────────

  private readonly saveButton: Locator;
  private readonly resetButton: Locator;

  // ─── Constructor ───────────────────────────────────────────────────────────

  constructor(page: Page) {
    super(page);

    // + button to create a new plan (MUI small icon button — use last to skip sidebar icons)
    this.createPlanButton = page.locator('.MuiIconButton-sizeSmall').last();

    // Text inputs
    this.planNameInput = page.locator('#_r_12_');
    this.setupFeeInput = page.locator('#_r_1f_');
    this.recurringCostInput = page.locator('#_r_1j_');

    // MUI Select dropdowns (click the div to open, then select option from menu)
    this.billingMethodDropdown = page.locator('#recurringbillingmodeid');
    this.paymentGatewayDropdown = page.locator('#paymentspecid');
    this.currencyDropdown = page.locator('#currencyid');
    this.recurringPeriodDropdown = page.locator('#recurringperiodtypeid');

    // Action buttons
    this.saveButton = page.locator('button:has-text("Save")').last();
    this.resetButton = page.locator('button:has-text("Reset")');
  }

  // ─── Actions ───────────────────────────────────────────────────────────────

  /**
   * Click the + button to open plan creation form.
   * Scrolls down first since the button may be below viewport.
   */
  async clickCreatePlan(): Promise<void> {
    this.log('Clicking Create Subscription Plan (+) button');
    await this.page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
    await this.page.waitForTimeout(3000);
    await this.page.evaluate(() => window.scrollBy(0, 500));
    await this.page.waitForTimeout(2000);
    await this.createPlanButton.scrollIntoViewIfNeeded();
    await this.page.waitForTimeout(1000);
    await this.createPlanButton.click();
    this.log('Clicked + button');
    await this.page.waitForTimeout(3000);
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await this.page.waitForTimeout(2000);
  }

  /**
   * Fill the Plan Name field.
   */
  async enterPlanName(name: string): Promise<void> {
    this.log(`Entering plan name: "${name}"`);
    await this.planNameInput.scrollIntoViewIfNeeded();
    await this.planNameInput.click();
    await this.planNameInput.fill('');
    await this.planNameInput.pressSequentially(name, { delay: 50 });
  }

  /**
   * Fill the Description field (rich text editor).
   */
  async enterDescription(description: string): Promise<void> {
    this.log('Entering plan description');
    // Rich text editor — find the contenteditable area (quill/similar)
    const editor = this.page.locator('.ql-editor, [contenteditable="true"], .ui-editor-content').first();
    const editorVisible = await editor.isVisible().catch(() => false);

    if (editorVisible) {
      await editor.scrollIntoViewIfNeeded();
      await editor.click();
      // Truncate description for the editor (keep first 200 chars)
      const shortDesc = description.substring(0, 200).replace(/"/g, '');
      await editor.fill(shortDesc);
    } else {
      // Fallback: look for textarea
      const textarea = this.page.locator('textarea').first();
      if (await textarea.isVisible().catch(() => false)) {
        await textarea.scrollIntoViewIfNeeded();
        await textarea.fill(description.substring(0, 200));
      }
    }
  }

  /**
   * Check the "Publish in Marketplace" checkbox.
   * After checking, a category input+dropdown will appear.
   */
  async checkPublishInMarketplace(): Promise<void> {
    this.log('Checking "Publish in Marketplace" checkbox');
    // Find checkbox with text "Publish" or "Marketplace" near it
    const checkbox = this.page.locator('input[type="checkbox"]').nth(0);
    const allCheckboxes = this.page.locator('input[type="checkbox"]');
    const count = await allCheckboxes.count();

    // Find the publish marketplace checkbox — usually first or second visible one
    for (let i = 0; i < count; i++) {
      const cb = allCheckboxes.nth(i);
      if (await cb.isVisible().catch(() => false)) {
        // Check the parent/sibling for "publish" or "marketplace" text
        const parent = cb.locator('..');
        const parentText = await parent.textContent().catch(() => '');
        if (parentText?.toLowerCase().includes('publish') || parentText?.toLowerCase().includes('marketplace')) {
          const isChecked = await cb.isChecked().catch(() => false);
          if (!isChecked) {
            await cb.check({ force: true });
          }
          this.log('✓ Publish in Marketplace checked');
          return;
        }
      }
    }

    // Fallback: just check the first visible checkbox that's not already checked
    this.log('Fallback: checking first available checkbox');
    const firstCb = this.page.locator('label:has-text("Publish") input[type="checkbox"], label:has-text("Marketplace") input[type="checkbox"]').first();
    if (await firstCb.isVisible().catch(() => false)) {
      await firstCb.check({ force: true });
    } else {
      // Try clicking label text
      await this.page.locator('text="Publish in Marketplace", text="Publish"').first().click().catch(() => {});
    }
  }

  /**
   * Enter category name in the input+dropdown that appears after checking marketplace.
   * Category name is same as publishement name.
   */
  async enterCategoryName(categoryName: string): Promise<void> {
    this.log(`Entering category name: "${categoryName}"`);
    await this.page.waitForTimeout(1000);

    // The input+dropdown combo that appears — look for a new visible text input
    // or an autocomplete input that appeared after checkbox
    const categoryInput = this.page.locator('input[type="text"]').filter({ hasNot: this.page.locator('[disabled]') });
    const count = await categoryInput.count();

    // Find a visible, empty text input that appeared (not plan name, not setup fee)
    for (let i = 0; i < count; i++) {
      const input = categoryInput.nth(i);
      if (!(await input.isVisible().catch(() => false))) continue;
      const id = await input.getAttribute('id').catch(() => '');
      // Skip known inputs
      if (id === '_r_12_' || id === '_r_1f_' || id === '_r_1j_' || id === '_r_t_') continue;
      if (id?.includes('menuCLink') || id?.includes('Department')) continue;

      const value = await input.inputValue().catch(() => '');
      if (!value || value.length === 0) {
        await input.scrollIntoViewIfNeeded();
        await input.click();
        await input.pressSequentially(categoryName, { delay: 80 });
        await this.page.waitForTimeout(1500);

        // If dropdown appears, select the matching option
        const option = this.page.locator(`li:has-text("${categoryName}"), [role="option"]:has-text("${categoryName}")`).first();
        if (await option.isVisible().catch(() => false)) {
          await option.click();
        }
        this.log(`✓ Category "${categoryName}" entered`);
        return;
      }
    }
    this.log('⚠ Could not find category input — may already be set');
  }

  /**
   * Select SaaSBox from dropdown (usually auto-selected).
   */
  async selectSaaSBox(): Promise<void> {
    this.log('Checking SaaSBox selection');
    const saasboxDropdown = this.page.locator('#resourceid');
    const isVisible = await saasboxDropdown.isVisible().catch(() => false);
    if (isVisible) {
      const currentValue = await saasboxDropdown.textContent().catch(() => '');
      if (currentValue && currentValue.trim().length > 0) {
        this.log(`SaaSBox already selected: "${currentValue.trim()}"`);
      } else {
        // Click to open and select first option
        await saasboxDropdown.click();
        await this.page.waitForTimeout(1000);
        const firstOption = this.page.locator('li[role="option"]').first();
        if (await firstOption.isVisible().catch(() => false)) {
          await firstOption.click();
        }
      }
    }
  }

  /**
   * Fill the Setup Fee field.
   */
  async enterSetupFee(fee: string): Promise<void> {
    this.log(`Entering setup fee: ${fee}`);
    await this.setupFeeInput.scrollIntoViewIfNeeded();
    await this.setupFeeInput.click();
    await this.setupFeeInput.fill('');
    await this.setupFeeInput.fill(fee);
  }

  /**
   * Fill the Recurring Cost field.
   */
  async enterRecurringCost(cost: string): Promise<void> {
    this.log(`Entering recurring cost: ${cost}`);
    await this.recurringCostInput.scrollIntoViewIfNeeded();
    await this.recurringCostInput.click();
    await this.recurringCostInput.fill('');
    await this.recurringCostInput.fill(cost);
  }

  /**
   * Select an option from a MUI dropdown.
   * Clicks the dropdown to open it, then clicks the matching option.
   */
  private async selectMuiDropdown(dropdown: Locator, optionText: string, label: string): Promise<void> {
    this.log(`Selecting "${optionText}" from ${label}`);
    await dropdown.scrollIntoViewIfNeeded();
    await dropdown.click();
    await this.page.waitForTimeout(1000);

    // MUI dropdown options appear in a Popover/Menu with role="listbox" or "option"
    const option = this.page.locator(`li:has-text("${optionText}"), [role="option"]:has-text("${optionText}")`).first();
    await option.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    await option.click();
    await this.page.waitForTimeout(500);
  }

  /**
   * Select Billing Method (Prepaid/Postpaid).
   */
  async selectBillingMethod(method: string): Promise<void> {
    await this.selectMuiDropdown(this.billingMethodDropdown, method, 'Billing Method');
  }

  /**
   * Select Payment Gateway.
   */
  async selectPaymentGateway(gateway: string): Promise<void> {
    if (!gateway || gateway === '-') return;
    await this.selectMuiDropdown(this.paymentGatewayDropdown, gateway, 'Payment Gateway');
  }

  /**
   * Select Currency.
   */
  async selectCurrency(currency: string): Promise<void> {
    if (!currency) return;
    await this.selectMuiDropdown(this.currencyDropdown, currency, 'Currency');
  }

  /**
   * Select Recurring Period (Monthly/Annual/Quarterly).
   */
  async selectRecurringPeriod(period: string): Promise<void> {
    if (!period) return;
    await this.selectMuiDropdown(this.recurringPeriodDropdown, period, 'Recurring Period');
  }

  /**
   * Select Marketplace radio button (SaaSOps/Azure/AWS/IBM).
   */
  async selectMarketplace(marketplace: string): Promise<void> {
    if (!marketplace) return;
    this.log(`Selecting marketplace: ${marketplace}`);
    const radio = this.page.locator(`label:has-text("${marketplace}")`).first();
    const isVisible = await radio.isVisible().catch(() => false);
    if (isVisible) {
      await radio.click();
      await this.page.waitForTimeout(500);
    }
  }

  /**
   * Click Save button.
   */
  async clickSave(): Promise<void> {
    this.log('Clicking Save');
    await this.saveButton.scrollIntoViewIfNeeded();
    await this.saveButton.click();
    await this.page.waitForTimeout(3000);
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await this.page.waitForTimeout(2000);
  }

  /**
   * Set a toggle/checkbox by finding label text and toggling if needed.
   * @param labelText - Text near the toggle (e.g., "Billing Period End Date")
   * @param enabled - Whether toggle should be ON (true) or OFF (false)
   */
  async setToggle(labelText: string, enabled: boolean): Promise<void> {
    this.log(`Setting toggle "${labelText}" to ${enabled}`);

    // Find the checkbox/toggle near the label text
    const label = this.page.locator(`text="${labelText}", label:has-text("${labelText}")`).first();
    const isLabelVisible = await label.isVisible().catch(() => false);

    if (!isLabelVisible) {
      // Try partial match
      const partialLabel = this.page.locator(`text=/${labelText}/i`).first();
      if (!(await partialLabel.isVisible().catch(() => false))) {
        this.log(`⚠ Toggle "${labelText}" not found — skipping`);
        return;
      }
    }

    // Find nearest checkbox/toggle to the label
    const container = label.locator('..').locator('..');
    const toggle = container.locator('input[type="checkbox"], [role="switch"], .MuiSwitch-input').first();
    const toggleVisible = await toggle.isVisible().catch(() => false);

    if (toggleVisible) {
      const isChecked = await toggle.isChecked().catch(() => false);
      if (isChecked !== enabled) {
        await toggle.click({ force: true });
        this.log(`  → Toggled "${labelText}" to ${enabled}`);
      } else {
        this.log(`  → "${labelText}" already ${enabled ? 'ON' : 'OFF'}`);
      }
    } else {
      // Fallback: try clicking the label/switch container itself
      const switchEl = container.locator('.MuiSwitch-root, .ui-toggleswitch, [class*="switch"]').first();
      if (await switchEl.isVisible().catch(() => false)) {
        await switchEl.click();
        this.log(`  → Clicked switch for "${labelText}"`);
      } else {
        this.log(`⚠ Could not find toggle for "${labelText}"`);
      }
    }
  }

  /**
   * Handle Subscription Validity section which has 2 sub-options:
   * - Allow Trial: enable trial with period (days) and cost
   * - Validity: enable validity with period (days) and action after end
   */
  async handleSubscriptionValidity(planData: SubscriptionPlanFormData): Promise<void> {
    this.log('Handling Subscription Validity options');

    if (!planData.subscriptionValidity) {
      this.log('  Subscription Validity OFF — skipping sub-options');
      return;
    }

    // Enable the "Allow Trial" toggle if trial data exists
    if (planData.trialPeriodDays || planData.trialCost) {
      this.log('  Enabling Allow Trial');
      await this.setToggle('Allow Trial', true);
      await this.page.waitForTimeout(1000);

      // Fill Trial Period (days)
      if (planData.trialPeriodDays) {
        this.log(`  Entering trial period: ${planData.trialPeriodDays} days`);
        const trialPeriodInput = this.page.locator('input[type="text"], input[type="number"]').filter({ has: this.page.locator('..', { hasText: /trial.*period|period.*day/i }) }).first();
        // Fallback: find input near "Trial Period" or "Period" label
        const trialInputs = this.page.locator('input').all();
        // Simple approach: look for visible number-like inputs after the toggle
        const inputs = this.page.locator('input[type="text"], input[type="number"]');
        const count = await inputs.count();
        for (let i = 0; i < count; i++) {
          const input = inputs.nth(i);
          if (!(await input.isVisible().catch(() => false))) continue;
          const id = await input.getAttribute('id').catch(() => '');
          if (id && (id.includes('trial') || id.includes('Trail'))) {
            await input.scrollIntoViewIfNeeded();
            await input.fill(planData.trialPeriodDays);
            break;
          }
        }
      }

      // Fill Trial Cost
      if (planData.trialCost) {
        this.log(`  Entering trial cost: $${planData.trialCost}`);
        const costInputs = this.page.locator('input[type="text"], input[type="number"]');
        const count = await costInputs.count();
        for (let i = 0; i < count; i++) {
          const input = costInputs.nth(i);
          if (!(await input.isVisible().catch(() => false))) continue;
          const id = await input.getAttribute('id').catch(() => '');
          if (id && (id.includes('cost') || id.includes('Cost') || id.includes('trialcost'))) {
            await input.scrollIntoViewIfNeeded();
            await input.fill(planData.trialCost);
            break;
          }
        }
      }
    }

    // Enable the "Validity" toggle if validity data exists
    if (planData.validityPeriodDays) {
      this.log('  Enabling Validity');
      await this.setToggle('Validity', true);
      await this.page.waitForTimeout(1000);

      // Fill Validity Period (days)
      this.log(`  Entering validity period: ${planData.validityPeriodDays} days`);
      const validityInputs = this.page.locator('input[type="text"], input[type="number"]');
      const count = await validityInputs.count();
      for (let i = 0; i < count; i++) {
        const input = validityInputs.nth(i);
        if (!(await input.isVisible().catch(() => false))) continue;
        const id = await input.getAttribute('id').catch(() => '');
        if (id && (id.includes('validity') || id.includes('Validity') || id.includes('period'))) {
          await input.scrollIntoViewIfNeeded();
          await input.fill(planData.validityPeriodDays);
          break;
        }
      }

      // Select action after validity end (e.g., "Deactivate")
      if (planData.validityAction) {
        this.log(`  Selecting validity action: ${planData.validityAction}`);
        const actionDropdown = this.page.locator('text="Action after", text="Deactivate"').first().locator('..');
        const select = actionDropdown.locator('select, [role="combobox"]').first();
        if (await select.isVisible().catch(() => false)) {
          await select.click();
          await this.page.locator(`li:has-text("${planData.validityAction}"), option:has-text("${planData.validityAction}")`).first().click();
        }
      }
    }
  }

  // ─── Composite: Create Full Subscription Plan ──────────────────────────────

  /**
   * Create a subscription plan with all details from Excel data.
   * Fills fields one by one in order:
   * Plan Name → Description → Publish in Marketplace checkbox → Category → SaaSBox → Billing → Gateway → Currency → Setup Fee → Recurring → Cost → Save
   */
  async createSubscriptionPlan(planData: SubscriptionPlanFormData): Promise<void> {
    this.log(`═══ Creating plan: "${planData.planName}" ═══`);

    // 1. Click + to open form
    await this.clickCreatePlan();

    // 2. Wait for form to render
    await this.planNameInput.waitFor({ state: 'visible', timeout: 10000 });

    // 3. Fill Plan Name
    await this.enterPlanName(planData.planName);
    await this.page.waitForTimeout(1000);

    // 4. Fill Description (rich text editor — type into the editable area)
    if (planData.description) {
      await this.enterDescription(planData.description);
      await this.page.waitForTimeout(1000);
    }

    // 5. Check "Publish in Marketplace" checkbox
    await this.checkPublishInMarketplace();
    await this.page.waitForTimeout(1500);

    // 6. Enter Category name (same as publishement name) in the input that appears
    await this.enterCategoryName(planData.marketplace || 'SaaSOps');
    await this.page.waitForTimeout(1000);

    // 7. Select SaaSBox (if dropdown present)
    await this.selectSaaSBox();
    await this.page.waitForTimeout(1000);

    // 6. Select Billing Method (Prepaid is default)
    if (planData.billingMethod) {
      await this.selectBillingMethod(planData.billingMethod);
      await this.page.waitForTimeout(1000);
    }

    // 7. Select Stripe Payment Gateway type (On-Demand / Autopay)
    await this.selectPaymentGateway(planData.paymentGateway);
    await this.page.waitForTimeout(1000);

    // 8. Select Currency
    await this.selectCurrency(planData.currency);
    await this.page.waitForTimeout(1000);

    // 9. Fill Setup Fee
    await this.enterSetupFee(planData.setupFee || '0');
    await this.page.waitForTimeout(1000);

    // 10. Select Recurring Period (Monthly is default)
    if (planData.recurringPeriod) {
      await this.selectRecurringPeriod(planData.recurringPeriod);
      await this.page.waitForTimeout(1000);
    }

    // 11. Fill Recurring Cost
    await this.enterRecurringCost(planData.recurringCost || '0');
    await this.page.waitForTimeout(1000);

    // 12. Billing Period End Date toggle
    await this.setToggle('Billing Period End Date', planData.billingPeriodEndDate);
    await this.page.waitForTimeout(800);

    // 13. Refund Policy toggle
    await this.setToggle('Refund Policy', planData.refundPolicy);
    await this.page.waitForTimeout(800);

    // 14. Subscription Validity toggle + sub-options (Allow Trial / Validity)
    await this.handleSubscriptionValidity(planData);
    await this.page.waitForTimeout(800);

    // 15. Manage Auto-Renewal toggle
    await this.setToggle('Auto-Renewal', planData.autoRenewal);
    await this.page.waitForTimeout(1000);

    // 16. Save
    await this.clickSave();

    this.log(`✓ Plan "${planData.planName}" saved`);
  }
}
