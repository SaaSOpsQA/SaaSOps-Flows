import { Page, Locator } from '@playwright/test';
import { BasePage } from './base.page';

/**
 * DashboardPage — Page Object for the main Dashboard screen.
 *
 * Encapsulates locators and actions to verify successful login,
 * user profile navigation, and primary dashboard interactions.
 *
 * Usage:
 *   const dashboardPage = new DashboardPage(page);
 *   await dashboardPage.waitForDashboardReady();
 *   const welcome = await dashboardPage.getWelcomeMessage();
 */
export class DashboardPage extends BasePage {
  // ─── Locators (private) ────────────────────────────────────────────────────

  private readonly welcomeMessageText: Locator;
  private readonly userProfileDropdown: Locator;
  private readonly logoutButton: Locator;
  private readonly sidebarNavigation: Locator;
  private readonly searchInput: Locator;
  private readonly notificationBell: Locator;
  private readonly notificationCount: Locator;
  private readonly userDisplayName: Locator;
  private readonly dashboardHeading: Locator;
  private readonly loadingOverlay: Locator;

  // ─── Constructor ───────────────────────────────────────────────────────────

  constructor(page: Page) {
    super(page);

    // Using getByTestId for reliable element identification
    this.welcomeMessageText = page.getByTestId('welcome-message');
    this.userProfileDropdown = page.getByTestId('user-profile-menu');
    this.logoutButton = page.getByTestId('logout-button');
    this.searchInput = page.getByTestId('search-input');
    this.notificationBell = page.getByTestId('notification-bell');
    this.notificationCount = page.getByTestId('notification-count');
    this.userDisplayName = page.getByTestId('user-display-name');

    // Using semantic/role-based selectors
    this.sidebarNavigation = page.locator('nav[role="navigation"]');
    this.dashboardHeading = page.locator('h1');
    this.loadingOverlay = page.locator('[data-testid="loading-overlay"]');
  }

  // ─── Navigation ────────────────────────────────────────────────────────────

  /**
   * Navigate directly to the dashboard page.
   */
  async navigateToDashboard(): Promise<void> {
    await this.navigateTo('/dashboard');
    await this.waitForDashboardReady();
  }

  // ─── Login Verification ────────────────────────────────────────────────────

  /**
   * Verify the user is successfully logged in by checking dashboard indicators.
   * @returns true if the welcome message and navigation are visible
   */
  async isUserLoggedIn(): Promise<boolean> {
    const welcomeVisible = await this.isElementVisible(this.welcomeMessageText);
    const navVisible = await this.isElementVisible(this.sidebarNavigation);
    return welcomeVisible && navVisible;
  }

  /**
   * Get the welcome message displayed to the logged-in user.
   * @returns Welcome message string (e.g., "Welcome, John Doe!")
   */
  async getWelcomeMessage(): Promise<string> {
    return await this.getElementText(this.welcomeMessageText);
  }

  /**
   * Get the displayed user name from the profile section.
   * @returns User's display name
   */
  async getUserDisplayName(): Promise<string> {
    return await this.getElementText(this.userDisplayName);
  }

  /**
   * Get the dashboard page heading text.
   * @returns Heading text (e.g., "Dashboard", "Overview")
   */
  async getDashboardHeading(): Promise<string> {
    return await this.getElementText(this.dashboardHeading);
  }

  /**
   * Verify the dashboard URL matches the expected pattern.
   * @returns true if the current URL contains '/dashboard'
   */
  isDashboardUrl(): boolean {
    return this.getCurrentUrl().includes('/dashboard');
  }

  // ─── User Navigation Actions ───────────────────────────────────────────────

  /**
   * Open the user profile dropdown menu.
   */
  async openUserProfileMenu(): Promise<void> {
    await this.clickElement(this.userProfileDropdown, 'User Profile Dropdown');
  }

  /**
   * Perform logout by opening profile menu and clicking logout.
   */
  async performLogout(): Promise<void> {
    this.log('Performing logout');
    await this.openUserProfileMenu();
    await this.clickElement(this.logoutButton, 'Logout Button');
  }

  /**
   * Navigate to a section using the sidebar navigation.
   * @param sectionName - Text label of the navigation item
   */
  async navigateToSection(sectionName: string): Promise<void> {
    this.log(`Navigating to section: ${sectionName}`);
    const navItem = this.sidebarNavigation.locator(`text="${sectionName}"`);
    await this.clickElement(navItem, `Navigation: ${sectionName}`);
  }

  /**
   * Check if the sidebar navigation is visible.
   * @returns true if navigation menu is displayed
   */
  async isSidebarNavigationVisible(): Promise<boolean> {
    return await this.isElementVisible(this.sidebarNavigation);
  }

  // ─── Search ────────────────────────────────────────────────────────────────

  /**
   * Enter a search query into the dashboard search field.
   * @param query - Search text to enter
   */
  async enterSearchQuery(query: string): Promise<void> {
    await this.fillInput(this.searchInput, query, 'Search Input');
  }

  /**
   * Submit a search by entering text and pressing Enter.
   * @param query - Search text to enter and submit
   */
  async submitSearch(query: string): Promise<void> {
    this.log(`Submitting search: "${query}"`);
    await this.fillInput(this.searchInput, query, 'Search Input');
    await this.searchInput.press('Enter');
  }

  // ─── Notifications ─────────────────────────────────────────────────────────

  /**
   * Click the notification bell icon.
   */
  async clickNotificationBell(): Promise<void> {
    await this.clickElement(this.notificationBell, 'Notification Bell');
  }

  /**
   * Get the notification count badge value.
   * @returns Number of unread notifications, or 0 if badge is not visible
   */
  async getNotificationCount(): Promise<number> {
    const isVisible = await this.isElementVisible(this.notificationCount);
    if (!isVisible) return 0;

    const countText = await this.getElementText(this.notificationCount);
    const parsed = parseInt(countText, 10);
    return isNaN(parsed) ? 0 : parsed;
  }

  // ─── Wait Helpers ──────────────────────────────────────────────────────────

  /**
   * Wait for the dashboard to be fully loaded and ready for interaction.
   * Ensures the loading overlay disappears and key elements are visible.
   */
  async waitForDashboardReady(): Promise<void> {
    this.log('Waiting for dashboard to be ready');

    // Wait for loading overlay to disappear (if present)
    await this.waitForElementHidden(this.loadingOverlay, 10_000).catch(() => {
      // Overlay may not be present — continue
    });

    // Confirm core dashboard elements are visible
    await this.waitForSelector(this.welcomeMessageText);
    await this.waitForSelector(this.sidebarNavigation);
  }

  /**
   * Wait for the URL to contain '/dashboard'.
   * Useful after login redirect.
   * @param timeout - Custom timeout in ms (default: 30000)
   */
  async waitForDashboardUrl(timeout?: number): Promise<void> {
    await this.waitForUrl('**/dashboard', timeout);
  }
}
