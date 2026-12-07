import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  // Login
  await page.goto('https://automationtest.surpaassaas.com/surpaas/', { waitUntil: 'networkidle', timeout: 60000 });
  await page.locator('#loginForm\\:username').fill('dinesh@corenttech.com');
  await page.locator('#loginForm\\:password').fill('Corent@123$#');
  await page.locator('#loginForm\\:loginButton').click();
  await page.waitForLoadState('networkidle', { timeout: 60000 });
  await page.waitForTimeout(8000);

  console.log('Logged in. Navigating to SaaS Operations...');

  // Click SaaS Operations menu item
  await page.locator('#menuCLinkForm\\:appsaascCmdLink').click();
  await page.waitForLoadState('networkidle', { timeout: 30000 });
  await page.waitForTimeout(5000);

  console.log('URL after SaaS Operations:', page.url());

  // Look for subscription plan or create button
  const visibleText = await page.evaluate(() => {
    return document.body.innerText.substring(0, 5000);
  });
  console.log('\n=== VISIBLE TEXT AFTER SAAS OPERATIONS ===');
  console.log(visibleText.substring(0, 3000));

  // Look for buttons/links with "create", "add", "new", "subscription", "plan"
  console.log('\n=== BUTTONS/LINKS WITH CREATE/ADD/PLAN/SUBSCRIPTION ===');
  const actionElements = await page.evaluate(() => {
    const elements = document.querySelectorAll('button, a, span, input[type="button"]');
    return Array.from(elements)
      .map(el => ({ 
        tag: el.tagName, 
        id: el.id, 
        text: (el.textContent || '').trim().substring(0, 60),
        className: el.className.substring(0, 60),
      }))
      .filter(el => {
        const t = el.text.toLowerCase();
        return (t.includes('create') || t.includes('add') || t.includes('new') || 
                t.includes('subscription') || t.includes('plan')) && el.text.length < 60;
      })
      .slice(0, 30);
  });
  actionElements.forEach((el, i) => console.log(`[${i}] <${el.tag}> id="${el.id}" text="${el.text}"`));

  // Look for tabs
  console.log('\n=== TAB ELEMENTS ===');
  const tabs = await page.evaluate(() => {
    const elements = document.querySelectorAll('.ui-tabs-header li, [role="tab"], .ui-tabmenuitem');
    return Array.from(elements)
      .map(el => ({ text: (el.textContent || '').trim().substring(0, 40), id: el.id, className: el.className.substring(0, 50) }))
      .filter(el => el.text.length > 0)
      .slice(0, 20);
  });
  tabs.forEach((t, i) => console.log(`[${i}] id="${t.id}" text="${t.text}" class="${t.className}"`));

  await page.screenshot({ path: 'reports/screenshots/saas-operations.png', fullPage: true });
  console.log('\nScreenshot saved');
  await browser.close();
}

main();
