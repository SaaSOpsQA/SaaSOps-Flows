import { chromium } from 'playwright';
import { FlowDataReader } from '../utils/flow-data-reader';

async function main() {
  const flow = FlowDataReader.readFlow('XMT');
  const cloud = FlowDataReader.readCloudAccount();

  const browser = await chromium.launch({ headless: false, args: ['--start-maximized', '--window-position=0,0', '--window-size=1920,1080'] });
  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();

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

  // Setup node-1
  const node = page.locator('[data-id="node-1"]').first();
  await node.scrollIntoViewIfNeeded().catch(() => {});
  const setupBtn = node.locator(':text-is("Setup")').first();
  if (await setupBtn.isVisible().catch(() => false)) await setupBtn.click({ force: true });
  else await node.click({ force: true });
  await page.waitForTimeout(6000);
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

  // Inspect the cloud account area — how are existing accounts shown?
  console.log('\n=== CLOUD ACCOUNT AREA — dropdowns / selects / account cards ===');
  const accountEls = await page.evaluate(() => {
    const els = document.querySelectorAll('select, [role="combobox"], .MuiSelect-root, [class*="dropdown"], [class*="account"]');
    return Array.from(els).filter(el => (el as HTMLElement).offsetWidth > 0).map(el => ({
      tag: el.tagName, id: el.id, className: el.className.toString().substring(0, 50), text: (el.textContent || '').trim().substring(0, 60),
    })).slice(0, 15);
  });
  accountEls.forEach((e, i) => console.log(`[${i}] <${e.tag}> id="${e.id}" class="${e.className}" text="${e.text}"`));

  // Does XMTcp appear anywhere?
  const xmtcpVisible = await page.locator('text="XMTcp"').first().isVisible().catch(() => false);
  console.log('XMTcp visible on page:', xmtcpVisible);

  // Full body text of this panel
  console.log('\n=== PANEL TEXT ===');
  const text = await page.evaluate(() => document.body.innerText);
  const idx = text.indexOf('Cloud Provider') !== -1 ? text.indexOf('Cloud Provider') : text.indexOf('Register Cloud');
  console.log(text.substring(idx, idx + 1000));

  // Click Sync and see what VM list appears
  console.log('\n=== Clicking Sync ===');
  const syncBtn = page.locator('button:has-text("Sync"), :text-is("Sync")').first();
  if (await syncBtn.isVisible().catch(() => false)) {
    await syncBtn.click({ force: true });
    await page.waitForTimeout(12000);
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  }

  // Inspect VM list
  console.log('\n=== VM LIST after Sync ===');
  const vmRows = await page.evaluate(() => {
    const rows = document.querySelectorAll('tr, [role="row"], [class*="MuiTableRow"]');
    return Array.from(rows).filter(el => (el as HTMLElement).offsetWidth > 0 && (el.textContent || '').trim().length > 3).map(el => (el.textContent || '').trim().substring(0, 100)).slice(0, 15);
  });
  vmRows.forEach((r, i) => console.log(`[${i}] ${r}`));

  console.log('\n=== VM TABLE HEADERS / NAME COLUMN ===');
  const vmText = await page.evaluate(() => {
    const t = document.body.innerText;
    const idx = t.indexOf('VM NAME') !== -1 ? t.indexOf('VM NAME') : (t.indexOf('IP ADDRESS') !== -1 ? t.indexOf('IP ADDRESS') - 50 : 0);
    return t.substring(idx, idx + 500);
  });
  console.log(vmText);

  await page.screenshot({ path: 'reports/screenshots/vm-sync.png', fullPage: true });
  await page.waitForTimeout(15000);
  await browser.close();
}

main();
