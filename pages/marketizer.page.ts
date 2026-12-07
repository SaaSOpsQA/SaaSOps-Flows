import { Page, Locator } from '@playwright/test';
import { BasePage } from './base.page';

/**
 * MarketizerPage — Page Object for the Marketizer section.
 *
 * Handles:
 * - Navigation to Marketizer
 * - Check if publishement already exists (with SaaSOps logo)
 *   - If exists with no plans: click "Resume"
 *   - If exists with plans: click "View"
 * - If not exists: Create new marketplace offer
 * - Navigate to Subscription Plans tab
 */
export class MarketizerPage extends BasePage {
  // ─── Navigation ────────────────────────────────────────────────────────────

  private readonly marketizerMenu: Locator;
  private readonly marketplaceOffersTab: Locator;
  private readonly subscriptionPlansTab: Locator;

  // ─── Create Marketplace Offer Dialog ───────────────────────────────────────

  private readonly createNewMarketplaceOfferButton: Locator;
  private readonly appNameInput: Locator;
  private readonly okButton: Locator;

  // ─── Constructor ───────────────────────────────────────────────────────────

  constructor(page: Page) {
    super(page);

    // Sidebar navigation
    this.marketizerMenu = page.locator('#menuCLinkForm\\:appMarketizercCmdLink');

    // Tabs inside Marketizer
    this.marketplaceOffersTab = page.locator('#saasopsmenuform\\:marketplacesetup');
    this.subscriptionPlansTab = page.locator('#saasopsmenuform\\:subscriptionsetup');

    // "Create New Marketplace Offer" button (may appear multiple times — use first visible)
    this.createNewMarketplaceOfferButton = page.locator('#appandoffersetupHomeListForm button:has-text("Create New Marketplace Offer")').first();

    // Dialog elements — input ID changes based on whether publishements exist
    // First publishement: appcreatestatusdialog:existingAppName
    // Existing publishements: appcreatestatusdialog:existingAppName_input
    this.appNameInput = page.locator('#appcreatestatusdialog\\:existingAppName_input, #appcreatestatusdialog\\:existingAppName').first();
    this.okButton = page.locator('#appcreatestatusdialog button:has-text("OK"), #appcreatestatusdialog .ui-button:has-text("OK")').first();
  }

  // ─── Navigation ────────────────────────────────────────────────────────────

  /**
   * Navigate to the Marketizer section.
   */
  async navigateToMarketizer(): Promise<void> {
    this.log('Navigating to Marketizer');
    await this.page.waitForTimeout(3000);
    await this.page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});

    // Click Marketizer menu — use force to bypass any overlay/sidebar blocking
    await this.marketizerMenu.scrollIntoViewIfNeeded();
    await this.page.waitForTimeout(500);
    await this.marketizerMenu.click({ force: true });
    await this.page.waitForTimeout(3000);

    // Sometimes first click just expands sidebar — click again if needed
    const marketplaceOffersVisible = await this.marketplaceOffersTab.isVisible().catch(() => false);
    if (!marketplaceOffersVisible) {
      this.log('Marketizer content not loaded — clicking again');
      await this.marketizerMenu.click({ force: true });
      await this.page.waitForTimeout(3000);
    }

    await this.page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    await this.page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
    await this.page.waitForTimeout(2000);
  }

  /**
   * Click the Subscription Plans tab inside Marketizer.
   */
  async navigateToSubscriptionPlans(): Promise<void> {
    this.log('Clicking Subscription Plans tab');
    await this.subscriptionPlansTab.click();
    await this.page.waitForTimeout(3000);
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  }

  // ─── Publishement Selection / Creation ─────────────────────────────────────

  /**
   * Open an existing publishement or create a new one.
   *
   * Logic:
   * 1. Check if a card with the sheet name exists on the Marketplace Offers page
   * 2. If exists:
   *    - "Resume" button → click Resume (no plans inside yet)
   *    - "View" button → click View (has plans already)
   * 3. If not exists → create new marketplace offer with SaaSOps
   *
   * @param sheetName - Name from Excel sheet
   */
  async openOrCreatePublishment(sheetName: string): Promise<void> {
    this.log(`=== Opening or creating publishement: "${sheetName}" ===`);

    // Make sure we're on Marketplace Offers tab
    await this.marketplaceOffersTab.click();
    await this.page.waitForTimeout(2000);
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

    // Look for existing publishement card with this name
    const existingCard = this.page.locator(`text="${sheetName}"`).first();
    const exists = await existingCard.isVisible().catch(() => false);

    if (exists) {
      this.log(`Found existing publishement: "${sheetName}"`);
      await this.openExistingPublishment(sheetName);
    } else {
      this.log(`Publishement "${sheetName}" not found — creating new`);
      await this.createNewPublishment(sheetName);
    }
  }

  /**
   * Open an existing publishement by clicking Resume or View.
   */
  private async openExistingPublishment(sheetName: string): Promise<void> {
    // Find the Resume button near the publishement name
    const resumeButton = this.page.locator(`text="${sheetName}"`).locator('..').locator('..').locator('button:has-text("Resume"), a:has-text("Resume")').first();
    const resumeVisible = await resumeButton.isVisible().catch(() => false);

    if (resumeVisible) {
      this.log('Clicking Resume');
      await resumeButton.click();
    } else {
      // Look for View button
      const viewButton = this.page.locator(`text="${sheetName}"`).locator('..').locator('..').locator('button:has-text("View"), a:has-text("View")').first();
      const viewVisible = await viewButton.isVisible().catch(() => false);

      if (viewVisible) {
        this.log('Clicking View');
        await viewButton.click();
      } else {
        // Try broader search — Resume/View anywhere near the card
        const anyResume = this.page.locator('button:has-text("Resume"), a:has-text("Resume")').first();
        const anyView = this.page.locator('button:has-text("View"), a:has-text("View")').first();
        
        if (await anyResume.isVisible().catch(() => false)) {
          await anyResume.click();
        } else if (await anyView.isVisible().catch(() => false)) {
          await anyView.click();
        } else {
          this.log('Clicking card directly');
          await this.page.locator(`text="${sheetName}"`).first().click();
        }
      }
    }

    await this.page.waitForTimeout(5000);
    await this.page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    await this.page.waitForTimeout(2000);
  }

  /**
   * Create a new marketplace offer:
   * 1. Click "Create New Marketplace Offer" button
   * 2. Enter sheet name in the Application/Service Name field
   * 3. Select SaaSOps radio
   * 4. Click OK
   */
  private async createNewPublishment(sheetName: string): Promise<void> {
    // Click Create New Marketplace Offer
    await this.page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
    await this.createNewMarketplaceOfferButton.scrollIntoViewIfNeeded();
    await this.createNewMarketplaceOfferButton.click({ force: true });
    await this.page.waitForTimeout(3000);

    // Wait for dialog to appear and enter name
    await this.appNameInput.waitFor({ state: 'visible', timeout: 10000 });
    await this.appNameInput.click();
    await this.page.waitForTimeout(500);
    await this.appNameInput.fill('');
    await this.appNameInput.pressSequentially(sheetName, { delay: 100 });
    await this.page.waitForTimeout(2000);

    // Check if name appears in autocomplete dropdown — select it if so
    const dropdownItem = this.page.locator(`.ui-autocomplete-panel li:has-text("${sheetName}")`).first();
    const optionVisible = await dropdownItem.isVisible().catch(() => false);
    if (optionVisible) {
      this.log(`Found "${sheetName}" in autocomplete — selecting`);
      await dropdownItem.click();
      await this.page.waitForTimeout(500);
    }

    // Select SaaSOps radio (default or click it)
    await this.page.locator('label:has-text("SaaSOps")').click();
    await this.page.waitForTimeout(500);

    // Click OK
    await this.okButton.click();
    await this.page.waitForTimeout(5000);
    await this.page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    await this.page.waitForTimeout(3000);

    this.log(`✓ Marketplace offer "${sheetName}" created`);
  }
}
