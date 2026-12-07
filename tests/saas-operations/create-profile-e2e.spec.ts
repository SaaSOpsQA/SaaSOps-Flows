import { test, expect, Page } from '@playwright/test';
import { LoginPage } from '../../pages/login.page';
import { SaasOperationsPage } from '../../pages/saas-operations.page';
import { EnvConfig } from '../../config/env.config';

/**
 * Feature: SaaS Operations — Create Application Profile
 *
 * Single continuous browser session (NO logout):
 * 1. Login to zone with valid credentials
 * 2. Navigate to SaaS Operations
 * 3. Create Application Profile (group + application)
 * 4. Zone stays logged in
 */
test.describe('Feature: SaaS Operations - Create Profile', () => {
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(120000);

  const env = EnvConfig.getInstance();
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext();
    page = await context.newPage();
  });

  test.afterAll(async () => {
    // NO logout — zone stays logged in
  });

  test('Step 1: Login to zone with valid credentials', async () => {
    const loginPage = new LoginPage(page);

    await loginPage.navigateToLogin();
    await loginPage.login(env.credentials.username, env.credentials.password);

    await page.waitForLoadState('networkidle', { timeout: 60000 });
    await page.waitForTimeout(8000);

    const signInVisible = await page.locator('#loginForm\\:loginButton').isVisible();
    expect(signInVisible).toBe(false);

    console.log(`[SaaSOps] ✓ Login successful — URL: ${page.url()}`);
  });

  test('Step 2: Navigate to SaaS Operations', async () => {
    const saasOpsPage = new SaasOperationsPage(page);
    await saasOpsPage.navigateToSaasOperations();

    // Verify "Create Profile" button is visible
    const createProfileVisible = await page.locator('button:has-text("Create Profile")').first().isVisible();
    expect(createProfileVisible).toBe(true);

    console.log('[SaaSOps] ✓ Navigated to SaaS Operations');
  });

  test('Step 3: Create Application Profile', async () => {
    const saasOpsPage = new SaasOperationsPage(page);

    await saasOpsPage.createProfile({
      groupName: 'AutomationGroup',
      applicationName: 'AutomationApp',
    });

    console.log('[SaaSOps] ✓ Application profile created');
  });
});
