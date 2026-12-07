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
  await page.locator('button:has-text("Get Started")').first().click();
  await page.waitForTimeout(4000);
  await page.locator('text="Select this if your existing SaaS application is multi-tenant and you want our platform to actively manage your cloud infrastructure."').first().click({ force: true });
  await page.waitForTimeout(2000);
  await page.locator('button:has-text("Get Started"), button:has-text("Choose a Model")').last().click({ force: true });
  await page.waitForTimeout(5000);
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

  // Fill group + app
  const groupInput = page.locator('#profilecreationForm\\:existingClustername_input');
  await groupInput.waitFor({ state: 'visible', timeout: 15000 });
  await groupInput.evaluate((el: any) => el.scrollIntoView({ block: 'center' }));
  await groupInput.click({ force: true });
  await groupInput.press('Control+A');
  await groupInput.press('Delete');
  await groupInput.pressSequentially('XMT_Group', { delay: 80 });
  await page.waitForTimeout(1500);

  const appInput = page.locator('#profilecreationForm\\:existingAppusername_input');
  await appInput.click({ force: true });
  await appInput.press('Control+A');
  await appInput.press('Delete');
  await appInput.pressSequentially('XMT_Application', { delay: 80 });
  await page.waitForTimeout(1500);

  // Inspect the Create Application Profile button and its container
  console.log('\n=== CREATE APP PROFILE BUTTON INFO ===');
  const info = await page.evaluate(() => {
    const btn = document.getElementById('profilecreationForm:create_application_profile_sidebar');
    if (!btn) return 'button not found';
    const rect = btn.getBoundingClientRect();
    const drawer = btn.closest('[class*="Drawer"], [class*="drawer"], .MuiDrawer-paper');
    const drawerRect = drawer?.getBoundingClientRect();
    return {
      btnPos: `(${Math.round(rect.x)},${Math.round(rect.y)})`,
      btnSize: `${Math.round(rect.width)}x${Math.round(rect.height)}`,
      viewportH: window.innerHeight,
      viewportW: window.innerWidth,
      inViewport: rect.y >= 0 && rect.y < window.innerHeight && rect.x >= 0 && rect.x < window.innerWidth,
      drawerClass: drawer?.className?.toString().substring(0, 60) || 'no drawer',
      drawerScrollable: drawer ? (drawer.scrollHeight > drawer.clientHeight) : false,
    };
  });
  console.log(JSON.stringify(info, null, 2));

  await page.screenshot({ path: 'reports/screenshots/create-btn-state.png', fullPage: false });
  console.log('Viewport screenshot saved');
  await page.waitForTimeout(15000);
  await browser.close();
}

main();
