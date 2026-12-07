import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized', '--window-position=0,0', '--window-size=1920,1080'] });
  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();

  await page.goto('https://automationzone.surpaassaas.com/surpaas/', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(5000);

  // Login with new React form
  await page.locator('input[name="username"], input[placeholder="Enter your username"]').first().fill('dinesh@corenttech.com');
  await page.locator('input[name="password"], input[placeholder="Enter your password"]').first().fill('Corent@123$#');
  await page.locator('button:has-text("Sign In")').first().click();
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(12000);

  console.log('URL after login:', page.url());

  // Dump all menu links
  console.log('\n=== MENU LINKS (sidebar nav) ===');
  const links = await page.evaluate(() => {
    const els = document.querySelectorAll('a[id], a, span[id]');
    return Array.from(els)
      .filter(el => {
        const t = (el.textContent || '').trim();
        return el.offsetWidth > 0 && t.length > 0 && t.length < 40;
      })
      .map(el => ({ tag: el.tagName, id: el.id, text: (el.textContent || '').trim() }))
      .filter(l => ['SaaS Operations','SaaS Success','Marketizer','Administration','Cloud Ops','Applications','Dashboard'].some(k => l.text.includes(k)))
      .slice(0, 20);
  });
  links.forEach((l, i) => console.log(`[${i}] <${l.tag}> id="${l.id}" text="${l.text}"`));

  // Check specific SaaS Operations menu id
  const saasOpsById = await page.locator('#menuCLinkForm\\:appsaascCmdLink').isVisible().catch(() => false);
  console.log('\n#menuCLinkForm:appsaascCmdLink visible:', saasOpsById);

  const saasOpsByText = await page.locator('text="SaaS Operations"').first().isVisible().catch(() => false);
  console.log('text="SaaS Operations" visible:', saasOpsByText);

  console.log('\n=== VISIBLE TEXT (first 1000) ===');
  const text = await page.evaluate(() => document.body.innerText.substring(0, 1000));
  console.log(text);

  await page.screenshot({ path: 'reports/screenshots/post-login-nav.png', fullPage: true });
  await page.waitForTimeout(10000);
  await browser.close();
}

main();
