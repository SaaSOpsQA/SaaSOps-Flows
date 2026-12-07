import { test, expect, Page } from '@playwright/test';
import { LoginPage } from '../../pages/login.page';
import { MarketizerPage } from '../../pages/marketizer.page';
import { SubscriptionPlanPage } from '../../pages/subscription-plan.page';
import { SubscriptionDataReader } from '../../utils';
import { EnvConfig } from '../../config/env.config';

/**
 * Feature: Subscription Plan Creation — End-to-End Flow
 *
 * Single continuous browser session (NO logout):
 * 1. Login to zone with valid credentials
 * 2. Navigate to Marketizer
 * 3. For each sheet: Create publishement (name = sheet name) → Select Azure → Submit
 * 4. Click Create New Plan → Fill subscription plan details from Excel
 * 5. Zone stays logged in
 */
test.describe('Feature: Subscription Plan Creation', () => {
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(120000);

  const env = EnvConfig.getInstance();
  const sheetNames = SubscriptionDataReader.getSheetNames();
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

    // Wait for SPA transition — give extra time for slow zones
    await page.waitForLoadState('networkidle', { timeout: 60000 });
    await page.waitForTimeout(8000);

    // Verify login — Sign In button should disappear
    const signInVisible = await page.locator('#loginForm\\:loginButton').isVisible();
    expect(signInVisible).toBe(false);

    console.log(`[E2E] ✓ Login successful — URL: ${page.url()}`);
  });

  test('Step 2: Navigate to Marketizer', async () => {
    const marketizerPage = new MarketizerPage(page);
    await marketizerPage.navigateToMarketizer();

    // Verify Marketizer content loaded — wait for "Marketplace Offers" tab
    await page.locator('#saasopsmenuform\\:marketplacesetup').waitFor({ state: 'visible', timeout: 20000 });

    console.log('[E2E] ✓ Navigated to Marketizer');
  });

  // For each sheet: create publishement + subscription plans
  for (const sheetName of sheetNames) {
    test(`Step 3: Create publishement "${sheetName}"`, async () => {
      const marketizerPage = new MarketizerPage(page);
      await marketizerPage.openOrCreatePublishment(sheetName);

      console.log(`[E2E] ✓ Publishement "${sheetName}" opened/created`);
    });

    test(`Step 4: Create subscription plans for "${sheetName}"`, async () => {
      const subscriptionPlanPage = new SubscriptionPlanPage(page);

      // Read plans from this sheet
      const allPlans = SubscriptionDataReader.readPlans(sheetName);
      const subscriptionPlans = allPlans.filter(p => p.planName && p.flowType);

      console.log(`[E2E] Creating ${subscriptionPlans.length} plans from "${sheetName}"`);

      for (const plan of subscriptionPlans) {
        console.log(`[E2E] → "${plan.planName}" | ${plan.billingMethod} | ${plan.recurringPeriod} @ $${plan.recurringCost}`);

        await subscriptionPlanPage.createSubscriptionPlan({
          planName: plan.planName,
          description: plan.description,
          marketplace: plan.marketplace,
          billingMethod: plan.billingMethod,
          paymentGateway: plan.paymentGateway,
          currency: plan.currency,
          setupFee: plan.setupFee,
          recurringPeriod: plan.recurringPeriod,
          recurringCost: plan.recurringCost,
          billingPeriodEndDate: plan.billingPeriodEndDate,
          refundPolicy: plan.refundPolicy,
          subscriptionValidity: plan.subscriptionValidity,
          autoRenewal: plan.autoRenewal,
          visibility: plan.visibility,
          startDate: plan.startDate,
          trialPeriodDays: plan.trialPeriodDays,
          trialCost: plan.trialCost,
          validityPeriodDays: plan.validityPeriodDays,
          validityAction: plan.validityAction,
        });

        console.log(`[E2E] ✓ "${plan.planName}" created`);
      }
    });
  }
});
