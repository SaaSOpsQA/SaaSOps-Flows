import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized'] });
  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();

  // Login
  await page.goto('https://automationzone.surpaassaas.com/surpaas/', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(3000);
  await page.locator('#loginForm\\:username').waitFor({ state: 'visible', timeout: 30000 });
  await page.locator('#loginForm\\:username').fill('dinesh@corenttech.com');
  await page.locator('#loginForm\\:password').fill('Corent@123$#');
  await page.locator('#loginForm\\:loginButton').click();
  await page.waitForLoadState('networkidle', { timeout: 60000 });
  await page.waitForTimeout(10000);

  // Navigate to Marketizer
  console.log('Navigating to Marketizer...');
  await page.locator('#mainPanel_blocker').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  await page.locator('#menuCLinkForm\\:appMarketizercCmdLink').click({ force: true });
  await page.waitForTimeout(5000);
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});

  // Look for existing publishement and click Resume/View
  console.log('Looking for existing publishement...');
  const resumeBtn = page.locator('button:has-text("Resume"), a:has-text("Resume")').first();
  const viewBtn = page.locator('button:has-text("View"), a:has-text("View")').first();
  
  const resumeVisible = await resumeBtn.isVisible().catch(() => false);
  const viewVisible = await viewBtn.isVisible().catch(() => false);
  
  console.log('Resume visible:', resumeVisible);
  console.log('View visible:', viewVisible);

  if (resumeVisible) {
    await resumeBtn.click();
  } else if (viewVisible) {
    await viewBtn.click();
  } else {
    console.log('No Resume/View — trying to create new...');
    const createBtn = page.locator('#appandoffersetupHomeListForm button:has-text("Create")').first();
    await createBtn.scrollIntoViewIfNeeded();
    await createBtn.click({ force: true });
    await page.waitForTimeout(3000);
    const appInput = page.locator('#appcreatestatusdialog\\:existingAppName_input');
    await appInput.waitFor({ state: 'visible', timeout: 10000 });
    await appInput.fill('AtlasIQ');
    await page.waitForTimeout(1000);
    await page.locator('label:has-text("SaaSOps")').click();
    await page.waitForTimeout(500);
    await page.locator('#appcreatestatusdialog button:has-text("OK")').first().click();
  }

  await page.waitForTimeout(8000);
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});

  // NOW we are inside the publishement — inspect what's here
  console.log('\n=== INSIDE PUBLISHEMENT — ALL BUTTONS ===');
  const buttons = await page.evaluate(() => {
    const els = document.querySelectorAll('button, a.ui-button, [role="button"], .MuiButtonBase-root');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({
        tag: el.tagName,
        id: el.id,
        text: (el.textContent || '').trim().substring(0, 50),
        className: el.className.substring(0, 120),
        ariaLabel: el.getAttribute('aria-label') || '',
        title: el.getAttribute('title') || '',
        rect: el.getBoundingClientRect(),
      }))
      .slice(0, 40);
  });
  buttons.forEach((b, i) => console.log(`[${i}] <${b.tag}> id="${b.id}" text="${b.text}" title="${b.title}" aria="${b.ariaLabel}" class="${b.className.substring(0, 80)}" pos=(${Math.round(b.rect.x)},${Math.round(b.rect.y)})`));

  // Specifically look for MUI icon buttons
  console.log('\n=== MUI ICON BUTTONS ===');
  const muiBtns = await page.evaluate(() => {
    const els = document.querySelectorAll('.MuiIconButton-root, [class*="MuiIconButton"]');
    return Array.from(els)
      .map(el => ({
        tag: el.tagName,
        id: el.id,
        className: el.className.substring(0, 120),
        ariaLabel: el.getAttribute('aria-label') || '',
        title: el.getAttribute('title') || '',
        visible: el.offsetWidth > 0 && el.offsetHeight > 0,
        svgContent: el.querySelector('svg')?.getAttribute('data-testid') || el.querySelector('svg path')?.getAttribute('d')?.substring(0, 30) || '',
        rect: el.getBoundingClientRect(),
      }));
  });
  muiBtns.forEach((b, i) => console.log(`[${i}] class="${b.className.substring(0, 80)}" aria="${b.ariaLabel}" title="${b.title}" visible=${b.visible} svg="${b.svgContent}" pos=(${Math.round(b.rect.x)},${Math.round(b.rect.y)})`));

  // Look for add/create/plus icons
  console.log('\n=== SVG ICONS (looking for + / add) ===');
  const svgs = await page.evaluate(() => {
    const els = document.querySelectorAll('svg');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({
        testId: el.getAttribute('data-testid') || '',
        parentClass: el.parentElement?.className.substring(0, 80) || '',
        parentId: el.parentElement?.id || '',
        parentTag: el.parentElement?.tagName || '',
        pathD: el.querySelector('path')?.getAttribute('d')?.substring(0, 40) || '',
      }))
      .slice(0, 20);
  });
  svgs.forEach((s, i) => console.log(`[${i}] testId="${s.testId}" parentTag=<${s.parentTag}> parentId="${s.parentId}" parentClass="${s.parentClass.substring(0, 60)}" path="${s.pathD}"`));

  // Scroll down and check again
  console.log('\n=== AFTER SCROLLING DOWN ===');
  await page.evaluate(() => window.scrollBy(0, 600));
  await page.waitForTimeout(2000);

  const muiBtnsAfterScroll = await page.evaluate(() => {
    const els = document.querySelectorAll('.MuiIconButton-root, [class*="MuiIconButton"]');
    return Array.from(els)
      .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0)
      .map(el => ({
        className: el.className.substring(0, 100),
        ariaLabel: el.getAttribute('aria-label') || '',
        title: el.getAttribute('title') || '',
        rect: el.getBoundingClientRect(),
        inViewport: el.getBoundingClientRect().top >= 0 && el.getBoundingClientRect().top < window.innerHeight,
      }));
  });
  muiBtnsAfterScroll.forEach((b, i) => console.log(`[${i}] class="${b.className.substring(0, 70)}" aria="${b.ariaLabel}" title="${b.title}" inViewport=${b.inViewport} pos=(${Math.round(b.rect.x)},${Math.round(b.rect.y)})`));

  await page.screenshot({ path: 'reports/screenshots/inside-publishement.png', fullPage: true });
  console.log('\nScreenshot saved');
  await page.waitForTimeout(10000);
  await browser.close();
}

main();
