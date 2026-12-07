import { Page, Locator, expect } from '@playwright/test';

/** Default timeout for all wait operations (30 seconds) */
const DEFAULT_WAIT_TIMEOUT = 30_000;

/**
 * WaitHelper — Explicit Wait Utilities
 *
 * Provides reusable wait methods for common UI conditions.
 * Each method accepts an optional timeout parameter (defaults to 30000ms).
 *
 * Usage:
 *   import { WaitHelper } from '../utils';
 *   const waiter = new WaitHelper(page);
 *   await waiter.forElementVisible(locator);
 */
export class WaitHelper {
  private readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  /**
   * Wait until an element becomes visible in the viewport.
   * @param locator - Playwright Locator targeting the element
   * @param timeout - Max wait time in milliseconds (default: 30000)
   */
  async forElementVisible(locator: Locator, timeout: number = DEFAULT_WAIT_TIMEOUT): Promise<void> {
    await locator.waitFor({ state: 'visible', timeout });
  }

  /**
   * Wait until an element becomes hidden (detached or invisible).
   * @param locator - Playwright Locator targeting the element
   * @param timeout - Max wait time in milliseconds (default: 30000)
   */
  async forElementHidden(locator: Locator, timeout: number = DEFAULT_WAIT_TIMEOUT): Promise<void> {
    await locator.waitFor({ state: 'hidden', timeout });
  }

  /**
   * Wait until an element is attached to the DOM.
   * @param locator - Playwright Locator targeting the element
   * @param timeout - Max wait time in milliseconds (default: 30000)
   */
  async forElementAttached(locator: Locator, timeout: number = DEFAULT_WAIT_TIMEOUT): Promise<void> {
    await locator.waitFor({ state: 'attached', timeout });
  }

  /**
   * Wait until an element becomes enabled (not disabled).
   * @param locator - Playwright Locator targeting the element
   * @param timeout - Max wait time in milliseconds (default: 30000)
   */
  async forElementEnabled(locator: Locator, timeout: number = DEFAULT_WAIT_TIMEOUT): Promise<void> {
    await expect(locator).toBeEnabled({ timeout });
  }

  /**
   * Wait until an element contains the specified text.
   * @param locator      - Playwright Locator targeting the element
   * @param expectedText - Text string the element should contain
   * @param timeout      - Max wait time in milliseconds (default: 30000)
   */
  async forElementContainingText(
    locator: Locator,
    expectedText: string,
    timeout: number = DEFAULT_WAIT_TIMEOUT
  ): Promise<void> {
    await expect(locator).toContainText(expectedText, { timeout });
  }

  /**
   * Wait until an element has the exact text content.
   * @param locator      - Playwright Locator targeting the element
   * @param expectedText - Exact text the element should have
   * @param timeout      - Max wait time in milliseconds (default: 30000)
   */
  async forElementHavingText(
    locator: Locator,
    expectedText: string,
    timeout: number = DEFAULT_WAIT_TIMEOUT
  ): Promise<void> {
    await expect(locator).toHaveText(expectedText, { timeout });
  }

  /**
   * Wait for page navigation to complete (network idle).
   * @param timeout - Max wait time in milliseconds (default: 30000)
   */
  async forNavigationComplete(timeout: number = DEFAULT_WAIT_TIMEOUT): Promise<void> {
    await this.page.waitForLoadState('networkidle', { timeout });
  }

  /**
   * Wait for the DOM content to be fully loaded.
   * @param timeout - Max wait time in milliseconds (default: 30000)
   */
  async forDomContentLoaded(timeout: number = DEFAULT_WAIT_TIMEOUT): Promise<void> {
    await this.page.waitForLoadState('domcontentloaded', { timeout });
  }

  /**
   * Wait until the page URL matches a pattern.
   * @param urlPattern - String or RegExp to match against the URL
   * @param timeout    - Max wait time in milliseconds (default: 30000)
   */
  async forUrlMatch(urlPattern: string | RegExp, timeout: number = DEFAULT_WAIT_TIMEOUT): Promise<void> {
    await this.page.waitForURL(urlPattern, { timeout });
  }

  /**
   * Wait for a specific response from the network.
   * @param urlPattern - String or RegExp matching the response URL
   * @param timeout    - Max wait time in milliseconds (default: 30000)
   */
  async forNetworkResponse(urlPattern: string | RegExp, timeout: number = DEFAULT_WAIT_TIMEOUT): Promise<void> {
    await this.page.waitForResponse(urlPattern, { timeout });
  }

  /**
   * Wait for a fixed duration. Use sparingly — prefer condition-based waits.
   * @param milliseconds - Duration to wait
   */
  async forDuration(milliseconds: number): Promise<void> {
    await this.page.waitForTimeout(milliseconds);
  }
}
