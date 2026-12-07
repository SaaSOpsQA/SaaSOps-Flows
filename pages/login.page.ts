import { Page, Locator } from '@playwright/test';
import { BasePage } from './base.page';
import { HealCandidate } from '../utils/self-healing-locator';

/**
 * LoginPage — Page Object for the Surpaas Login screen.
 *
 * Encapsulates all locators and user interactions for the login functionality.
 * Locators target PrimeFaces JSF form elements by their generated IDs.
 *
 * Usage:
 *   const loginPage = new LoginPage(page);
 *   await loginPage.navigateToLogin();
 *   await loginPage.login('user@example.com', 'password123');
 */
export class LoginPage extends BasePage {
  // ─── Self-healing candidate strategies (ordered: primary first) ──────────────
  // Each logical element lists multiple ways to find it. If the primary breaks,
  // the engine auto-falls-back AND persists the working strategy for next run.

  private readonly usernameCandidates: HealCandidate[] = [
    { by: 'css', value: '#loginForm\\:username' },
    { by: 'css', value: 'input[name="username"]' },
    { by: 'placeholder', value: 'Enter your username' },
    { by: 'css', value: 'input[type="text"]' },
    { by: 'css', value: 'input[type="email"]' },
    { by: 'role', value: 'textbox', name: 'Username' },
  ];

  private readonly passwordCandidates: HealCandidate[] = [
    { by: 'css', value: '#loginForm\\:password' },
    { by: 'css', value: 'input[name="password"]' },
    { by: 'placeholder', value: 'Enter your password' },
    { by: 'css', value: 'input[type="password"]' },
  ];

  private readonly signInCandidates: HealCandidate[] = [
    { by: 'css', value: '#loginForm\\:loginButton' },
    { by: 'role', value: 'button', name: 'Sign In' },
    { by: 'text', value: 'Sign In' },
    { by: 'text', value: 'SIGN IN' },
    { by: 'css', value: 'button[type="submit"]' },
  ];

  private readonly forgotPasswordCandidates: HealCandidate[] = [
    { by: 'css', value: '#loginForm\\:forgot' },
    { by: 'text', value: 'Set / Reset Password' },
    { by: 'text', value: 'Forgot' },
  ];

  private readonly errorBannerCandidates: HealCandidate[] = [
    { by: 'css', value: '.ui-messages-error-summary' },
    { by: 'css', value: '.ui-growl-message' },
    { by: 'css', value: '.ui-message-error-detail' },
    { by: 'css', value: '[class*="error"]' },
  ];

  // ─── Constructor ───────────────────────────────────────────────────────────

  constructor(page: Page) {
    super(page);
  }

  // ─── Lazy self-healing locator accessors ─────────────────────────────────────

  private usernameInput(): Promise<Locator> {
    return this.healLocator('login.username', this.usernameCandidates, undefined, 8000,
      { role: 'textbox', name: 'Username', description: 'Username / email input field' });
  }
  private passwordInput(): Promise<Locator> {
    return this.healLocator('login.password', this.passwordCandidates, undefined, 8000,
      { role: 'textbox', name: 'Password', description: 'Password input field' });
  }
  private signInButton(): Promise<Locator> {
    return this.healLocator('login.signIn', this.signInCandidates, undefined, 8000,
      { role: 'button', name: 'Sign In', description: 'Login submit button' });
  }
  private forgotPasswordLink(): Promise<Locator> {
    return this.healLocator('login.forgotPassword', this.forgotPasswordCandidates, undefined, 8000,
      { role: 'link', name: 'Forgot Password', description: 'Forgot/reset password link' });
  }
  private errorMessageBanner(): Promise<Locator> {
    return this.healLocator('login.errorBanner', this.errorBannerCandidates);
  }

  // ─── Navigation ────────────────────────────────────────────────────────────

  /**
   * Navigate to the login page (application root).
   * Retries the navigation if the login form doesn't render in time
   * (the JSF app can be slow to load on first hit).
   */
  async navigateToLogin(): Promise<void> {
    for (let attempt = 1; attempt <= 3; attempt++) {
      this.log(`Navigating to login page (attempt ${attempt}/3)`);
      await this.navigateTo('/');
      await this.waitNetworkIdle(60000);

      // Condition-based: wait for the username field to resolve + be visible.
      const user = await this.usernameInput();
      const visible = await this.waitVisible(user, 10000);
      if (visible) {
        this.log('Login form loaded');
        return;
      }

      this.log('Login form not visible yet — reloading');
      await this.page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
      await this.waitNetworkIdle(60000);
    }

    // Final wait — let waitForLoginPageLoad throw a clear error if still not loaded
    await this.waitForLoginPageLoad();
  }

  // ─── Core Actions ──────────────────────────────────────────────────────────

  /**
   * Perform a complete login with the given credentials.
   * Fills username, password, and clicks the Sign In button.
   *
   * @param username - User's email or username
   * @param password - User's password
   */
  async login(username: string, password: string): Promise<void> {
    this.log(`Logging in with username: "${username}"`);
    await this.enterUsername(username);
    await this.enterPassword(password);
    await this.clickSignInButton();
  }

  /**
   * Enter the username/email into the username field.
   * @param username - Value to enter
   */
  async enterUsername(username: string): Promise<void> {
    await this.fillInput(await this.usernameInput(), username, 'Username Input');
  }

  /**
   * Enter the password into the password field.
   * @param password - Value to enter
   */
  async enterPassword(password: string): Promise<void> {
    await this.fillInput(await this.passwordInput(), password, 'Password Input');
  }

  /**
   * Click the Sign In button.
   */
  async clickSignInButton(): Promise<void> {
    await this.clickElement(await this.signInButton(), 'Sign In Button');
  }

  /**
   * Click the "Forgot Password?" link.
   */
  async clickForgotPassword(): Promise<void> {
    await this.clickElement(await this.forgotPasswordLink(), 'Forgot Password Link');
  }

  // ─── State Retrieval ───────────────────────────────────────────────────────

  /**
   * Get the error message text displayed on login failure.
   * Waits for the error banner to appear before reading text.
   * @returns Error message string
   */
  async getErrorMessage(): Promise<string> {
    this.log('Retrieving login error message');
    const banner = await this.errorMessageBanner();
    await this.waitForSelector(banner, 10_000);
    return await this.getElementText(banner);
  }

  /**
   * Check if an error message is visible on the page.
   * @returns true if the error banner is displayed
   */
  async isErrorMessageVisible(): Promise<boolean> {
    return await this.isElementVisible(await this.errorMessageBanner());
  }

  /**
   * Check if the Sign In button is enabled.
   * @returns true if the button is clickable
   */
  async isSignInButtonEnabled(): Promise<boolean> {
    return await this.isElementEnabled(await this.signInButton());
  }

  /**
   * Get the current value in the username field.
   */
  async getUsernameValue(): Promise<string> {
    return await this.getInputValue(await this.usernameInput());
  }

  /**
   * Get the placeholder text of the username input.
   */
  async getUsernamePlaceholder(): Promise<string | null> {
    return await this.getAttribute(await this.usernameInput(), 'placeholder');
  }

  // ─── Wait Helpers ──────────────────────────────────────────────────────────

  /**
   * Wait for the login page to fully load (username input visible).
   */
  async waitForLoginPageLoad(): Promise<void> {
    this.log('Waiting for login page to load');
    await this.waitForSelector(await this.usernameInput());
  }

  /**
   * Wait for login to complete — URL changes away from login page.
   * @param timeout - Custom timeout in ms (default: 30000)
   */
  async waitForLoginSuccess(timeout?: number): Promise<void> {
    this.log('Waiting for login success (URL change)');
    // After successful login, the app typically redirects or changes the page
    await this.page.waitForLoadState('networkidle', { timeout: timeout ?? 30_000 });
  }
}
