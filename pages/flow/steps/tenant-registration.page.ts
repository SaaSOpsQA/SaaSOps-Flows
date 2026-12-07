import { Page } from '@playwright/test';
import { FlowPage } from '../flow.page';
import { FlowStepDef } from '../flow.types';

/**
 * TenantRegistrationPage — Tenant registration (opened from the subscription plan registration URL).
 */
export class TenantRegistrationPage extends FlowPage {
  /**
   * After creating the plan, the form redirects to the SUMMARY tab which shows
   * the "Registration URL" (the provisioning URL used for tenant creation).
   * Wait for it, capture it, and open it in a NEW browser tab. Returns the URL.
   */
  async captureAndOpenRegistrationUrl(timeoutMs: number = 60000): Promise<string> {
    this.log('Waiting for Summary page / Registration URL');

    let url = '';
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      url = await this.page.evaluate(() => {
        const body = document.body.innerText;
        const m = body.match(/https?:\/\/[^\s]+provision[^\s]*/i);
        if (m) return m[0];
        const a = Array.from(document.querySelectorAll('a[href*="provision"]'))
          .map(el => (el as HTMLAnchorElement).href)[0];
        return a || '';
      }).catch(() => '');
      if (url) break;
      await this.waitDomSettled(400, 2000);
    }

    if (!url) {
      this.log('⚠ Registration URL not found on Summary page');
      return '';
    }
    this.log(`✓ Registration URL: ${url}`);

    const context = this.page.context();
    const newTab = await context.newPage();
    await newTab.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch((e) =>
      this.log(`⚠ New tab navigation issue: ${e}`));
    await newTab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    this.log('✓ Opened Registration URL in a new tab');

    this.registrationTab = newTab;
    this.registrationUrl = url;
    return url;
  }

  /** The Registration (provisioning) URL captured from the Summary page. */
  public registrationUrl = '';

  /** The new tab opened at the Registration URL (for tenant creation). */
  public registrationTab: Page | null = null;

  /**
   * Fill the tenant Registration ("Welcome Aboard") page on the registration
   * tab, accept the terms, and click "Create My Account".
   * Fields: Account Name, Country (dropdown), Username, Password, Confirm
   * Password, agreement checkbox.
   */
  async fillTenantRegistration(cfg: {
    accountName: string; country: string; username: string; password: string;
    email?: string; challengeQuestion?: string; challengeAnswer?: string;
  }): Promise<boolean> {
    const tab = this.registrationTab;
    if (!tab) { this.log('⚠ No registration tab available'); return false; }
    this.log(`Filling tenant registration — account:"${cfg.accountName}" country:"${cfg.country}" user:"${cfg.username}"`);
    await tab.bringToFront().catch(() => {});
    await tab.waitForLoadState('domcontentloaded', { timeout: 30000 }).catch(() => {});
    await tab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});

    const fill = async (selectors: string[], value: string, label: string) => {
      if (!value) return;
      for (const sel of selectors) {
        const inp = tab.locator(sel).first();
        if (await inp.isVisible().catch(() => false)) {
          await inp.scrollIntoViewIfNeeded().catch(() => {});
          await inp.click({ force: true }).catch(() => {});
          await inp.fill('').catch(() => {});
          await inp.pressSequentially(value, { delay: 25 }).catch(async () => { await inp.fill(value).catch(() => {}); });
          this.log(`  ✓ ${label} = "${label.toLowerCase().includes('password') ? '••••' : value}"`);
          return;
        }
      }
      this.log(`  ⚠ ${label} field not found`);
    };

    // Account Name
    await fill(['input[placeholder*="account name" i]', 'input[name*="account" i]'], cfg.accountName, 'Account Name');

    // Country — dropdown ("Select country"). Click and pick the matching option.
    if (cfg.country) {
      const countryCtl = tab.locator(
        'input[placeholder*="Select country" i], [role="combobox"]:has-text("Select country"), ' +
        'div.MuiSelect-select, [role="combobox"], select'
      ).first();
      if (await countryCtl.isVisible().catch(() => false)) {
        await countryCtl.click({ force: true }).catch(() => {});
        await tab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
        // Type to filter if it's a searchable autocomplete.
        await tab.keyboard.type(cfg.country, { delay: 40 }).catch(() => {});
        await tab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
        const picked = await tab.evaluate((c) => {
          const n = (s: string) => (s || '').trim().toLowerCase();
          const want = n(c);
          const opts = Array.from(document.querySelectorAll('li[role="option"], .MuiMenu-list li, li, option'));
          let el = opts.find(o => n(o.textContent || '') === want) as HTMLElement | undefined;
          if (!el) el = opts.find(o => n(o.textContent || '').includes(want)) as HTMLElement | undefined;
          if (el) { el.click(); return el.textContent?.trim() || ''; }
          return '';
        }, cfg.country).catch(() => '');
        if (picked) this.log(`  ✓ Country = "${picked}"`);
        else { await tab.keyboard.press('Enter').catch(() => {}); this.log(`  Country: typed "${cfg.country}" (no option matched — pressed Enter)`); }
        await tab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
      } else {
        this.log('  ⚠ Country dropdown not found');
      }
    }

    // Username
    await fill(['input[placeholder*="username" i]', 'input[name*="user" i]', 'input[type="email"]'], cfg.username, 'Username');

    // Password + Confirm Password
    const pwInputs = tab.locator('input[type="password"]');
    const pwCount = await pwInputs.count().catch(() => 0);
    if (cfg.password && pwCount >= 1) {
      await pwInputs.nth(0).fill(cfg.password).catch(() => {});
      this.log('  ✓ Password = "••••"');
    }
    if (cfg.password && pwCount >= 2) {
      await pwInputs.nth(1).fill(cfg.password).catch(() => {});
      this.log('  ✓ Confirm Password = "••••"');
    }

    // Email
    await fill(['input[placeholder*="email" i]', 'input[type="email"]', 'input[name*="email" i]'], cfg.email, 'Email');

    // Challenge Question
    await fill(
      ['input[placeholder*="challenge question" i]', 'input[placeholder*="question" i]', 'input[name*="question" i]'],
      cfg.challengeQuestion, 'Challenge Question'
    );

    // Challenge Answer
    await fill(
      ['input[placeholder*="challenge answer" i]', 'input[placeholder*="answer" i]', 'input[name*="answer" i]'],
      cfg.challengeAnswer, 'Challenge Answer'
    );

    // Agreement checkbox — "I agree to the End User License Agreement...".
    // Clicking it opens the EULA popup which must be scrolled + accepted.
    const agree = tab.locator('input[type="checkbox"]').first();
    if (await agree.isVisible().catch(() => false)) {
      const checked = await agree.isChecked().catch(() => false);
      if (!checked) { await agree.click({ force: true }).catch(() => {}); }
      this.log('  ✓ Agreement checkbox clicked');
    }
    await tab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});

    // EULA & Privacy Policy popup: click "Scroll Down to Accept" (the down
    // chevron) repeatedly until the "Accept" button becomes ENABLED, then click
    // Accept.
    await this.acceptEulaPopup(tab);

    // Click "Create My Account". If "account/tenant name already exists", bump
    // the Account Name +1 and resubmit (retry up to 4 times).
    let currentAccount = cfg.accountName;
    for (let attempt = 0; attempt < 4; attempt++) {
      const createBtn = tab.locator(
        'button.tp-btn:has-text("Create My Account"), button:has-text("Create My Account"), ' +
        'button:has-text("Create Account")'
      ).first();
      let clicked = false;
      const start = Date.now();
      while (Date.now() - start < 20000) {
        const visible = await createBtn.isVisible().catch(() => false);
        const enabled = visible ? await createBtn.isEnabled().catch(() => false) : false;
        if (visible && enabled) {
          await createBtn.scrollIntoViewIfNeeded().catch(() => {});
          await createBtn.click({ force: true }).catch(() => {});
          clicked = true;
          await tab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
          break;
        }
        await tab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
      }
      if (!clicked) { this.log('  ⚠ Create My Account button not ready'); return false; }

      // Check for a duplicate account-name error on the registration tab.
      const dup = await tab.evaluate(() => {
        const b = document.body.innerText.toLowerCase();
        return /already exist|already taken|already in use|name exists|must be unique|is taken/.test(b);
      }).catch(() => false);

      if (!dup) {
        await tab.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
        this.log('  ✓ Clicked Create My Account — tenant submitted');
        return true;
      }

      // Duplicate → bump Account Name +1 and refill it.
      currentAccount = this.incrementName(currentAccount);
      this.log(`  ⚠ Account name exists — retrying as "${currentAccount}"`);
      const acctInput = tab.locator('input[placeholder*="account name" i], input[name*="account" i]').first();
      if (await acctInput.isVisible().catch(() => false)) {
        await acctInput.click({ force: true }).catch(() => {});
        await acctInput.fill('').catch(() => {});
        await acctInput.pressSequentially(currentAccount, { delay: 25 }).catch(async () => { await acctInput.fill(currentAccount).catch(() => {}); });
      }
      await tab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    }
    this.log('  ⚠ Tenant could not be created after duplicate retries');
    return false;
  }

  /**
   * Handle the EULA & Privacy Policy popup: click the "Scroll Down to Accept"
   * chevron until the "Accept" button is enabled, then click Accept.
   */
  protected async acceptEulaPopup(tab: Page): Promise<void> {
    // Wait for the popup to appear.
    const popupPresent = await tab.evaluate(() =>
      /end user license agreement|eula|privacy policy/i.test(document.body.innerText)
      && !!Array.from(document.querySelectorAll('button')).find(b => /accept|scroll down to accept/i.test(b.textContent || ''))
    ).catch(() => false);
    if (!popupPresent) { this.log('  (no EULA popup appeared)'); return; }
    this.log('  EULA popup — scrolling to accept');

    // The "Accept" text button is DISABLED until the EULA is scrolled to the
    // bottom. The scroll control is the DOWN-CHEVRON icon button (svg path
    // "M16.59 8.59 ..."). We also scroll the dialog content directly.
    const acceptBtn = tab.locator('button:has-text("Accept")').first();

    const start = Date.now();
    while (Date.now() - start < 60000) {
      // Accept enabled? click it and finish.
      const accVisible = await acceptBtn.isVisible().catch(() => false);
      const accEnabled = accVisible ? await acceptBtn.isEnabled().catch(() => false) : false;
      if (accVisible && accEnabled) {
        await acceptBtn.scrollIntoViewIfNeeded().catch(() => {});
        await acceptBtn.click({ force: true }).catch(() => {});
        await tab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
        this.log('  ✓ Clicked Accept (EULA)');
        return;
      }

      // Scroll the EULA: (a) click the down-chevron icon button, AND (b) scroll
      // the dialog content to the bottom — whichever works enables Accept.
      const chevronClicked = await tab.evaluate(() => {
        // Find the chevron IconButton by its svg path (down arrow).
        const btns = Array.from(document.querySelectorAll('button')) as HTMLButtonElement[];
        const chevron = btns.find(b => {
          const p = b.querySelector('svg path');
          const d = p?.getAttribute('d') || '';
          return d.includes('16.59 8.59') || d.includes('M16.59 8.59');
        });
        if (chevron && !chevron.disabled) { chevron.click(); return true; }
        return false;
      }).catch(() => false);

      // Scroll the dialog's scrollable content to the bottom as well.
      await tab.evaluate(() => {
        const dlg = document.querySelector('[role="dialog"], .MuiDialog-root, .MuiPaper-root') as HTMLElement | null;
        if (!dlg) return;
        // Scroll every scrollable descendant to bottom.
        const all = [dlg, ...Array.from(dlg.querySelectorAll('*'))] as HTMLElement[];
        for (const el of all) {
          if (el.scrollHeight > el.clientHeight + 10) el.scrollTop = el.scrollHeight;
        }
      }).catch(() => {});

      if (!chevronClicked) {
        // Also try wheel-scrolling over the dialog center.
        const box = await tab.locator('[role="dialog"], .MuiDialog-root, .MuiPaper-root').first().boundingBox().catch(() => null);
        if (box) {
          await tab.mouse.move(box.x + box.width / 2, box.y + box.height / 2).catch(() => {});
          await tab.mouse.wheel(0, 800).catch(() => {});
        }
      }
      await tab.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    }
    this.log('  ⚠ EULA Accept did not become enabled');
  }
}
