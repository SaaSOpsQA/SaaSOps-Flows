import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  // Login first
  await page.goto('https://automationtest.surpaassaas.com/surpaas/', { waitUntil: 'networkidle', timeout: 30000 });
  await page.locator('#loginForm\\:username').fill('dinesh@corenttech.com');
  await page.locator('#loginForm\\:password').fill('Corent@123$#');
  await page.locator('#loginForm\\:loginButton').click();
  await page.waitForLoadState('networkidle', { timeout: 30000 });

  console.log('\n=== POST-LOGIN URL ===');
  console.log(page.url());

  // Look for navigation menus / sidebars
  const navItems = await page.evaluate(() => {
    // Try various selectors for menu items
    const selectors = [
      '.ui-menu-list li a',
      '.ui-menuitem a',
      'nav a',
      '.sidebar a',
      '[class*="menu"] a',
      '[class*="nav"] a',
      '.ui-panelmenu-content a',
      '.ui-tree-node-content',
    ];

    const allLinks: { text: string; href: string; id: string; className: string }[] = [];
    for (const sel of selectors) {
      const elements = document.querySelectorAll(sel);
      elements.forEach((el) => {
        const text = el.textContent?.trim() || '';
        if (text && text.length < 60) {
          allLinks.push({
            text,
            href: (el as HTMLAnchorElement).href || '',
            id: el.id,
            className: el.className.substring(0, 60),
          });
        }
      });
    }
    return allLinks;
  });

  console.log('\n=== NAVIGATION MENU ITEMS ===');
  const unique = [...new Map(navItems.map(item => [item.text, item])).values()];
  unique.slice(0, 40).forEach((item, i) => {
    console.log(`[${i}] "${item.text}" | id: ${item.id}`);
  });

  // Look for subscription-related elements
  const subscriptionElements = await page.evaluate(() => {
    const body = document.body.innerHTML.toLowerCase();
    const matches: string[] = [];
    if (body.includes('subscription')) matches.push('Found "subscription" in page');
    if (body.includes('plan')) matches.push('Found "plan" in page');
    if (body.includes('create')) matches.push('Found "create" in page');

    // Find elements with subscription-related text
    const allElements = document.querySelectorAll('*');
    const subElements: { tag: string; text: string; id: string }[] = [];
    allElements.forEach((el) => {
      const text = el.textContent?.trim() || '';
      if (text.length > 2 && text.length < 40 && 
          (text.toLowerCase().includes('subscription') || text.toLowerCase().includes('plan'))) {
        if (el.children.length === 0 || el.tagName === 'A' || el.tagName === 'SPAN') {
          subElements.push({
            tag: el.tagName,
            text: text.substring(0, 50),
            id: el.id,
          });
        }
      }
    });
    return { matches, subElements: subElements.slice(0, 30) };
  });

  console.log('\n=== SUBSCRIPTION-RELATED CONTENT ===');
  console.log(subscriptionElements.matches);
  subscriptionElements.subElements.forEach((el, i) => {
    console.log(`[${i}] <${el.tag}> "${el.text}" id="${el.id}"`);
  });

  await page.screenshot({ path: 'reports/screenshots/post-login.png', fullPage: true });
  console.log('\nScreenshot saved: reports/screenshots/post-login.png');

  await browser.close();
}

main();
