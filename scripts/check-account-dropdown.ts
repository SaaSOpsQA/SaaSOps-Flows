import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized', '--window-position=0,0', '--window-size=1920,1080'] });
  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();

  await page.goto('https://automationzone.surpaassaas.com/surpaas/', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(5000);
  await page.locator('input[name="username"]').first().fill('dinesh@corenttech.com');
  await page.locator('input[name="password"]').first().fill('Corent@123$#');
  await page.locator('button:has-text("Sign In")').first().click();
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(12000);

  await page.locator('a:has-text("SaaS Operation"), span:has-text("SaaS Operation")').first().click({ force: true });
  await page.waitForTimeout(6000);
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});

  // Open the first Default_Profile
  const profileName = await page.evaluate(() => {
    const all = Array.from(document.querySelectorAll('*'));
    for (const el of all) {
      const t = (el.textContent || '').trim();
      if (/^Default_Profile(-\d+)?$/.test(t) && (el as HTMLElement).offsetWidth > 0 && el.children.length === 0) return t;
    }
    return '';
  });
  if (profileName) {
    await page.locator(`text="${profileName}"`).first().click();
    await page.waitForTimeout(8000);
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  }

  // node-1 should be completed; click its Setup to open Register Cloud Account
  const node = page.locator('[data-id="node-1"]').first();
  await node.scrollIntoViewIfNeeded().catch(() => {});
  const setupBtn = node.locator(':text-is("Setup")').first();
  if (await setupBtn.isVisible().catch(() => false)) await setupBtn.click({ force: true });
  else await node.click({ force: true });
  await page.waitForTimeout(6000);
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

  // Find and open the account dropdown
  console.log('\n=== ACCOUNT DROPDOWN ===');
  const dropdown = page.locator('div.MuiSelect-select, [class*="MuiSelect-select"]').first();
  const dropdownVisible = await dropdown.isVisible().catch(() => false);
  console.log('Dropdown visible:', dropdownVisible);
  console.log('Dropdown current text:', await dropdown.textContent().catch(() => ''));

  if (dropdownVisible) {
    await dropdown.click({ force: true });
    await page.waitForTimeout(2000);

    // List all options in order
    const options = await page.evaluate(() => {
      const els = document.querySelectorAll('li[role="option"], [role="option"]');
      return Array.from(els).filter(el => (el as HTMLElement).offsetWidth > 0).map((el, i) => ({ index: i, text: (el.textContent || '').trim() }));
    });
    console.log('\n=== DROPDOWN OPTIONS (in order) ===');
    options.forEach(o => console.log(`[${o.index}] "${o.text}"`));
  }

  await page.screenshot({ path: 'reports/screenshots/account-dropdown.png', fullPage: true });
  await page.waitForTimeout(12000);
  await browser.close();
}

main();
