import { Page, Locator, BrowserContext, Frame } from '@playwright/test';
import { SmartWait } from '../utils/smart-wait';
import { SelfHealingLocator, HealCandidate, HealResult } from '../utils/self-healing-locator';

/**
 * BasePage — Abstract base class for all Page Objects.
 *
 * Encapsulates common Playwright Page interactions with:
 * - Standardized explicit wait wrappers
 * - Failure logging with descriptive context
 * - Constructor injection of Playwright Page instance
 *
 * All Page Object classes MUST extend this class and call `super(page)`.
 */
export class BasePage {
  protected readonly page: Page;
  protected readonly defaultTimeout: number = 60_000;

  constructor(page: Page) {
    this.page = page;
    // Route self-healing logs through the page-class logger.
    SelfHealingLocator.setLogger((m) => this.log(m));
  }

  // ─── Self-healing locators ──────────────────────────────────────────────────

  /**
   * Resolve an element from ORDERED candidate strategies with self-healing.
   * If the primary selector breaks, the first working fallback is used AND
   * persisted (reports/healed-locators.json) so the repair sticks across runs.
   *
   * @param key        logical element name (store key)
   * @param candidates ordered strategies (index 0 = primary)
   * @param root       page/frame to search (defaults to this.page)
   */
  protected async heal(
    key: string,
    candidates: HealCandidate[],
    root?: Page | Frame,
    timeoutMs = 8000,
    intent?: { description?: string; role?: string; name?: string },
  ): Promise<HealResult> {
    return SelfHealingLocator.resolve(key, candidates, root ?? this.page, timeoutMs, intent);
  }

  /**
   * Resolve + return just the Locator (convenience over `heal`). Use when you
   * only need the element to act on it.
   *
   * @param intent optional semantic hint (description/role/name) used by the
   *               MCP auto-healer when every static candidate fails.
   */
  protected async healLocator(
    key: string,
    candidates: HealCandidate[],
    root?: Page | Frame,
    timeoutMs = 8000,
    intent?: { description?: string; role?: string; name?: string },
  ): Promise<Locator> {
    const { locator } = await this.heal(key, candidates, root, timeoutMs, intent);
    return locator;
  }

  // ─── Condition-based waits (NO fixed sleeps) ─────────────────────────────────

  /** Wait for an element to be visible. */
  protected waitVisible(loc: Locator, timeoutMs = 15000): Promise<boolean> {
    return SmartWait.visible(loc, timeoutMs);
  }
  /** Wait for an element to be hidden/detached. */
  protected waitHidden(loc: Locator, timeoutMs = 15000): Promise<boolean> {
    return SmartWait.hidden(loc, timeoutMs);
  }
  /** Wait for an element to be visible AND enabled. */
  protected waitClickable(loc: Locator, timeoutMs = 15000): Promise<boolean> {
    return SmartWait.clickable(loc, timeoutMs);
  }
  /** Wait for the network to go idle (bounded). */
  protected waitNetworkIdle(timeoutMs = 10000): Promise<void> {
    return SmartWait.networkIdle(this.page, timeoutMs);
  }
  /** Wait for the DOM to stop mutating (replaces "render settle" sleeps). */
  protected waitDomSettled(quietMs = 400, timeoutMs = 8000): Promise<void> {
    return SmartWait.domSettled(this.page, quietMs, timeoutMs);
  }
  /** Poll a custom predicate until true (replaces fixed-interval sleep loops). */
  protected waitUntil(predicate: () => Promise<boolean>, timeoutMs = 30000, intervalMs = 300): Promise<boolean> {
    return SmartWait.until(predicate, { timeoutMs, intervalMs });
  }
  /** Settle after an action: network idle + DOM settled (no arbitrary sleep). */
  protected settle(timeoutMs = 10000): Promise<void> {
    return SmartWait.afterAction(this.page, timeoutMs);
  }

  // ─── Navigation ────────────────────────────────────────────────────────────

  /**
   * Navigate to a URL path relative to the configured baseURL.
   * Waits until DOM content is loaded.
   * @param path - Relative URL path (e.g., '/login', '/dashboard')
   */
  async navigateTo(path: string): Promise<void> {
    this.log(`Navigating to: ${path}`);
    try {
      await this.page.goto(path, {
        waitUntil: 'domcontentloaded',
        timeout: this.defaultTimeout,
      });
    } catch (error) {
      this.logError(`Navigation failed for path "${path}"`, error);
      throw error;
    }
  }

  /**
   * Navigate to an absolute URL.
   * @param url - Full URL (e.g., 'https://example.com/page')
   */
  async navigateToUrl(url: string): Promise<void> {
    this.log(`Navigating to absolute URL: ${url}`);
    try {
      await this.page.goto(url, {
        waitUntil: 'domcontentloaded',
        timeout: this.defaultTimeout,
      });
    } catch (error) {
      this.logError(`Navigation failed for URL "${url}"`, error);
      throw error;
    }
  }

  /**
   * Get the current page URL.
   */
  getCurrentUrl(): string {
    return this.page.url();
  }

  /**
   * Get the current page title.
   */
  async getPageTitle(): Promise<string> {
    return await this.page.title();
  }

  // ─── Click Actions ─────────────────────────────────────────────────────────

  /**
   * Click an element after waiting for it to be visible.
   * @param locator - Playwright Locator identifying the element
   * @param description - Human-readable label for logging (optional)
   */
  async clickElement(locator: Locator, description?: string): Promise<void> {
    const label = description ?? locator.toString();
    this.log(`Clicking: ${label}`);
    try {
      await locator.waitFor({ state: 'visible', timeout: this.defaultTimeout });
      await locator.click({ timeout: this.defaultTimeout });
    } catch (error) {
      this.logError(`Click failed on "${label}"`, error);
      throw error;
    }
  }

  /**
   * Double-click an element.
   * @param locator - Playwright Locator identifying the element
   * @param description - Human-readable label for logging (optional)
   */
  async doubleClickElement(locator: Locator, description?: string): Promise<void> {
    const label = description ?? locator.toString();
    this.log(`Double-clicking: ${label}`);
    try {
      await locator.waitFor({ state: 'visible', timeout: this.defaultTimeout });
      await locator.dblclick({ timeout: this.defaultTimeout });
    } catch (error) {
      this.logError(`Double-click failed on "${label}"`, error);
      throw error;
    }
  }

  // ─── Input Actions ─────────────────────────────────────────────────────────

  /**
   * Clear and fill a text input field.
   * @param locator - Locator for the input element
   * @param value - Text value to enter
   * @param description - Human-readable label for logging (optional)
   */
  async fillInput(locator: Locator, value: string, description?: string): Promise<void> {
    const label = description ?? locator.toString();
    this.log(`Filling "${label}" with value: "${value.substring(0, 20)}${value.length > 20 ? '...' : ''}"`);
    try {
      await locator.waitFor({ state: 'visible', timeout: this.defaultTimeout });
      await locator.clear();
      await locator.fill(value, { timeout: this.defaultTimeout });
    } catch (error) {
      this.logError(`Fill failed on "${label}"`, error);
      throw error;
    }
  }

  /**
   * Type text character by character (for inputs that don't respond to fill).
   * @param locator - Locator for the input element
   * @param value - Text to type
   * @param delay - Delay between keystrokes in ms (default: 50)
   */
  async typeText(locator: Locator, value: string, delay: number = 50): Promise<void> {
    this.log(`Typing into: ${locator.toString()}`);
    try {
      await locator.waitFor({ state: 'visible', timeout: this.defaultTimeout });
      await locator.pressSequentially(value, { delay });
    } catch (error) {
      this.logError(`Type failed on "${locator.toString()}"`, error);
      throw error;
    }
  }

  /**
   * Select an option from a dropdown by its value attribute.
   * @param locator - Locator for the <select> element
   * @param value - Option value to select
   */
  async selectOption(locator: Locator, value: string): Promise<void> {
    this.log(`Selecting option "${value}" from: ${locator.toString()}`);
    try {
      await locator.selectOption(value, { timeout: this.defaultTimeout });
    } catch (error) {
      this.logError(`Select failed on "${locator.toString()}"`, error);
      throw error;
    }
  }

  /**
   * Check a checkbox or radio button.
   * @param locator - Locator for the checkbox/radio element
   */
  async checkElement(locator: Locator): Promise<void> {
    this.log(`Checking: ${locator.toString()}`);
    try {
      await locator.check({ timeout: this.defaultTimeout });
    } catch (error) {
      this.logError(`Check failed on "${locator.toString()}"`, error);
      throw error;
    }
  }

  /**
   * Uncheck a checkbox.
   * @param locator - Locator for the checkbox element
   */
  async uncheckElement(locator: Locator): Promise<void> {
    this.log(`Unchecking: ${locator.toString()}`);
    try {
      await locator.uncheck({ timeout: this.defaultTimeout });
    } catch (error) {
      this.logError(`Uncheck failed on "${locator.toString()}"`, error);
      throw error;
    }
  }

  // ─── Element State Retrieval ───────────────────────────────────────────────

  /**
   * Get the visible text content of an element.
   * @param locator - Locator for the element
   * @returns Trimmed text content or empty string if null
   */
  async getElementText(locator: Locator): Promise<string> {
    try {
      await locator.waitFor({ state: 'visible', timeout: this.defaultTimeout });
      const text = await locator.textContent({ timeout: this.defaultTimeout });
      return text?.trim() ?? '';
    } catch (error) {
      this.logError(`getElementText failed on "${locator.toString()}"`, error);
      throw error;
    }
  }

  /**
   * Get the value of an input element.
   * @param locator - Locator for the input element
   */
  async getInputValue(locator: Locator): Promise<string> {
    try {
      return await locator.inputValue({ timeout: this.defaultTimeout });
    } catch (error) {
      this.logError(`getInputValue failed on "${locator.toString()}"`, error);
      throw error;
    }
  }

  /**
   * Get an attribute value from an element.
   * @param locator - Locator for the element
   * @param attributeName - Name of the HTML attribute
   * @returns Attribute value or null if not present
   */
  async getAttribute(locator: Locator, attributeName: string): Promise<string | null> {
    try {
      await locator.waitFor({ state: 'attached', timeout: this.defaultTimeout });
      return await locator.getAttribute(attributeName, { timeout: this.defaultTimeout });
    } catch (error) {
      this.logError(`getAttribute("${attributeName}") failed on "${locator.toString()}"`, error);
      throw error;
    }
  }

  /**
   * Check if an element is currently visible on the page.
   * Does NOT wait — returns immediate visibility state.
   * @param locator - Locator for the element
   */
  async isElementVisible(locator: Locator): Promise<boolean> {
    return await locator.isVisible();
  }

  /**
   * Check if an element is currently enabled (not disabled).
   * @param locator - Locator for the element
   */
  async isElementEnabled(locator: Locator): Promise<boolean> {
    return await locator.isEnabled();
  }

  /**
   * Count the number of elements matching a locator.
   * @param locator - Locator that may match multiple elements
   */
  async getElementCount(locator: Locator): Promise<number> {
    return await locator.count();
  }

  // ─── Explicit Wait Wrappers ────────────────────────────────────────────────

  /**
   * Wait for an element to become visible.
   * @param locator - Locator for the target element
   * @param timeout - Custom timeout in ms (default: 30000)
   */
  async waitForSelector(locator: Locator, timeout?: number): Promise<void> {
    const waitTime = timeout ?? this.defaultTimeout;
    this.log(`Waiting for visible: ${locator.toString()} (timeout: ${waitTime}ms)`);
    try {
      await locator.waitFor({ state: 'visible', timeout: waitTime });
    } catch (error) {
      this.logError(`Wait for visible timed out: "${locator.toString()}" after ${waitTime}ms`, error);
      throw error;
    }
  }

  /**
   * Wait for an element to be hidden or detached from the DOM.
   * @param locator - Locator for the target element
   * @param timeout - Custom timeout in ms (default: 30000)
   */
  async waitForElementHidden(locator: Locator, timeout?: number): Promise<void> {
    const waitTime = timeout ?? this.defaultTimeout;
    this.log(`Waiting for hidden: ${locator.toString()}`);
    try {
      await locator.waitFor({ state: 'hidden', timeout: waitTime });
    } catch (error) {
      this.logError(`Wait for hidden timed out: "${locator.toString()}" after ${waitTime}ms`, error);
      throw error;
    }
  }

  /**
   * Wait for the page URL to match a pattern.
   * @param urlPattern - String or RegExp to match
   * @param timeout - Custom timeout in ms (default: 30000)
   */
  async waitForUrl(urlPattern: string | RegExp, timeout?: number): Promise<void> {
    const waitTime = timeout ?? this.defaultTimeout;
    this.log(`Waiting for URL: ${urlPattern.toString()}`);
    try {
      await this.page.waitForURL(urlPattern, { timeout: waitTime });
    } catch (error) {
      this.logError(`Wait for URL timed out: "${urlPattern.toString()}" after ${waitTime}ms`, error);
      throw error;
    }
  }

  /**
   * Wait for page load state to reach network idle.
   * @param timeout - Custom timeout in ms (default: 30000)
   */
  async waitForPageLoad(timeout?: number): Promise<void> {
    const waitTime = timeout ?? this.defaultTimeout;
    this.log('Waiting for page load (network idle)');
    try {
      await this.page.waitForLoadState('networkidle', { timeout: waitTime });
    } catch (error) {
      this.logError(`Wait for page load timed out after ${waitTime}ms`, error);
      throw error;
    }
  }

  /**
   * Wait for DOM content loaded state.
   * @param timeout - Custom timeout in ms (default: 30000)
   */
  async waitForDomReady(timeout?: number): Promise<void> {
    const waitTime = timeout ?? this.defaultTimeout;
    await this.page.waitForLoadState('domcontentloaded', { timeout: waitTime });
  }

  // ─── Utility ───────────────────────────────────────────────────────────────

  /**
   * Capture a full-page screenshot.
   * @param fileName - Screenshot file name (without extension)
   * @returns Buffer of the screenshot PNG
   */
  async captureScreenshot(fileName: string): Promise<Buffer> {
    this.log(`Capturing screenshot: ${fileName}`);
    return await this.page.screenshot({
      path: `reports/screenshots/${fileName}.png`,
      fullPage: true,
    });
  }

  /**
   * Reload the current page.
   */
  async reloadPage(): Promise<void> {
    this.log('Reloading page');
    await this.page.reload({ waitUntil: 'domcontentloaded', timeout: this.defaultTimeout });
  }

  /**
   * Go back to the previous page in browser history.
   */
  async goBack(): Promise<void> {
    this.log('Navigating back');
    await this.page.goBack({ waitUntil: 'domcontentloaded', timeout: this.defaultTimeout });
  }

  /**
   * Get the browser context (useful for cookie/storage operations).
   */
  getContext(): BrowserContext {
    return this.page.context();
  }

  // ─── Logging ───────────────────────────────────────────────────────────────

  /**
   * Log an informational message with the page class context.
   */
  protected log(message: string): void {
    const className = this.constructor.name;
    console.log(`[${className}] ${message}`);
  }

  /**
   * Log an error with class context and original error details.
   */
  protected logError(message: string, error: unknown): void {
    const className = this.constructor.name;
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error(`[${className}] ERROR: ${message} | ${errorMessage}`);
  }
}
