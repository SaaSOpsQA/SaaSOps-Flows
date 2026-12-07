/**
 * Run this ONCE manually to bypass Cloudflare Turnstile and save the auth state.
 * Usage:  npx ts-node scripts/save-auth.ts
 *
 * A browser window will open. Complete the Cloudflare checkbox + Sign In yourself.
 * The script detects the successful login and saves test-data/auth.json automatically.
 * After that, all test runs (npm run test:xmt) reuse the saved session — no login needed.
 */
import { chromium } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

const AUTH_PATH = path.resolve(process.cwd(), 'test-data/auth.json');
const BASE_URL  = 'https://endgame.qaops.smartersaas.com:9000/surpaas/';

(async () => {
  const browser = await chromium.launch({ headless: false, slowMo: 0 });
  const context = await browser.newContext();
  const page    = await context.newPage();

  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });

  console.log('\n========================================================');
  console.log('  Browser is open. Please:');
  console.log('  1. Tick the "Verify you are human" Cloudflare checkbox');
  console.log('  2. Click Sign In');
  console.log('  The script will auto-save auth.json once you are logged in.');
  console.log('========================================================\n');

  // Wait until the URL changes away from the login page (up to 5 minutes).
  await page.waitForURL(url => !url.toString().includes('login') && url.toString() !== BASE_URL, {
    timeout: 5 * 60 * 1000,
  }).catch(() => {});

  // Also accept if the dashboard/main page content is visible.
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});

  const isLoggedIn = await page.evaluate(() =>
    !document.body.innerText.includes('Sign In') || document.body.innerText.includes('Dashboard')
  ).catch(() => false);

  if (!isLoggedIn) {
    // Give extra time — user may still be on the page but logged in
    await page.waitForTimeout(3000);
  }

  fs.mkdirSync(path.dirname(AUTH_PATH), { recursive: true });
  await context.storageState({ path: AUTH_PATH });
  console.log(`\n✓ Auth state saved to: ${AUTH_PATH}`);
  console.log('  You can now run:  npm run test:xmt\n');

  await browser.close();
})();
