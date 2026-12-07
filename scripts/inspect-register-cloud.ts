import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized', '--window-size=1920,1080'] });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1000 } });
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

  // Create profile flow
  await page.locator('button:has-text("Create Profile")').first().click();
  await page.waitForTimeout(4000);
  await page.locator('button:has-text("Get Started")').first().click();
  await page.waitForTimeout(4000);
  await page.locator('text="Select this if your existing SaaS application is multi-tenant and you want our platform to actively manage your cloud infrastructure."').first().click({ force: true });
  await page.waitForTimeout(2000);
  await page.locator('button:has-text("Get Started"), button:has-text("Choose a Model")').last().click({ force: true });
  await page.waitForTimeout(5000);
  await page.locator('#profilecreationForm\\:existingClustername_input').waitFor({ state: 'visible', timeout: 15000 });
  await page.locator('#profilecreationForm\\:existingClustername_input').fill('XMT_Group');
  await page.waitForTimeout(1000);
  await page.locator('#profilecreationForm\\:existingAppusername_input').fill('XMT_Application');
  await page.waitForTimeout(1000);
  await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll('button')).filter(b => (b.textContent || '').toLowerCase().includes('create application profile'));
    const visible = buttons.find(b => { const r = b.getBoundingClientRect(); return r.x >= 0 && r.x < window.innerWidth && r.width > 0; });
    if (visible) (visible as HTMLButtonElement).click();
  });
  await page.waitForTimeout(8000);
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});

  // Now inside the flow diagram — click "Register Cloud Account" node
  console.log('\n=== FLOW DIAGRAM — looking for Register Cloud Account ===');
  const regNode = page.locator('text="Register Cloud Account"').first();
  const regVisible = await regNode.isVisible().catch(() => false);
  console.log('Register Cloud Account node visible:', regVisible);

  if (regVisible) {
    await regNode.click();
    await page.waitForTimeout(5000);
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  }

  console.log('\n=== REGISTER CLOUD ACCOUNT — VISIBLE TEXT ===');
  const text = await page.evaluate(() => document.body.innerText.substring(0, 2500));
  console.log(text.substring(0, 2000));

  console.log('\n=== CLOUD PROVIDER OPTIONS / BUTTONS ===');
  const els = await page.evaluate(() => {
    const items = document.querySelectorAll('button, a, [role="button"], img, [class*="provider"], [class*="cloud"]');
    return Array.from(items)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({ tag: el.tagName, id: el.id, text: (el.textContent || '').trim().substring(0, 40), alt: el.getAttribute('alt') || '', className: el.className.toString().substring(0, 40) }))
      .filter(e => e.text.length > 0 || e.alt.length > 0)
      .slice(0, 30);
  });
  els.forEach((e, i) => console.log(`[${i}] <${e.tag}> id="${e.id}" text="${e.text}" alt="${e.alt}"`));

  await page.screenshot({ path: 'reports/screenshots/register-cloud-account.png', fullPage: true });
  console.log('\nScreenshot saved');
  await page.waitForTimeout(15000);
  await browser.close();
}

main();
