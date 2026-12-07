import { Page, Locator } from '@playwright/test';
import { BasePage } from './base.page';

export interface ProfileData {
  groupName: string;
  applicationName: string;
}

/**
 * SaasOperationsPage — Page Object for the SaaS Operations section.
 *
 * Handles:
 * - Navigation to SaaS Operations
 * - Create Application Profile flow
 *
 * Key locators:
 * - SaaS Operations menu: #menuCLinkForm:appsaascCmdLink
 * - Create Profile button: button:has-text("Create Profile")
 * - Group name input: #profilecreationForm:existingClustername_input
 * - Application name input: #profilecreationForm:existingAppusername_input
 * - Create application profile button: #profilecreationForm:create_application_profile_sidebar
 */
export class SaasOperationsPage extends BasePage {
  // ─── Navigation ────────────────────────────────────────────────────────────

  private readonly saasOperationsMenu: Locator;
  private readonly setupTab: Locator;

  // ─── Create Profile ────────────────────────────────────────────────────────

  private readonly createProfileButton: Locator;
  private readonly groupNameInput: Locator;
  private readonly applicationNameInput: Locator;
  private readonly createApplicationProfileButton: Locator;

  // ─── Constructor ───────────────────────────────────────────────────────────

  constructor(page: Page) {
    super(page);

    this.saasOperationsMenu = page.locator('#menuCLinkForm\\:appsaascCmdLink');
    this.setupTab = page.locator('#cloudStatusForm\\:saasopsservicenodeLink');

    this.createProfileButton = page.locator('button:has-text("Create Profile")').first();
    this.groupNameInput = page.locator('#profilecreationForm\\:existingClustername_input');
    this.applicationNameInput = page.locator('#profilecreationForm\\:existingAppusername_input');
    this.createApplicationProfileButton = page.locator('#profilecreationForm\\:create_application_profile_sidebar');
  }

  // ─── Navigation ────────────────────────────────────────────────────────────

  /**
   * Navigate to the SaaS Operations section.
   */
  async navigateToSaasOperations(): Promise<void> {
    this.log('Navigating to SaaS Operations');
    await this.page.waitForTimeout(3000);
    await this.page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});

    await this.saasOperationsMenu.scrollIntoViewIfNeeded();
    await this.saasOperationsMenu.click({ force: true });
    await this.page.waitForTimeout(3000);

    // Retry if content didn't load (sidebar sometimes just expands)
    const createProfileVisible = await this.createProfileButton.isVisible().catch(() => false);
    if (!createProfileVisible) {
      this.log('SaaS Operations content not loaded — clicking again');
      await this.saasOperationsMenu.click({ force: true });
      await this.page.waitForTimeout(3000);
    }

    await this.page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    await this.page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
    await this.page.waitForTimeout(2000);
  }

  // ─── Create Profile Flow ───────────────────────────────────────────────────

  /**
   * Click the "Create Profile" button to open the profile creation form.
   */
  async clickCreateProfile(): Promise<void> {
    this.log('Clicking Create Profile');
    await this.createProfileButton.scrollIntoViewIfNeeded();
    await this.createProfileButton.click();
    await this.page.waitForTimeout(3000);
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  }

  /**
   * Enter the group name (Enter/Select Group).
   */
  async enterGroupName(groupName: string): Promise<void> {
    this.log(`Entering group name: "${groupName}"`);
    await this.groupNameInput.waitFor({ state: 'visible', timeout: 10000 });
    await this.page.waitForTimeout(1500); // let sidebar animation settle
    await this.groupNameInput.click({ force: true });
    await this.groupNameInput.fill('');
    await this.groupNameInput.pressSequentially(groupName, { delay: 80 });
    await this.page.waitForTimeout(1500);

    // Select from dropdown if matching option appears
    const option = this.page.locator(`.ui-autocomplete-panel li:has-text("${groupName}")`).first();
    if (await option.isVisible().catch(() => false)) {
      await option.click();
      await this.page.waitForTimeout(500);
    }
  }

  /**
   * Enter the application name (Enter/Select Application).
   */
  async enterApplicationName(appName: string): Promise<void> {
    this.log(`Entering application name: "${appName}"`);
    await this.applicationNameInput.waitFor({ state: 'visible', timeout: 10000 });
    await this.applicationNameInput.click({ force: true });
    await this.applicationNameInput.fill('');
    await this.applicationNameInput.pressSequentially(appName, { delay: 80 });
    await this.page.waitForTimeout(1500);

    // Select from dropdown if matching option appears
    const option = this.page.locator(`.ui-autocomplete-panel li:has-text("${appName}")`).first();
    if (await option.isVisible().catch(() => false)) {
      await option.click();
      await this.page.waitForTimeout(500);
    }
  }

  /**
   * Click the "Create application profile" button to submit.
   */
  async clickCreateApplicationProfile(): Promise<void> {
    this.log('Clicking Create application profile');
    await this.createApplicationProfileButton.scrollIntoViewIfNeeded();
    await this.createApplicationProfileButton.click({ force: true });
    await this.page.waitForTimeout(3000);
    await this.page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    await this.page.waitForTimeout(2000);
  }

  // ─── Composite ─────────────────────────────────────────────────────────────

  /**
   * Full create profile flow:
   * 1. Click Create Profile
   * 2. Enter group name
   * 3. Enter application name
   * 4. Click Create application profile
   */
  async createProfile(profileData: ProfileData): Promise<void> {
    this.log(`═══ Creating profile — Group: "${profileData.groupName}", App: "${profileData.applicationName}" ═══`);

    await this.clickCreateProfile();
    await this.enterGroupName(profileData.groupName);
    await this.enterApplicationName(profileData.applicationName);
    await this.clickCreateApplicationProfile();

    this.log('✓ Profile created');
  }
}
