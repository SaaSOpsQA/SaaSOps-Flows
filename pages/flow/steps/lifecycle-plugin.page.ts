import { Page, Locator, Frame } from '@playwright/test';
import * as path from 'path';
import { FlowPage } from '../flow.page';
import { FlowStepDef } from '../flow.types';

/**
 * LifecyclePluginPage — Tenant Lifecycle Plugin step.
 */
export class LifecyclePluginPage extends FlowPage {
  // ─── Step 11: Tenant Lifecycle Plugin ────────────────────────────────────────

  /** Returns true if the Tenant Lifecycle Plugin page is currently displayed. */
  async isOnLifecyclePluginPage(): Promise<boolean> {
    await this.waitDomSettled(200, 500);
    // Check ALL frames (the plugin panel may render inside an iframe, so the
    // top document only sees some text). Aggregate markers across frames.
    let hasUploadPlugin = false, hasMgmt = false, hasTabs = false, hasHeading = false, hasDownload = false;
    for (const f of this.page.frames()) {
      const info = await f.evaluate(() => {
        const body = document.body.innerText || '';
        return {
          up: /upload plugin/i.test(body),
          mgmt: /lifecycle plugin management/i.test(body),
          // The plugin tab strip: at least two lifecycle tab labels present.
          tabs: /tenant create/i.test(body) &&
            (/tenant activate/i.test(body) || /tenant delete/i.test(body) || /subscription upgrade/i.test(body)),
          // The PANEL HEADING + SUBTITLE (shown even before tabs render).
          heading: /tenant lifecycle plugin/i.test(body)
            && /set up and manage/i.test(body),
          // "Download Template" button is unique to the plugin page.
          download: /download template/i.test(body),
        };
      }).catch(() => ({ up: false, mgmt: false, tabs: false, heading: false, download: false }));
      hasUploadPlugin = hasUploadPlugin || info.up;
      hasMgmt = hasMgmt || info.mgmt;
      hasTabs = hasTabs || info.tabs;
      hasHeading = hasHeading || info.heading;
      hasDownload = hasDownload || info.download;
    }
    // The plugin page is READY only when INTERACTIVE content is present: the
    // tab strip (Tenant Create + another tab), the "Upload Plugin" button, the
    // "Download Template" button, or the Management heading. The panel
    // HEADING+subtitle alone is NOT enough — on a fresh profile the header
    // renders well before the tabs, and acting then finds no tabs. We require
    // real content, keeping the heading only as a weak "loading" hint.
    const ready = hasMgmt || hasUploadPlugin || hasTabs || hasDownload;

    this.log(`On Lifecycle Plugin page: ${ready} | uploadPlugin:${hasUploadPlugin} mgmt:${hasMgmt} tabs:${hasTabs} heading:${hasHeading} download:${hasDownload}`);
    return ready;
  }

  /**
   * Open the Tenant Lifecycle Plugin section (node-6) and verify the page
   * loaded. If it doesn't open, close and reopen the section (NOT a browser
   * reload) up to `maxReopens` times. Returns true when the page is confirmed.
   */
  async openLifecyclePluginSection(maxReopens: number = 3): Promise<boolean> {
    for (let attempt = 0; attempt <= maxReopens; attempt++) {
      // If already on the plugin page, done.
      if (await this.isOnLifecyclePluginPage()) {
        if (attempt > 0) this.log('✓ Lifecycle Plugin page opened after retry');
        return true;
      }

      // Only go back to the diagram if we are actually on it (don't close a
      // just-opened panel). If not on the diagram and not on the plugin page,
      // return to the diagram to re-click.
      const onDiagram = await this.page.locator('[data-id^="node-"]').first().isVisible().catch(() => false);
      if (onDiagram) {
        await this.clickFlowNodeSetup('node-6', 'Tenant Lifecycle Plugin');
      } else {
        await this.returnToFlowDiagram(20000);
        await this.clickFlowNodeSetup('node-6', 'Tenant Lifecycle Plugin');
      }

      // Wait (poll) up to ~20s for the plugin page to appear after the click.
      for (let i = 0; i < 20; i++) {
        if (await this.isOnLifecyclePluginPage()) {
          this.log('✓ Lifecycle Plugin page opened');
          return true;
        }
        await this.waitDomSettled(200, 600);
      }
      this.log(`Lifecycle Plugin page not open (attempt ${attempt + 1}/${maxReopens + 1})`);
    }

    // DIAGNOSTIC: capture what the plugin panel actually shows when tabs never
    // appear (fresh-profile state) so we can target the right initial action.
    await this.page.screenshot({ path: 'reports/screenshots/lifecycle-plugin-panel.png', fullPage: true }).catch(() => {});
    const panelDump = await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
      // Grab the right-side panel text + its buttons.
      const btns = Array.from(document.querySelectorAll('button'))
        .filter(b => (b as HTMLElement).offsetWidth > 0)
        .map(b => n(b.textContent || '').slice(0, 30))
        .filter(Boolean);
      const bodyTail = n(document.body.innerText).slice(-600);
      return { btns, bodyTail };
    }).catch(() => ({ btns: [], bodyTail: '' }));
    this.log('  ── LIFECYCLE PANEL DUMP ──');
    this.log(`     buttons: [${panelDump.btns.join(' | ')}]`);
    this.log(`     body tail: "${panelDump.bodyTail}"`);
    this.log('  ── END PANEL DUMP ──');
    return false;
  }

  /**
   * Upload a lifecycle plugin for EACH plugin type. We do NOT click the tabs.
   * Instead, for each type we:
   *   1. Click "Upload Plugin"  (//button[text()='Upload Plugin'])
   *   2. In the dialog, choose the plugin type from the "Tenant Lifecycle Type"
   *      dropdown (Tenant Create, Tenant Delete / Unsubscribe, Tenant Activate,
   *      Tenant Deactivate, Subscription Upgrade, Subscription Update)
   *   3. Browse and upload the script zip
   *   4. Click "Add"
   *
   * @param pluginFiles - map of plugin type → script file name (from the sheet)
   */
  async uploadLifecyclePlugins(pluginFiles: Record<string, string>): Promise<void> {
    this.log('Uploading lifecycle plugins via Upload Plugin dialog (type dropdown)');
    await this.waitDomSettled(200, 500);

    // The 6 plugin types, in order, as shown in the type dropdown.
    const types = [
      'Tenant Create',
      'Tenant Delete / Unsubscribe',
      'Tenant Activate',
      'Tenant Deactivate',
      'Subscription Upgrade',
      'Subscription Update',
    ];

    for (const type of types) {
      // ── STEP A: navigate to this plugin type's TAB first ──────────────────
      this.log(`── Opening tab "${type}"`);
      await this.clickLifecycleTab(type);
      await this.waitDomSettled(200, 500);

      const fileName = this.matchPluginFile(type, pluginFiles);
      const resolved = this.resolveScriptFilePath(fileName);

      // ── STEP B: validate whether a script already exists for this tab ─────
      //   Fast path: the tab's count badge (e.g. "Tenant Create 11").
      //   Robust path: a file row / "FILE NAME" card is shown in the open panel.
      const alreadyUploaded =
        (await this.isPluginTypeUploaded(type)) || (await this.tabHasUploadedScript());

      if (alreadyUploaded) {
        this.log(`── Tab "${type}" already has a script — skipping to next tab`);
        continue;
      }

      if (!resolved) {
        this.log(`⚠ No plugin file for type "${type}" (wanted "${fileName}") — skipping`);
        continue;
      }

      this.log(`── Tab "${type}" has NO script → uploading "${path.basename(resolved)}"`);

      // 1. Open the Upload Plugin dialog ONLY if it isn't already open. After
      //    an Add, the dialog may close — reopen it; if it stayed open, reuse it.
      //    Use an INSTANT (no-settle) check so we click Upload Plugin right away.
      if (!(await this.isUploadPluginDialogOpen())) {
        await this.clickUploadPlugin();
        const opened = await this.waitForUploadPluginDialog();
        if (!opened) {
          this.log(`  ⚠ Upload Plugin dialog did not open for "${type}" — retrying once`);
          await this.clickUploadPlugin();
          if (!(await this.waitForUploadPluginDialog())) {
            this.log(`  ⚠ Dialog still not open — skipping "${type}"`);
            continue;
          }
        }
      }

      // 2. The LIFECYCLE PLUGIN TYPE is ALREADY pre-set to the tab we clicked
      //    (clicking the "Tenant Activate" tab opens the dialog with LIFECYCLE
      //    PLUGIN TYPE = "Tenant Activate"). DO NOT open or change any dropdown
      //    — the type is correct by default for each tab. Just log the current
      //    type value (read-only) for traceability.
      const curType = await this.readPluginTypeValue();
      this.log(`  LIFECYCLE PLUGIN TYPE (pre-set by tab) = "${curType}"`);

      // 3. Upload the script zip (hidden file input — no OS dialog).
      await this.uploadScriptFile(resolved);

      // 4. Click ADD, then wait for the dialog to close/reset before next type.
      await this.clickPluginAddButton();
      await this.waitForUploadPluginDialogClosed();
      await this.waitDomSettled(150, 400);
    }

    this.log('✓ Lifecycle plugins processed for all types');
  }

  /**
   * Strictly verify the LIFECYCLE PLUGIN TYPE dropdown currently shows the
   * wanted type. Uses a tolerant-but-specific match: the dropdown's displayed
   * text must EQUAL the wanted type (ignoring case/spaces/slashes), OR the
   * wanted type's first two significant words must match — NOT a loose
   * substring (which wrongly passed "Tenant Create" for other types).
   */
  /**
   * Read (WITHOUT clicking) the current value of the LIFECYCLE PLUGIN TYPE
   * field in the Upload dialog. Identifies the field by its label so it never
   * reads the PLATFORM / SELECT NODE / FREQUENCY dropdowns.
   */
  protected async readPluginTypeValue(): Promise<string> {
    return await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
      const labelOf = (el: HTMLElement): string => {
        const ref = el.getAttribute('aria-labelledby');
        if (ref) {
          const txt = ref.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ');
          if (txt.trim()) return n(txt).toLowerCase();
        }
        let w: HTMLElement | null = el;
        for (let i = 0; i < 5 && w; i++) {
          const lbl = w.querySelector('label, .MuiFormLabel-root, .MuiInputLabel-root');
          if (lbl && (lbl.textContent || '').trim()) return n(lbl.textContent || '').toLowerCase();
          w = w.parentElement;
        }
        return '';
      };
      const combos = Array.from(document.querySelectorAll('div.MuiSelect-select[role="combobox"], [role="combobox"], select'))
        .filter(c => (c as HTMLElement).offsetWidth > 0) as HTMLElement[];
      const typeCombo = combos.find(c => /lifecycle plugin type|plugin type|^type$/.test(labelOf(c)));
      return typeCombo ? n(typeCombo.textContent || '') : '(not found)';
    }).catch(() => '(error)');
  }

  protected async verifyPluginTypeSelected(type: string): Promise<boolean> {
    return await this.page.evaluate((t) => {
      const norm = (s: string) => (s || '').replace(/[\s/]+/g, ' ').trim().toLowerCase();
      const want = norm(t);

      const typeNames = ['tenant create', 'tenant delete unsubscribe', 'tenant delete',
        'tenant activate', 'tenant deactivate', 'subscription upgrade', 'subscription update'];
      // Count how many DISTINCT type names an element's text contains. The TAB
      // STRIP contains ALL of them concatenated ("tenant createtenant delete…")
      // — it must be EXCLUDED. The real dropdown shows exactly ONE type name.
      const distinctTypeCount = (txt: string) => {
        const n = norm(txt);
        let c = 0;
        if (/tenant create/.test(n)) c++;
        if (/tenant delete/.test(n)) c++;
        if (/tenant activate/.test(n)) c++;
        if (/tenant deactivate/.test(n)) c++;
        if (/subscription upgrade/.test(n)) c++;
        if (/subscription update/.test(n)) c++;
        return c;
      };

      const combos = Array.from(document.querySelectorAll('div.MuiSelect-select[role="combobox"], [role="combobox"], select'))
        .filter(c => (c as HTMLElement).offsetWidth > 0) as HTMLElement[];

      // Prefer the combo whose FIELD LABEL is the plugin-type label.
      const labelOf = (el: HTMLElement): string => {
        const ref = el.getAttribute('aria-labelledby');
        if (ref) {
          const txt = ref.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ');
          if (txt.trim()) return norm(txt);
        }
        let w: HTMLElement | null = el;
        for (let i = 0; i < 5 && w; i++) {
          const lbl = w.querySelector('label, .MuiFormLabel-root, .MuiInputLabel-root');
          if (lbl && (lbl.textContent || '').trim()) return norm(lbl.textContent || '');
          w = w.parentElement;
        }
        return '';
      };
      let typeCombo = combos.find(c => /plugin type|lifecycle plugin type|^type$/.test(labelOf(c)));
      // Fallback: the combo showing EXACTLY ONE plugin-type name (not tab strip).
      if (!typeCombo) {
        typeCombo = combos.find(c => {
          const n = norm(c.textContent || '');
          return distinctTypeCount(n) === 1 && typeNames.some(tn => n.includes(tn));
        });
      }
      if (!typeCombo) return false;

      const cur = norm(typeCombo.textContent || '');
      // Exact match (normalized).
      if (cur === want) return true;
      // "tenant delete unsubscribe" vs "tenant delete" — accept if both share
      // the same leading two words.
      const curWords = cur.split(' ').slice(0, 2).join(' ');
      const wantWords = want.split(' ').slice(0, 2).join(' ');
      return curWords === wantWords;
    }, type).catch(() => false);
  }

  /**
   * Returns true if a plugin type's TAB shows an uploaded count badge (e.g.
   * "Tenant Create 1"). Handles the count being combined in the tab text OR in
   * a separate badge element inside/next to the tab.
   */
  protected async isPluginTypeUploaded(type: string): Promise<boolean> {
    const frame = await this.getLifecycleFrame();
    return await frame.evaluate((t) => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const want = norm(t);

      // The plugin-type selector is now a row of TAB BUTTONS. Each tab is a
      // <button> whose FIRST <span> holds the type label, and an OPTIONAL second
      // <span> holds a numeric count badge (e.g. "11") meaning scripts already
      // uploaded for that type. No badge ⇒ nothing uploaded for that type.
      //   <button><span>Tenant Create</span><span>11</span></button>   ← uploaded
      //   <button><span>Tenant Activate</span></button>                 ← empty
      const buttons = Array.from(document.querySelectorAll('button'))
        .filter(b => (b as HTMLElement).offsetWidth > 0) as HTMLElement[];

      for (const btn of buttons) {
        const spans = Array.from(btn.querySelectorAll(':scope > span'));
        if (spans.length === 0) continue;
        const label = norm(spans[0].textContent || '');
        // Match this tab to the wanted type (normalized label equality).
        if (label !== want) continue;

        // Found the tab for this type. Look for a numeric count badge in any
        // following span (or trailing digits in the button's combined text).
        for (let i = 1; i < spans.length; i++) {
          const badge = (spans[i].textContent || '').trim();
          if (/^\d+$/.test(badge) && parseInt(badge) > 0) return true;
        }
        const tail = norm(btn.textContent || '').replace(label, '').trim();
        if (/^\d+$/.test(tail) && parseInt(tail) > 0) return true;
        // Tab exists but has no count badge ⇒ not uploaded.
        return false;
      }
      return false;
    }, type).catch(() => false);
  }

  /**
   * After clicking a lifecycle tab, check the open panel for an existing script.
   * A script is present when the panel shows one or more plugin cards — each
   * card renders a "FILE NAME" label with a .zip filename (see screenshot) and
   * edit/download/delete action icons. Returns true if at least one such card
   * is visible. Excludes the Upload Plugin dialog text so we only read the tab
   * panel content.
   */
  protected async tabHasUploadedScript(): Promise<boolean> {
    const frame = await this.getLifecycleFrame();
    return await frame.evaluate(() => {
      const body = document.body.innerText || '';
      // If the Upload dialog is open, don't treat its text as a tab result.
      const dialogOpen = /upload lifecycle plugin|lifecycle plugin type|executional frequency/i.test(body);

      // A plugin card shows a "FILE NAME" label followed by a *.zip value.
      const hasFileNameLabel = /file\s*name/i.test(body);
      const hasZip = /\.zip\b/i.test(body);

      // Count file-name cards more precisely: elements whose text is "FILE NAME".
      const fileCards = Array.from(document.querySelectorAll('div, span, p, label, td'))
        .filter(el => /^file\s*name$/i.test((el.textContent || '').trim()));

      if (dialogOpen) {
        // Only trust concrete file cards when a dialog is open.
        return fileCards.length > 0;
      }
      return (hasFileNameLabel && hasZip) || fileCards.length > 0;
    }).catch(() => false);
  }

  /** INSTANT check (no wait) whether the Upload Plugin dialog is already open. */
  protected async isUploadPluginDialogOpen(): Promise<boolean> {
    return await this.page.evaluate(() => {
      const body = document.body.innerText.toLowerCase();
      return body.includes('upload lifecycle plugin')
        || body.includes('lifecycle plugin type')
        || body.includes('executional frequency')
        || (body.includes('browse') && body.includes('platform'));
    }).catch(() => false);
  }

  /** Wait for the Upload Plugin dialog/drawer to be open (type field / browse). */
  protected async waitForUploadPluginDialog(maxTries: number = 8): Promise<boolean> {
    for (let i = 0; i < maxTries; i++) {
      const open = await this.page.evaluate(() => {
        const body = document.body.innerText.toLowerCase();
        // The drawer heading is "Upload Lifecycle Plugin" with LIFECYCLE PLUGIN
        // TYPE, PLATFORM, BROWSE, EXECUTIONAL FREQUENCY, ADD/CANCEL.
        return body.includes('upload lifecycle plugin')
          || body.includes('lifecycle plugin type')
          || body.includes('executional frequency')
          || (body.includes('browse') && body.includes('platform'));
      }).catch(() => false);
      if (open) return true;
      await this.waitDomSettled(150, 400);
    }
    return false;
  }

  /** Wait for the Upload Plugin dialog to close after Add. */
  protected async waitForUploadPluginDialogClosed(): Promise<void> {
    for (let i = 0; i < 12; i++) {
      const stillOpen = await this.page.evaluate(() =>
        /upload lifecycle plugin|lifecycle plugin type|executional frequency/i.test(document.body.innerText)
      ).catch(() => false);
      if (!stillOpen) return;
      await this.waitDomSettled(150, 400);
    }
  }

  /**
   * Select a plugin type in the Upload Plugin dialog's "Tenant Lifecycle Type"
   * dropdown. Handles MUI select and native select; matches the option text.
   */
  protected async selectLifecyclePluginType(type: string): Promise<boolean> {
    this.log(`  Selecting plugin type "${type}"`);
    await this.waitDomSettled(200, 500);
    const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
    const wanted = norm(type);

    // The LIFECYCLE PLUGIN TYPE dropdown is the FIRST combobox under the drawer
    // heading. Mark it specifically (its current text is a plugin-type name).
    const marked = await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const typeNames = ['tenant create', 'tenant delete', 'tenant activate', 'tenant deactivate',
        'subscription upgrade', 'subscription update'];
      const distinctTypeCount = (txt: string) => {
        const t = n(txt);
        let c = 0;
        if (/tenant create/.test(t)) c++;
        if (/tenant delete/.test(t)) c++;
        if (/tenant activate/.test(t)) c++;
        if (/tenant deactivate/.test(t)) c++;
        if (/subscription upgrade/.test(t)) c++;
        if (/subscription update/.test(t)) c++;
        return c;
      };

      const combos = Array.from(document.querySelectorAll('div.MuiSelect-select[role="combobox"], [role="combobox"], select'))
        .filter(c => (c as HTMLElement).offsetWidth > 0) as HTMLElement[];

      // STRATEGY 1 (most reliable): find the combo whose FIELD LABEL is
      //   "LIFECYCLE PLUGIN TYPE" / "PLUGIN TYPE". The dialog has several
      //   dropdowns (Type, Platform/VM, Frequency); only this one is the type.
      const labelOf = (el: HTMLElement): string => {
        // aria-labelledby → resolve referenced label text.
        const ref = el.getAttribute('aria-labelledby');
        if (ref) {
          const txt = ref.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ');
          if (txt.trim()) return n(txt);
        }
        // Walk up to the MUI form-control wrapper and read its InputLabel.
        let w: HTMLElement | null = el;
        for (let i = 0; i < 5 && w; i++) {
          const lbl = w.querySelector('label, .MuiFormLabel-root, .MuiInputLabel-root');
          if (lbl && (lbl.textContent || '').trim()) return n(lbl.textContent || '');
          w = w.parentElement;
        }
        return '';
      };
      let typeCombo = combos.find(c => /plugin type|lifecycle plugin type|plugin\s*type|^type$/.test(labelOf(c)));

      // STRATEGY 2: a combo currently displaying exactly ONE plugin-type name.
      if (!typeCombo) {
        typeCombo = combos.find(c => {
          const txt = n(c.textContent || '');
          return distinctTypeCount(txt) === 1 && typeNames.some(tn => txt.includes(tn));
        });
      }
      if (!typeCombo) return false;

      document.querySelectorAll('[data-xmt-plugintype]').forEach(e => e.removeAttribute('data-xmt-plugintype'));
      typeCombo.setAttribute('data-xmt-plugintype', 'true');
      return true;
    }).catch(() => false);

    if (!marked) { this.log('  ⚠ Plugin type dropdown not found'); return false; }

    const dropdown = this.page.locator('[data-xmt-plugintype="true"]').first();

    // Already showing the wanted type? Only skip if it EXACTLY matches (strict)
    // — a loose contains wrongly kept "Tenant Create" for other types, causing
    // repeated Create uploads. Use normalized exact / same-two-words match.
    const cur = norm(((await dropdown.textContent().catch(() => '')) ?? '')).replace(/\//g, ' ').replace(/\s+/g, ' ');
    const wantedCmp = wanted.replace(/\//g, ' ').replace(/\s+/g, ' ');
    const sameTwoWords = cur.split(' ').slice(0, 2).join(' ') === wantedCmp.split(' ').slice(0, 2).join(' ');
    if (cur === wantedCmp || sameTwoWords) {
      this.log(`  Plugin type already "${cur}"`);
      await dropdown.evaluate(el => el.removeAttribute('data-xmt-plugintype')).catch(() => {});
      return true;
    }
    this.log(`  Changing plugin type from "${cur}" to "${wanted}"`);

    await dropdown.scrollIntoViewIfNeeded().catch(() => {});
    await dropdown.click({ force: true }).catch(() => {});
    await this.waitDomSettled(200, 500);

    const picked = await this.page.evaluate((want) => {
      const n = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
      const opts = Array.from(document.querySelectorAll('li[role="option"], [role="option"], .MuiMenu-list li, option'));
      let el = opts.find(o => n(o.textContent || '') === want) as HTMLElement | undefined;
      if (!el) el = opts.find(o => n(o.textContent || '').includes(want)) as HTMLElement | undefined;
      if (!el) el = opts.find(o => want.includes(n(o.textContent || '')) && n(o.textContent || '').length > 5) as HTMLElement | undefined;
      if (el) { el.click(); return el.textContent?.trim() || ''; }
      return '';
    }, wanted).catch(() => '');

    await this.page.locator('[data-xmt-plugintype="true"]').first()
      .evaluate(el => el.removeAttribute('data-xmt-plugintype')).catch(() => {});

    if (picked) {
      this.log(`  ✓ Plugin type selected: "${picked}"`);
      await this.waitDomSettled(200, 600);
      return true;
    }
    this.log(`  ⚠ Plugin type "${type}" option not found — closing dropdown`);
    await this.page.keyboard.press('Escape').catch(() => {});
    return false;
  }

  /**
   * Read the lifecycle tab labels (excluding "All"), in order. Scrolls the tab
   * strip to reveal tabs hidden behind the ">" arrow, then collects the actual
   * tab button texts from the DOM (not a hardcoded list).
   */
  protected async getLifecycleTabLabels(): Promise<string[]> {
    // Reveal all tabs by clicking the ">" / next scroll arrow a few times.
    for (let i = 0; i < 6; i++) {
      const nextArrow = this.page.locator(
        'button[aria-label*="next"], button[aria-label*="Next"], button[aria-label*="scroll"], .MuiTabs-scrollButtons'
      ).last();
      if (await nextArrow.isVisible().catch(() => false) && await nextArrow.isEnabled().catch(() => false)) {
        await nextArrow.click({ force: true }).catch(() => {});
        await this.waitDomSettled(200, 500);
      } else {
        break;
      }
    }

    const labels = await this.page.evaluate(() => {
      // The exact UI tab labels (divs). Order matters.
      const KNOWN = [
        'Tenant Create',
        'Tenant Delete / Unsubscribe',
        'Tenant Activate',
        'Tenant Deactivate',
        'Subscription Upgrade',
        'Subscription Update',
      ];
      // A tab exists if an element (the tab button's <span>, or a div) with
      // that EXACT text is present.
      const els = Array.from(document.querySelectorAll('button > span, div, span'));
      const present = (text: string) => els.some(d =>
        (d.textContent || '').trim() === text
      );
      return KNOWN.filter(k => present(k));
    }).catch(() => [] as string[]);

    // Fallback to the canonical 6 if DOM discovery found nothing (we'll click by
    // xpath per label and skip the ones that aren't visible).
    if (labels.length === 0) {
      return [
        'Tenant Create',
        'Tenant Delete / Unsubscribe',
        'Tenant Activate',
        'Tenant Deactivate',
        'Subscription Upgrade',
        'Subscription Update',
      ];
    }
    return labels;
  }

  /** Pick the plugin file from the map that best matches a tab label. */
  protected matchPluginFile(label: string, pluginFiles: Record<string, string>): string {
    const norm = (s: string) => s.replace(/[^a-z]/gi, '').toLowerCase();
    const target = norm(label);
    // Exact normalized match first
    for (const [k, v] of Object.entries(pluginFiles)) {
      if (norm(k) === target && v) return v;
    }
    // Contains match
    for (const [k, v] of Object.entries(pluginFiles)) {
      if ((norm(k).includes(target) || target.includes(norm(k))) && v) return v;
    }
    // Fallback: any provided file (they're typically all the same zip)
    const first = Object.values(pluginFiles).find(v => v);
    return first ?? '';
  }

  /**
   * Click a lifecycle tab by its label. The tab is a div with exact text:
   *   //div[text()='Tenant Create']
   * Single click. Scrolls the ">" arrow to reveal off-screen tabs if needed.
   */
  /**
   * Return the Frame that actually contains the lifecycle tabs. The plugin
   * panel may render inside an iframe, in which case page.evaluate (top doc)
   * can't see the buttons. Falls back to the main frame.
   */
  protected async getLifecycleFrame(): Promise<Frame> {
    for (const f of this.page.frames()) {
      const has = await f.evaluate(() => {
        return Array.from(document.querySelectorAll('button')).some(b => {
          const s = b.querySelector(':scope > span');
          return s && /^(tenant create|tenant delete|tenant activate|tenant deactivate|subscription upgrade|subscription update)/i
            .test((s.textContent || '').trim());
        });
      }).catch(() => false);
      if (has) return f;
    }
    return this.page.mainFrame();
  }

  protected async clickLifecycleTab(label: string): Promise<void> {
    const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const want = norm(label);
    const frame = await this.getLifecycleFrame();

    // The tab is a <button> whose FIRST <span> text equals the label:
    //   <button><span>Tenant Create</span><span>11</span></button>
    // Use a Playwright locator (not DOM marking) so Playwright handles
    // visibility/scroll/actionability and gives a precise error if it fails.
    //
    // Strategy 1: a button that CONTAINS a span with the exact label text.
    //   button:has(span:text-is("Tenant Create"))
    // text-is matches the span exactly (the badge "11" is a SEPARATE span, so
    // the label span's text is just "Tenant Create").
    const esc = label.replace(/"/g, '\\"');
    const candidates: { name: string; loc: Locator }[] = [
      { name: 'button:has(span:text-is)', loc: frame.locator(`button:has(span:text-is("${esc}"))`) },
      { name: 'button:has-text', loc: frame.locator(`button:has-text("${esc}")`) },
      { name: 'getByRole button name', loc: frame.getByRole('button', { name: label }) },
      { name: 'span:text-is', loc: frame.locator(`span:text-is("${esc}")`) },
    ];

    let clicked = false;
    let usedStrategy = '';
    for (const c of candidates) {
      const count = await c.loc.count().catch(() => 0);
      this.log(`  [tab "${label}"] strategy ${c.name}: ${count} match(es)`);
      if (count === 0) continue;
      const target = c.loc.first();
      await target.scrollIntoViewIfNeeded().catch(() => {});
      try {
        await target.click({ timeout: 5000 });
        clicked = true; usedStrategy = c.name; break;
      } catch (e) {
        this.log(`    real click failed (${c.name}): ${String(e).slice(0, 80)}`);
      }
      try {
        await target.click({ force: true, timeout: 5000 });
        clicked = true; usedStrategy = c.name + ' (force)'; break;
      } catch (e) {
        this.log(`    force click failed (${c.name}): ${String(e).slice(0, 80)}`);
      }
      // DOM click as last resort for this candidate.
      const domOk = await target.evaluate((el) => {
        // Click the button ancestor if we matched a span.
        const btn = (el.tagName.toLowerCase() === 'button' ? el : el.closest('button')) as HTMLElement | null;
        (btn || (el as HTMLElement)).click();
        return true;
      }).catch(() => false);
      if (domOk) { clicked = true; usedStrategy = c.name + ' (dom)'; break; }
    }

    if (!clicked) {
      this.log(`⚠ Tab "${label}" could not be clicked by any strategy`);
      return;
    }

    // Tab selection is a client-side toggle — confirm the selected state via a
    // short condition poll instead of a fixed settle + 8s networkidle.
    const selected = await this.waitUntil(() => this.isLifecycleTabSelected(label), 3000, 150);
    this.log(selected
      ? `  ✓ Tab "${label}" selected (via ${usedStrategy})`
      : `  ⚠ Clicked "${label}" (via ${usedStrategy}) but selected-state not confirmed — continuing`);
  }

  /**
   * Check whether a lifecycle tab is currently selected. The selected pill is
   * highlighted (blue) — detect via aria-selected, a selected class, or the
   * blue background style on the tab's div/pill.
   */
  protected async isLifecycleTabSelected(label: string): Promise<boolean> {
    const frame = await this.getLifecycleFrame();
    return await frame.evaluate((lbl) => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const want = n(lbl);
      // Find the tab BUTTON whose first <span> text equals the label.
      const buttons = Array.from(document.querySelectorAll('button'));
      const tabBtn = buttons.find(b => {
        const span = b.querySelector(':scope > span');
        return span && n(span.textContent || '') === want;
      }) as HTMLElement | undefined;
      if (!tabBtn) return false;

      // Selected vs not-selected is decided ONLY by the button's own class:
      //   selected   → "bg-gradient-to-r from-[#0078d4] to-[#00a9e0] text-white shadow"
      //   unselected → "border border-slate-300 text-slate-600 ..."
      // Check the button itself (NOT ancestors — ancestors can hold unrelated
      // gradients and cause false positives).
      const cls = (tabBtn.className || '').toString().toLowerCase();
      if (tabBtn.getAttribute('aria-selected') === 'true') return true;
      if (/bg-gradient|from-\[#|to-\[#/.test(cls)) return true;
      if (cls.includes('text-white') && !cls.includes('text-slate')) return true;

      // Style fallback: gradient background image or blue background.
      const bgImg = getComputedStyle(tabBtn).backgroundImage || '';
      if (/gradient/i.test(bgImg)) return true;
      const bg = getComputedStyle(tabBtn).backgroundColor || '';
      const m = bg.match(/rgba?\(([^)]+)\)/);
      if (m) {
        const [r, g, b] = m[1].split(',').map(s => parseInt(s.trim()));
        if (b > 150 && b > r + 30 && b > g + 20) return true; // blue dominant
      }
      return false;
    }, label).catch(() => false);
  }

  /**
   * Click the "Upload Plugin" button (top-right, has an icon + text, so match
   * by contains — NOT exact text()). Waits for it to be clickable.
   */
  protected async clickUploadPlugin(): Promise<void> {
    const btn = this.page.locator(
      'button:has-text("Upload Plugin"), xpath=//button[contains(normalize-space(.),"Upload Plugin")]'
    ).first();

    // One click attempt (real → force → DOM) that returns immediately.
    const clickOnce = async (): Promise<void> => {
      if (await btn.isVisible().catch(() => false)) {
        await btn.scrollIntoViewIfNeeded().catch(() => {});
        if (await btn.click({ timeout: 3000 }).then(() => true).catch(() => false)) return;
        if (await btn.click({ force: true, timeout: 3000 }).then(() => true).catch(() => false)) return;
      }
      await this.page.evaluate(() => {
        const b = Array.from(document.querySelectorAll('button'))
          .find(x => /upload plugin/i.test(x.textContent || '') && (x as HTMLElement).offsetWidth > 0);
        (b as HTMLButtonElement | undefined)?.click();
      }).catch(() => {});
    };

    // Wait (fast poll) for the button to be clickable, click the MOMENT it is,
    // then VERIFY the dialog opened — RETRY the click a few times if it didn't.
    // This removes the delay (acts immediately) and self-heals a missed click.
    for (let attempt = 1; attempt <= 4; attempt++) {
      // Wait up to 10s for the button to be visible+enabled (resolves instantly
      // once ready — no fixed delay).
      const ready = await this.waitUntil(async () =>
        (await btn.isVisible().catch(() => false)) && (await btn.isEnabled().catch(() => false)),
        10000, 100);
      if (!ready && attempt === 1) {
        // Button not found by locator — try DOM click straight away.
        this.log('  Upload Plugin button not clickable via locator — trying DOM click');
      }
      await clickOnce();

      // Did the Upload Plugin dialog open? (checks the form markers — fast)
      const opened = await this.waitUntil(async () => this.isUploadPluginDialogOpen(), 4000, 200);
      if (opened) {
        this.log(`  ✓ Clicked Upload Plugin (dialog opened, attempt ${attempt})`);
        return;
      }
      this.log(`  ⚠ Upload Plugin dialog did not open (attempt ${attempt}/4) — retrying`);
      await this.waitDomSettled(200, 600);
    }
    this.log('  ⚠ Upload Plugin dialog never opened after 4 attempts');
  }

  /** Click the "Add" button in the plugin upload dialog. */
  protected async clickPluginAddButton(): Promise<void> {
    // The drawer's "ADD" button — a contained primary button with exact text
    // "Add"/"ADD" (next to CANCEL). Match exact text to avoid other "Add"
    // buttons (like "Add New Cloud Account"). Wait for it to be enabled.
    const addBtn = this.page.locator(
      'button:text-is("ADD"), button:text-is("Add"), ' +
      'button.MuiButton-contained:has-text("Add")'
    ).first();
    const start = Date.now();
    while (Date.now() - start < 30000) {
      const visible = await addBtn.isVisible().catch(() => false);
      const enabled = visible ? await addBtn.isEnabled().catch(() => false) : false;
      if (visible && enabled) {
        await addBtn.scrollIntoViewIfNeeded().catch(() => {});
        await addBtn.click({ force: true });
        await this.waitDomSettled(300, 800);
        await this.page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
        this.log('  ✓ Clicked ADD — plugin added');
        return;
      }
      if (visible && !enabled) this.log('  ADD present but disabled — waiting (needs file upload)');
      await this.waitDomSettled(200, 600);
    }
    this.log('  ⚠ Plugin ADD button never became ready');
  }
}
