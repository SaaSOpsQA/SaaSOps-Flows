import { chromium } from 'playwright';
import { FlowDataReader } from '../utils/flow-data-reader';

async function main() {
  const flow = FlowDataReader.readFlow('XMT');
  const cloud = FlowDataReader.readCloudAccount();

  const browser = await chromium.launch({ headless: false, args: ['--start-maximized', '--window-position=0,0', '--window-size=1920,1080'] });
  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();

  // Login
  await page.goto('https://automationzone.qaops.smartersaas.com:9000/surpaas/', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(3000);
  await page.locator('#loginForm\\:username').waitFor({ state: 'visible', timeout: 30000 });
  await page.locator('#loginForm\\:username').fill('dinesh@corenttech.com');
  await page.locator('#loginForm\\:password').fill('Corent@123$#');
  await page.locator('#loginForm\\:loginButton').click();
  await page.waitForLoadState('networkidle', { timeout: 60000 });
  await page.waitForTimeout(10000);

  await page.locator('#menuCLinkForm\\:appsaascCmdLink').click({ force: true });
  await page.waitForTimeout(8000);
  await page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(4000);
  await page.locator('text="Default_Profile"').first().click({ force: true });
  await page.waitForTimeout(8000);
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});

  // Click Setup SaaSOps node directly (node-2) to inspect its screen
  const node = page.locator('[data-id="node-2"]').first();
  await node.scrollIntoViewIfNeeded().catch(() => {});
  const setupBtn = node.locator(':text-is("Setup")').first();
  if (await setupBtn.isVisible().catch(() => false)) await setupBtn.click({ force: true });
  else await node.click({ force: true });
  await page.waitForTimeout(6000);
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

  console.log('\n=== SETUP SAASOPS SERVICE — VISIBLE TEXT ===');
  const text = await page.evaluate(() => document.body.innerText);
  const idx = text.indexOf('SaaSOps') !== -1 ? text.indexOf('Setup SaaSOps') : 0;
  console.log(text.substring(idx, idx + 1200));

  console.log('\n=== BUTTONS ===');
  const btns = await page.evaluate(() => {
    const els = document.querySelectorAll('button, a[role="button"], .MuiButton-root, [role="button"]');
    return Array.from(els).filter(el => (el as HTMLElement).offsetWidth > 0).map(el => ({ id: el.id, text: (el.textContent || '').trim().substring(0, 40) })).filter(b => b.text.length > 0).slice(0, 25);
  });
  btns.forEach((b, i) => console.log(`[${i}] id="${b.id}" text="${b.text}"`));

  await page.screenshot({ path: 'reports/screenshots/saasops-setup.png', fullPage: true });
  await page.waitForTimeout(15000);
  await browser.close();
}

main();
