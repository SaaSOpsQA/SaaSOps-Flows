import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized', '--window-position=0,0', '--window-size=1920,1080'] });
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

  await page.locator('#menuCLinkForm\\:appsaascCmdLink').click({ force: true });
  await page.waitForTimeout(8000);
  await page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(4000);

  await page.locator('text="Default_Profile"').first().click({ force: true });
  await page.waitForTimeout(8000);
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});

  // Inspect the "Register Cloud Account" node structure
  console.log('\n=== REGISTER CLOUD ACCOUNT NODE STRUCTURE ===');
  const nodeInfo = await page.evaluate(() => {
    const target = Array.from(document.querySelectorAll('*')).find(el => (el.textContent || '').trim() === 'Register Cloud Account' && (el as HTMLElement).offsetWidth > 0);
    if (!target) return { error: 'node not found' };

    // Walk up to find the React Flow node container (usually has class react-flow__node or data-id)
    let el: HTMLElement | null = target as HTMLElement;
    const chain: string[] = [];
    for (let i = 0; i < 6 && el; i++) {
      chain.push(`<${el.tagName}> class="${el.className.toString().substring(0, 60)}" data-id="${el.getAttribute('data-id') || ''}"`);
      el = el.parentElement;
    }
    const rect = (target as HTMLElement).getBoundingClientRect();
    return { chain, pos: `(${Math.round(rect.x)},${Math.round(rect.y)})`, size: `${Math.round(rect.width)}x${Math.round(rect.height)}` };
  });
  console.log(JSON.stringify(nodeInfo, null, 2));

  // List all react-flow nodes
  console.log('\n=== REACT FLOW NODES ===');
  const nodes = await page.evaluate(() => {
    const els = document.querySelectorAll('.react-flow__node, [data-id], [class*="react-flow"]');
    return Array.from(els).filter(el => (el as HTMLElement).offsetWidth > 0).map(el => ({
      className: el.className.toString().substring(0, 50),
      dataId: el.getAttribute('data-id') || '',
      text: (el.textContent || '').trim().substring(0, 40),
    })).slice(0, 20);
  });
  nodes.forEach((n, i) => console.log(`[${i}] class="${n.className}" data-id="${n.dataId}" text="${n.text}"`));

  await page.screenshot({ path: 'reports/screenshots/flow-nodes.png', fullPage: true });
  await page.waitForTimeout(12000);
  await browser.close();
}

main();
