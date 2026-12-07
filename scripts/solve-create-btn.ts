import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized', '--window-size=2560,1400'] });
  const context = await browser.newContext({ viewport: { width: 2560, height: 1300 } });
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

  // Fill fields
  const groupInput = page.locator('#profilecreationForm\\:existingClustername_input');
  await groupInput.waitFor({ state: 'visible', timeout: 15000 });
  await groupInput.fill('XMT_Group');
  await page.waitForTimeout(1000);
  const appInput = page.locator('#profilecreationForm\\:existingAppusername_input');
  await appInput.fill('XMT_Application');
  await page.waitForTimeout(1000);

  // Analyze the drawer scroll container and button
  const analysis = await page.evaluate(() => {
    const btn = document.getElementById('profilecreationForm:create_application_profile_sidebar');
    if (!btn) return { error: 'button not found' };

    // Walk up to find scrollable ancestor
    let el: HTMLElement | null = btn;
    const scrollables: string[] = [];
    while (el && el !== document.body) {
      const style = window.getComputedStyle(el);
      if ((style.overflowY === 'auto' || style.overflowY === 'scroll') && el.scrollHeight > el.clientHeight) {
        scrollables.push(`${el.tagName}.${el.className.toString().substring(0, 40)} scrollH=${el.scrollHeight} clientH=${el.clientHeight}`);
      }
      el = el.parentElement;
    }

    const rect = btn.getBoundingClientRect();
    return {
      btnY: Math.round(rect.y),
      btnX: Math.round(rect.x),
      viewportH: window.innerHeight,
      viewportW: window.innerWidth,
      scrollables,
    };
  });
  console.log('=== BUTTON/DRAWER ANALYSIS ===');
  console.log(JSON.stringify(analysis, null, 2));

  // Scroll BOTH horizontally and vertically to the button within all scrollable ancestors
  await page.evaluate(() => {
    const btn = document.getElementById('profilecreationForm:create_application_profile_sidebar');
    if (!btn) return;
    btn.scrollIntoView({ block: 'center', inline: 'center' });
  });
  await page.waitForTimeout(1500);

  const afterScroll = await page.evaluate(() => {
    const btn = document.getElementById('profilecreationForm:create_application_profile_sidebar');
    const rect = btn!.getBoundingClientRect();
    return { btnX: Math.round(rect.x), btnY: Math.round(rect.y), inViewportX: rect.x >= 0 && rect.x < window.innerWidth };
  });
  console.log('After scrollIntoView(center):', JSON.stringify(afterScroll));

  // Find ALL "Create application profile" buttons and their positions/visibility
  console.log('\n=== ALL "Create application profile" buttons ===');
  const allBtns = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('button')).filter(b =>
      (b.textContent || '').toLowerCase().includes('create application profile')
    );
    return els.map(b => {
      const rect = b.getBoundingClientRect();
      const style = window.getComputedStyle(b);
      return {
        id: b.id,
        pos: `(${Math.round(rect.x)},${Math.round(rect.y)})`,
        size: `${Math.round(rect.width)}x${Math.round(rect.height)}`,
        display: style.display,
        visibility: style.visibility,
        inViewport: rect.x >= 0 && rect.x < window.innerWidth && rect.width > 0,
      };
    });
  });
  allBtns.forEach((b, i) => console.log(`[${i}] id="${b.id}" pos=${b.pos} size=${b.size} display=${b.display} vis=${b.visibility} inViewport=${b.inViewport}`));

  // Click the one that's actually in the viewport
  console.log('\nClicking the in-viewport button...');
  await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('button')).filter(b =>
      (b.textContent || '').toLowerCase().includes('create application profile')
    );
    const visible = els.find(b => {
      const rect = b.getBoundingClientRect();
      return rect.x >= 0 && rect.x < window.innerWidth && rect.width > 0;
    });
    if (visible) (visible as HTMLButtonElement).click();
  });

  await page.waitForTimeout(6000);
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

  // Verify profile created
  const createdCheck = await page.evaluate(() => document.body.innerText.includes('Register Cloud Account') || document.body.innerText.includes('TOTAL\n\n1'));
  console.log('Profile created (flow diagram/count):', createdCheck);
  const bodyText = await page.evaluate(() => document.body.innerText.substring(0, 500));
  console.log('Body text after:', bodyText.substring(0, 400));

  await page.screenshot({ path: 'reports/screenshots/after-create-click.png', fullPage: true });
  await page.waitForTimeout(12000);
  await browser.close();
}

main();
