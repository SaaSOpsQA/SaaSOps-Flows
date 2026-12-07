import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized'] });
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

  await page.locator('#menuCLinkForm\\:appsaascCmdLink').scrollIntoViewIfNeeded();
  await page.locator('#menuCLinkForm\\:appsaascCmdLink').click({ force: true });
  await page.waitForTimeout(5000);
  await page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(3000);

  await page.locator('button:has-text("Create Profile")').first().click();
  await page.waitForTimeout(4000);

  console.log('After Create Profile — screenshot 1');
  await page.screenshot({ path: 'reports/screenshots/step-a-create-profile.png', fullPage: true });

  // Click first Get Started
  await page.locator('button:has-text("Get Started")').first().click();
  await page.waitForTimeout(5000);

  console.log('After first Get Started — screenshot 2');
  await page.screenshot({ path: 'reports/screenshots/step-b-after-getstarted.png', fullPage: true });

  // Dump all visible input[type=radio] regardless of card
  const allRadios = await page.evaluate(() => {
    const els = document.querySelectorAll('input[type="radio"]');
    return Array.from(els).map(el => ({ id: el.id, name: (el as HTMLInputElement).name, visible: el.offsetWidth > 0 }));
  });
  console.log('All radios on page:', JSON.stringify(allRadios));

  // Dump text of the whole react panel
  const text = await page.evaluate(() => {
    const el = document.querySelector('#reactCompaas') as HTMLElement;
    return el ? el.innerText.substring(0, 1500) : 'no reactCompaas';
  });
  console.log('\n=== React panel text ===');
  console.log(text);

  await page.waitForTimeout(15000);
  await browser.close();
}

main();
