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

  // Open the existing profile (first Default_Profile)
  const profileName = await page.evaluate(() => {
    const all = Array.from(document.querySelectorAll('*'));
    for (const el of all) {
      const t = (el.textContent || '').trim();
      if (/^Default_Profile(-\d+)?$/.test(t) && (el as HTMLElement).offsetWidth > 0 && el.children.length === 0) return t;
    }
    return '';
  });
  console.log('Profile found:', profileName);
  if (profileName) {
    await page.locator(`text="${profileName}"`).first().click();
    await page.waitForTimeout(8000);
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  }

  // Inspect flow diagram nodes and their statuses
  console.log('\n=== FLOW DIAGRAM NODES ===');
  const nodes = await page.evaluate(() => {
    const els = document.querySelectorAll('[data-id^="node-"]');
    return Array.from(els).map(el => ({ dataId: el.getAttribute('data-id'), text: (el.textContent || '').trim().substring(0, 60) }));
  });
  nodes.forEach((n, i) => console.log(`[${i}] data-id="${n.dataId}" text="${n.text}"`));

  // Setup SaaSOps node content + Activate button
  console.log('\n=== node-2 (Setup SaaSOps) detail ===');
  const node2 = await page.locator('[data-id="node-2"]').first().textContent().catch(() => 'not found');
  console.log('node-2 text:', node2);

  console.log('\n=== BUTTONS containing Activate/Setup/Proceed ===');
  const btns = await page.evaluate(() => {
    const els = document.querySelectorAll('button, a[role="button"], .MuiButton-root, [role="button"], span');
    return Array.from(els).filter(el => el.offsetWidth > 0).map(el => ({ tag: el.tagName, id: el.id, text: (el.textContent || '').trim().substring(0, 40) })).filter(b => /activate|setup|proceed/i.test(b.text) && b.text.length < 40).slice(0, 20);
  });
  btns.forEach((b, i) => console.log(`[${i}] <${b.tag}> id="${b.id}" text="${b.text}"`));

  await page.screenshot({ path: 'reports/screenshots/flow-diagram-newzone.png', fullPage: true });
  await page.waitForTimeout(12000);
  await browser.close();
}

main();
