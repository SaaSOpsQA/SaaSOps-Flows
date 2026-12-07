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

  // Click SaaS Operations
  console.log('Clicking SaaS Operations...');
  await page.locator('#menuCLinkForm\\:appsaascCmdLink').click();
  await page.waitForTimeout(5000);
  await page.waitForLoadState('networkidle', { timeout: 30000 });

  // Now look for sub-menus that expand — look for "Subscription Plan" or related
  console.log('\n=== All submenu items visible ===');
  const subMenus = await page.evaluate(() => {
    const items = document.querySelectorAll('[class*="submenu"] a, [class*="submenu"] span, li[class*="inner"] a');
    return Array.from(items)
      .map(el => ({ text: (el.textContent || '').trim(), id: el.id }))
      .filter(el => el.text.length > 0 && el.text.length < 60)
      .slice(0, 30);
  });
  subMenus.forEach((m, i) => console.log(`[${i}] id="${m.id}" text="${m.text}"`));

  // Now try clicking directly on the SaaS Operations in the sidebar to expand it
  console.log('\n=== Looking for expanded SaaS Operations submenu ===');
  const saasChildren = await page.evaluate(() => {
    // Find the SaaS Operations parent and look at siblings/children
    const saasLink = document.getElementById('menuCLinkForm:appsaascCmdLink');
    if (!saasLink) return ['SaaS link not found'];
    const parent = saasLink.closest('li');
    if (!parent) return ['parent li not found'];
    
    const subItems = parent.querySelectorAll('li a, li span');
    return Array.from(subItems)
      .map(el => `${el.tagName} id="${el.id}" text="${(el.textContent || '').trim().substring(0, 50)}"`)
      .slice(0, 20);
  });
  saasChildren.forEach(s => console.log(s));

  // Look for any "Subscription" within the page that's in the SaaS area
  console.log('\n=== All elements with subscription/plan IDs ===');
  const planElements = await page.evaluate(() => {
    const els = document.querySelectorAll('[id*="ubscription"], [id*="lan"], [id*="pricin"]');
    return Array.from(els)
      .map(el => `<${el.tagName}> id="${el.id}" text="${(el.textContent || '').trim().substring(0, 60)}" display=${window.getComputedStyle(el).display}`)
      .slice(0, 30);
  });
  planElements.forEach(e => console.log(e));

  await page.screenshot({ path: 'reports/screenshots/saas-ops-expanded.png', fullPage: true });
  console.log('\nDone');
  await browser.close();
}

main();
