import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  await page.goto('https://automationtest.surpaassaas.com/surpaas/', { waitUntil: 'networkidle', timeout: 30000 });
  await page.locator('#loginForm\\:username').fill('dinesh@corenttech.com');
  await page.locator('#loginForm\\:password').fill('Corent@123$#');
  await page.locator('#loginForm\\:loginButton').click();
  await page.waitForLoadState('networkidle', { timeout: 30000 });
  await page.waitForTimeout(5000);

  // Check what unique elements appear after login
  console.log('URL:', page.url());
  console.log('\nSign In button visible:', await page.locator('#loginForm\\:loginButton').isVisible());
  console.log('Username input visible:', await page.locator('#loginForm\\:username').isVisible());
  
  // Look for post-login indicators
  const checks = [
    { selector: 'text="Customer:AutomationTest"', label: 'Customer header' },
    { selector: '#menuCLinkForm\\:appsaascCmdLink', label: 'SaaS Operations menu' },
    { selector: '#menuCLinkForm\\:appcCmdLink', label: 'Cloud Ops menu' },
    { selector: 'text="Administration"', label: 'Administration text' },
    { selector: 'text="(dinesh)"', label: 'Username display' },
    { selector: '[id*="menuCLinkForm"]', label: 'Any menu link' },
  ];

  console.log('\n=== POST-LOGIN INDICATORS ===');
  for (const check of checks) {
    const visible = await page.locator(check.selector).first().isVisible();
    console.log(`  ${visible ? '✅' : '❌'} ${check.label} — ${check.selector}`);
  }

  await browser.close();
}

main();
