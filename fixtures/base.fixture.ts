import { test as base, Browser, BrowserContext, Page } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { LoginPage } from '../pages/login.page';
import { DashboardPage } from '../pages/dashboard.page';
import { WaitHelper } from '../utils';
import { EnvConfig } from '../config/env.config';

// ─── Storage State Path ──────────────────────────────────────────────────────

const AUTH_STATE_PATH = path.resolve(process.cwd(), 'test-data/auth.json');

// ─── Fixture Type Definitions ────────────────────────────────────────────────

/**
 * Worker-scoped fixtures (shared across all tests in a worker).
 * The authenticated browser context is created once per worker.
 */
type WorkerFixtures = {
  /** Authenticated browser context with saved storage state */
  authenticatedContext: BrowserContext;
};

/**
 * Test-scoped fixtures (fresh instance for each test).
 * Page objects and helpers are instantiated per test for isolation.
 */
type TestFixtures = {
  /** Pre-authenticated page (uses saved session, skips login) */
  authenticatedPage: Page;
  /** LoginPage object — unauthenticated, for login-specific tests */
  loginPage: LoginPage;
  /** DashboardPage object — uses authenticated session */
  dashboardPage: DashboardPage;
  /** WaitHelper instance bound to the authenticated page */
  waitHelper: WaitHelper;
  /** EnvConfig singleton access within tests */
  envConfig: EnvConfig;
};

// ─── Custom Test Object ──────────────────────────────────────────────────────

/**
 * Extended Playwright `test` object with custom fixtures.
 *
 * Import this in test files instead of `@playwright/test`:
 *
 * ```typescript
 * import { test, expect } from '../../fixtures/base.fixture';
 *
 * test('should see dashboard', async ({ dashboardPage, authenticatedPage }) => {
 *   await dashboardPage.navigateToDashboard();
 *   expect(await dashboardPage.isUserLoggedIn()).toBe(true);
 * });
 * ```
 *
 * Available fixtures:
 * - `authenticatedPage` — A Page pre-loaded with saved session (no login needed)
 * - `loginPage` — LoginPage POM (unauthenticated page, for login flow tests)
 * - `dashboardPage` — DashboardPage POM (uses authenticated session)
 * - `waitHelper` — WaitHelper bound to the authenticated page
 * - `envConfig` — Environment configuration singleton
 */
export const test = base.extend<TestFixtures, WorkerFixtures>({

  // ─── Worker-Scoped: Authenticated Context ────────────────────────────────

  /**
   * Creates an authenticated browser context once per worker.
   *
   * Strategy:
   * 1. Check if `test-data/auth.json` exists with valid storage state.
   * 2. If it exists → reuse it (fast path, no login needed).
   * 3. If it doesn't exist → perform login, save state, then use it.
   *
   * This runs ONCE per worker process, so all tests in a worker share
   * the same authenticated session without repeating login.
   */
  authenticatedContext: [async ({ browser }, use) => {
    const storageState = await resolveAuthState(browser);

    const context = await browser.newContext({
      storageState,
    });

    // Use the authenticated context for the lifetime of the worker
    await use(context);

    // ─── Teardown: Close context and clean up ──────────────────────────
    await context.close();
    console.log('[BaseFixture] Authenticated context closed for worker');
  }, { scope: 'worker' }],

  // ─── Test-Scoped: Authenticated Page ─────────────────────────────────────

  /**
   * Provides a fresh page within the authenticated context for each test.
   * The page inherits cookies/localStorage from the saved session.
   */
  authenticatedPage: async ({ authenticatedContext }, use) => {
    const page = await authenticatedContext.newPage();

    await use(page);

    // ─── Teardown: Close page after each test ──────────────────────────
    await page.close();
  },

  // ─── Test-Scoped: LoginPage (Unauthenticated) ────────────────────────────

  /**
   * Provides a LoginPage instance on a clean (unauthenticated) page.
   * Use this fixture for tests that specifically test login behavior.
   */
  loginPage: async ({ page }, use) => {
    const loginPage = new LoginPage(page);

    await use(loginPage);

    // Teardown: No special cleanup needed — page is managed by Playwright
  },

  // ─── Test-Scoped: DashboardPage (Authenticated) ──────────────────────────

  /**
   * Provides a DashboardPage instance using the authenticated page.
   * The user is already logged in — no login step required.
   */
  dashboardPage: async ({ authenticatedPage }, use) => {
    const dashboardPage = new DashboardPage(authenticatedPage);

    await use(dashboardPage);

    // Teardown: Clear any test-specific state (e.g., search inputs)
    // This keeps tests isolated even when sharing the auth session.
    try {
      await authenticatedPage.evaluate(() => {
        // Clear any session-level test artifacts (not auth data)
        sessionStorage.clear();
      });
    } catch {
      // Page may have navigated away — safe to ignore
    }
  },

  // ─── Test-Scoped: WaitHelper ─────────────────────────────────────────────

  /**
   * Provides a WaitHelper instance bound to the authenticated page.
   */
  waitHelper: async ({ authenticatedPage }, use) => {
    const waitHelper = new WaitHelper(authenticatedPage);
    await use(waitHelper);
  },

  // ─── Test-Scoped: EnvConfig ──────────────────────────────────────────────

  /**
   * Provides the EnvConfig singleton for accessing environment settings.
   */
  envConfig: async ({}, use) => {
    const config = EnvConfig.getInstance();
    await use(config);
  },
});

// ─── Re-export expect for convenience ────────────────────────────────────────

export { expect } from '@playwright/test';

// ─── Private Helper Functions ────────────────────────────────────────────────

/**
 * Resolves the authentication storage state.
 *
 * If `test-data/auth.json` exists and is valid → returns the file path.
 * Otherwise → performs a fresh login, saves the state, and returns the path.
 */
async function resolveAuthState(browser: Browser): Promise<string> {
  if (isStorageStateValid()) {
    console.log('[BaseFixture] Reusing existing auth state from test-data/auth.json');
    return AUTH_STATE_PATH;
  }

  console.log('[BaseFixture] No valid auth state found — performing fresh login');
  await performAuthAndSaveState(browser);
  return AUTH_STATE_PATH;
}

/**
 * Checks if the stored auth state file exists and is not expired.
 * A state file older than 24 hours is considered stale.
 */
function isStorageStateValid(): boolean {
  if (!fs.existsSync(AUTH_STATE_PATH)) {
    return false;
  }

  try {
    const stats = fs.statSync(AUTH_STATE_PATH);
    const fileContent = fs.readFileSync(AUTH_STATE_PATH, 'utf-8');

    // Validate the JSON is parseable
    const parsed = JSON.parse(fileContent);
    if (!parsed.cookies && !parsed.origins) {
      return false;
    }

    // Check if the file is less than 24 hours old
    const maxAgeMs = 24 * 60 * 60 * 1000; // 24 hours
    const fileAgeMs = Date.now() - stats.mtimeMs;

    if (fileAgeMs > maxAgeMs) {
      console.log('[BaseFixture] Auth state expired (older than 24h) — will re-authenticate');
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Performs a full login flow and saves the browser storage state
 * to `test-data/auth.json` for reuse across workers and test runs.
 */
async function performAuthAndSaveState(browser: Browser): Promise<void> {
  const env = EnvConfig.getInstance();
  const { username, password } = env.credentials;

  // Create a temporary context for the login
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    // Navigate to login
    await page.goto(`${env.baseUrl}/login`, {
      waitUntil: 'domcontentloaded',
      timeout: env.pageLoadTimeout,
    });

    // Perform login using raw locators (not PageObject — avoids circular dep)
    await page.locator('#loginForm\\:username').fill(username);
    await page.locator('#loginForm\\:password').fill(password);
    await page.locator('#loginForm\\:loginButton').click();

    // Wait for successful redirect (page load after login)
    await page.waitForLoadState('networkidle', { timeout: env.pageLoadTimeout });

    // Ensure the auth directory exists
    const authDir = path.dirname(AUTH_STATE_PATH);
    if (!fs.existsSync(authDir)) {
      fs.mkdirSync(authDir, { recursive: true });
    }

    // Save the authenticated storage state
    await context.storageState({ path: AUTH_STATE_PATH });
    console.log(`[BaseFixture] Auth state saved to: ${AUTH_STATE_PATH}`);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error(`[BaseFixture] Authentication failed: ${errorMessage}`);
    throw new Error(
      `[BaseFixture] Unable to authenticate for test setup.\n` +
      `  URL: ${env.baseUrl}/login\n` +
      `  Username: ${username}\n` +
      `  Error: ${errorMessage}\n` +
      `  Ensure the application is running and credentials are correct.`
    );
  } finally {
    // Always clean up the temporary context
    await page.close();
    await context.close();
  }
}
