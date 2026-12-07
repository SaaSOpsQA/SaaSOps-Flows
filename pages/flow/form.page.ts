import { Page, Locator } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { BasePage } from '../base.page';

/**
 * FormPage — Generic form/field helpers (fill, React-safe input, dropdowns, radios, toasts). Reusable by every page.
 */
export class FormPage extends BasePage {
  /**
   * If the content area is empty/blank (e.g. "No VMs to display", no nodes,
   * no profile content), reload the page and wait for it to re-render.
   * Retries up to `maxReloads` times. Returns true if content appeared.
   */
  async reloadIfBlank(contentCheck: () => Promise<boolean>, maxReloads: number = 3): Promise<boolean> {
    for (let attempt = 0; attempt <= maxReloads; attempt++) {
      const hasContent = await contentCheck().catch(() => false);
      if (hasContent) return true;

      if (attempt < maxReloads) {
        this.log(`Page content blank — reloading (attempt ${attempt + 1}/${maxReloads})`);
        await this.page.reload({ waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
        // reload already awaited networkidle; brief settle for re-render.
        await this.waitDomSettled(300, 800);
      }
    }
    this.log('⚠ Page still blank after reloads');
    return false;
  }

  /**
   * A per-run unique RANDOM NUMBER suffix. Appended to names that must be
   * globally unique on the server (cloud account, stream, notification, metering)
   * so repeated runs don't collide with previously-created names. Re-generated
   * on demand when an "already exists" error occurs (see randomNumberSuffix).
   */
  protected runSuffix: string = this.randomNumberSuffix();

  /** Generate a fresh random NUMBER suffix (used for unique names + retries). */
  protected randomNumberSuffix(digits = 4): string {
    const min = Math.pow(10, digits - 1);
    const max = Math.pow(10, digits) - 1;
    return String(Math.floor(min + Math.random() * (max - min + 1)));
  }

  /**
   * Append a RANDOM-NUMBER suffix to a name, respecting an optional maxLen.
   * Pass `freshSuffix=true` to generate a NEW random number (used when the
   * previous name was rejected as "already exists").
   */
  protected uniqueName(base: string, maxLen = 30, freshSuffix = false): string {
    if (freshSuffix) this.runSuffix = this.randomNumberSuffix();
    const suffix = this.runSuffix;
    const b = (base || '').trim();
    const room = Math.max(1, maxLen - suffix.length - 1);
    return `${b.slice(0, room)} ${suffix}`.slice(0, maxLen).trim();
  }

  /**
   * Fill an input located by (partial) placeholder text.
   * Used for the Account Name field whose label carries a tooltip icon.
   */
  protected async fillFieldByPlaceholder(placeholderPart: string, value: string): Promise<void> {
    if (!value) {
      this.log(`Skipping placeholder "${placeholderPart}" — no value`);
      return;
    }
    this.log(`Filling field with placeholder containing "${placeholderPart}" = "${value}"`);

    const input = this.page.locator(`input[placeholder*="${placeholderPart}"]`).first();
    const visible = await input.isVisible().catch(() => false);

    if (visible) {
      await input.scrollIntoViewIfNeeded().catch(() => {});
      await input.fill('').catch(() => {});
      await input.fill(value).catch(async () => {
        await input.pressSequentially(value, { delay: 30 });
      });
      await this.waitDomSettled(150, 400);
    } else {
      this.log(`⚠ No input found with placeholder containing "${placeholderPart}"`);
    }
  }

  /**
   * Fill an input located by its EXACT label text (case-insensitive).
   *
   * The Azure form structure is: a label element (e.g. "CLIENT ID") sits directly
   * above/beside its input inside the SAME form-group container. To avoid matching
   * the wrong field, we:
   *  1. Find the label element whose trimmed text EXACTLY equals the label
   *     (ignoring the required-asterisk and surrounding whitespace).
   *  2. Take the CLOSEST input within that label's immediate container only.
   */
  protected async fillFieldByLabel(labelText: string, value: string): Promise<void> {
    if (!value) {
      this.log(`Skipping "${labelText}" — no value`);
      return;
    }
    this.log(`Filling "${labelText}"`);

    const found = await this.page.evaluate(({ label }) => {
      const wanted = label.trim().toLowerCase();

      // Find label elements whose text EXACTLY matches (strip trailing * and whitespace)
      const candidates = Array.from(document.querySelectorAll('label, p, span, div'));
      const labelEl = candidates.find(el => {
        // only consider elements with few children (leaf-ish label nodes)
        if (el.children.length > 2) return false;
        const raw = (el.textContent || '').replace(/\*/g, '').trim().toLowerCase();
        return raw === wanted;
      }) as HTMLElement | undefined;

      if (!labelEl) return { ok: false, reason: 'label-not-found' };

      // Look for the input in the label's immediate form-group container.
      // Go up at most 2 levels and take the FIRST text/password input.
      let container: HTMLElement | null = labelEl.parentElement;
      for (let i = 0; i < 3 && container; i++) {
        const inp = container.querySelector(
          'input[type="text"], input[type="password"], input:not([type]), textarea'
        ) as HTMLInputElement | null;
        if (inp && inp.offsetWidth > 0 && !inp.disabled) {
          // Clear existing marker on any element first
          document.querySelectorAll('[data-fill-target]').forEach(e => e.removeAttribute('data-fill-target'));
          inp.setAttribute('data-fill-target', 'true');
          return { ok: true };
        }
        container = container.parentElement;
      }
      return { ok: false, reason: 'input-not-found-or-disabled' };
    }, { label: labelText });

    if (found.ok) {
      const target = this.page.locator('[data-fill-target="true"]').first();
      await target.scrollIntoViewIfNeeded().catch(() => {});
      await target.fill('').catch(() => {});
      await target.fill(value).catch(async () => {
        await target.pressSequentially(value, { delay: 30 });
      });
      await target.evaluate((el) => el.removeAttribute('data-fill-target')).catch(() => {});
      await this.waitDomSettled(150, 400);
    } else {
      this.log(`⚠ Could not fill "${labelText}" (${found.reason})`);
    }
  }

  // ─── Helpers ────────────────────────────────────────────────────────────────
  protected async selectAutocompleteOption(text: string): Promise<void> {
    const option = this.page.locator(`.ui-autocomplete-panel li:has-text("${text}")`).first();
    if (await option.isVisible().catch(() => false)) {
      await option.click();
      await this.waitDomSettled(200, 500);
    }
  }

  /**
   * Clear an auto-filled input completely, then type the new value.
   * Uses .fill() which auto-scrolls and works even when the element sits in a
   * scrollable drawer. Then dispatches keyboard events to trigger the
   * PrimeFaces autocomplete (onkeyup handlers).
   */
  protected async clearAndFill(input: Locator, value: string): Promise<void> {
    // fill() clears + sets value and handles scrolling automatically
    await input.fill('', { timeout: 15000 }).catch(async () => {
      // Fallback: JS clear
      await input.evaluate((el) => { (el as HTMLInputElement).value = ''; });
    });
    await this.waitDomSettled(150, 300);

    // Type the value — pressSequentially fires onkeyup/onkeypress for autocomplete
    await input.pressSequentially(value, { delay: 80, timeout: 15000 }).catch(async () => {
      // Fallback: set value via fill and dispatch input event
      await input.fill(value);
      await input.evaluate((el) => {
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
      });
    });
  }

  /**
   * Resolve a script file name to an absolute path inside test-data.
   * Falls back to a close match if the exact file name doesn't exist
   * (e.g. sheet says "success.zip" but the file is "successscript.zip").
   */
  protected resolveScriptFilePath(fileName: string): string {
    const dir = path.resolve(process.cwd(), 'test-data');

    if (!fileName) return '';

    // 1. Exact match
    const exact = path.join(dir, fileName);
    if (fs.existsSync(exact)) return exact;

    // 2. Fallback: only consider .zip files (the form accepts .zip only).
    const base = fileName.replace(/\.[^.]+$/, '').toLowerCase(); // e.g. "success"
    try {
      const zips = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith('.zip'));

      // Prefer a zip whose name STARTS WITH the base (success → successscript.zip)
      let match = zips.find(f => f.toLowerCase().startsWith(base));
      // Then a zip that CONTAINS the base
      if (!match) match = zips.find(f => f.toLowerCase().includes(base));

      if (match) {
        this.log(`Script file "${fileName}" not found — using closest .zip match "${match}"`);
        return path.join(dir, match);
      }
      this.log(`⚠ No .zip file matching "${fileName}" found in test-data (zips: ${zips.join(', ')})`);
    } catch { /* ignore */ }

    return '';
  }

  /**
   * Upload the script file into the "Drag & drop or click to browse" zone.
   *
   * The dropzone has a hidden <input type="file"> — we set it DIRECTLY with
   * setInputFiles so the OS file explorer never opens. We never click the
   * "click to browse" link (that would open a native dialog Playwright can't
   * drive). If no input exists, we fall back to a filechooser capture around a
   * programmatic click.
   */
  protected async uploadScriptFile(filePath: string): Promise<void> {
    this.log(`Uploading script file: ${filePath}`);

    // The hidden input may be display:none; setInputFiles works regardless of
    // visibility. Try every file input on the page (there may be several).
    const fileInputs = this.page.locator('input[type="file"]');
    const count = await fileInputs.count().catch(() => 0);
    this.log(`Found ${count} file input(s)`);

    if (count > 0) {
      // Prefer an input that accepts .zip; otherwise use the last one (dropzone).
      let targetIndex = count - 1;
      for (let i = 0; i < count; i++) {
        const accept = (await fileInputs.nth(i).getAttribute('accept').catch(() => '')) ?? '';
        if (accept.toLowerCase().includes('zip')) { targetIndex = i; break; }
      }

      try {
        await fileInputs.nth(targetIndex).setInputFiles(filePath);
        await this.waitDomSettled(300, 1000);
        await this.page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});

        // Verify the upload registered (error text should disappear / file name shown)
        const ok = await this.page.evaluate((fname) => {
          const body = document.body.innerText;
          const stillError = body.includes('Please upload a script file');
          const showsFile = body.toLowerCase().includes(fname.toLowerCase());
          return showsFile || !stillError;
        }, path.basename(filePath)).catch(() => true);

        if (ok) {
          this.log('✓ Script file set on hidden file input (no OS dialog)');
          return;
        }
        this.log('⚠ Upload may not have registered — retrying via file chooser');
      } catch (e) {
        this.log(`setInputFiles failed (${e}) — trying file chooser fallback`);
      }
    }

    // Fallback: capture the filechooser event around a programmatic browse click.
    await this.uploadViaFileChooser(filePath);
  }

  /**
   * Fallback upload: capture the OS file chooser event (so it is handled by
   * Playwright and does NOT leave the explorer open) and set the file.
   */
  protected async uploadViaFileChooser(filePath: string): Promise<void> {
    const browse = this.page.locator(
      ':text-is("click to browse"), text=/click to browse/i, button:has-text("browse"), button:has-text("Upload")'
    ).first();
    if (!(await browse.isVisible().catch(() => false))) {
      this.log('⚠ Browse control not visible — cannot upload');
      return;
    }
    const [chooser] = await Promise.all([
      this.page.waitForEvent('filechooser', { timeout: 15000 }).catch(() => null),
      browse.click({ force: true }),
    ]);
    if (chooser) {
      await chooser.setFiles(filePath);
      await this.page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
      await this.waitDomSettled(300, 800);
      this.log('✓ Script file uploaded via file chooser');
    } else {
      this.log('⚠ File chooser did not open — upload failed');
    }
  }

  /** True if any visible input currently holds the given value. */
  protected async verifyInputHasValue(value: string): Promise<boolean> {
    await this.waitDomSettled(150, 300);
    return await this.page.evaluate((v) =>
      Array.from(document.querySelectorAll('input')).some(i => (i as HTMLInputElement).value === v),
      value
    ).catch(() => false);
  }

  /**
   * React-aware input fill. React controlled inputs ignore a plain value set
   * (the component re-renders back to its state). Typing key-by-key fires the
   * native input events React listens to. We clear, focus, type, then verify;
   * if the value didn't stick we use the native value-setter + input event.
   */
  protected async reactFill(input: Locator, value: string): Promise<void> {
    // The expected result AFTER the field's own sanitization (lowercase,
    // strip non-alphanumerics) — this is what we compare against, since the
    // input rejects uppercase/underscores (e.g. "XMT_Snapshot" → "xmtsnapshot").
    const expected = value.toLowerCase().replace(/[^a-z0-9]/g, '');
    const sanitize = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    // The field enforces maxlength=15 AFTER its own sanitization, so the value
    // that can actually "stick" is the sanitized name truncated to 15 chars.
    const expectedCapped = expected.slice(0, 15);
    const matches = (fieldVal: string) => {
      const g = sanitize(fieldVal);
      if (g.length === 0) return false;
      // Exact or maxlength-capped match.
      if (g === expected || g === expectedCapped) return true;
      // The field may cap at its own maxlength (e.g. 15) which can differ from
      // our slice. Accept when the field value IS the leading portion of the
      // expected name AND it's at least 15 chars (hit the field's own cap) —
      // i.e. the full typable name was entered and the field truncated it.
      if (expected.startsWith(g) && g.length >= 15) return true;
      return false;
    };

    // Accept the field value as "good enough" when it is non-empty AND its
    // sanitized form lines up with the expected sanitized name in EITHER
    // direction (prefix match covers the field's own maxlength truncation).
    // This stops needless re-typing when the field legitimately sanitized the
    // value to a shorter/cased form.
    const acceptable = (fieldVal: string) => {
      if (matches(fieldVal)) return true;
      const g = sanitize(fieldVal);
      if (g.length === 0) return false;
      return expected.startsWith(g) || g.startsWith(expected);
    };

    // If the field is ALREADY populated acceptably, do nothing (prevents the
    // "typed multiple times" symptom when a prior step/path already filled it).
    const preVal0 = await input.evaluate(el => (el as HTMLInputElement).value).catch(() => '');
    if (acceptable(preVal0)) {
      this.log(`    ✓ reactFill already populated ("${preVal0}") — not typing`);
      return;
    }

    // Type the value ONCE. Only retry if the field is still EMPTY afterward
    // (a genuine failed entry) — NOT merely because the sanitized value differs.
    for (let attempt = 0; attempt < 3; attempt++) {
      await input.scrollIntoViewIfNeeded().catch(() => {});
      await input.click({ force: true }).catch(() => {});

      // FULLY clear the field first (select-all + Backspace), and confirm empty
      // BEFORE typing — otherwise the first keystrokes race with the selection
      // and get dropped (the "napshot" bug: leading chars lost).
      await input.press('Control+a').catch(() => {});
      await input.press('Backspace').catch(() => {});
      await this.waitDomSettled(100, 200);

      // Type SLOWLY, character by character, so the sanitizing React input
      // registers every keystroke.
      await input.pressSequentially(value, { delay: 120 }).catch(() => {});
      await this.waitDomSettled(200, 500);

      const current = await input.evaluate(el => (el as HTMLInputElement).value).catch(() => '');
      this.log(`    reactFill attempt ${attempt + 1}: field="${current}" (want sanitized "${expected}"${expectedCapped !== expected ? ` or capped "${expectedCapped}"` : ''})`);

      // Accept any non-empty, aligned value — don't retype for cosmetic diffs.
      if (acceptable(current)) {
        this.log(`    ✓ reactFill accepted "${current}"`);
        return;
      }
      // Retry ONLY if the field ended up EMPTY (keystrokes dropped). If it's
      // non-empty but misaligned, fall through to the native setter instead of
      // re-typing (which produced the repeated-entry symptom).
      if ((current || '').trim() !== '') break;
    }

    // Final fallback: native value setter (sets raw; React re-sanitizes on the
    // input event). Used when typing left the field empty or misaligned.
    await input.evaluate((el, v) => {
      const inp = el as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(inp, v);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    }, value).catch(() => {});
    await this.waitDomSettled(150, 400);
    const final = await input.evaluate(el => (el as HTMLInputElement).value).catch(() => '');
    this.log(`    reactFill final (native setter): field="${final}"`);
  }

  /** Robustly set an input's value (fill with pressSequentially fallback). */
  protected async setInputValue(input: Locator, value: string): Promise<void> {
    await input.scrollIntoViewIfNeeded().catch(() => {});
    await input.click({ force: true }).catch(() => {});
    await input.fill('').catch(() => {});
    await input.fill(value).catch(async () => {
      await input.pressSequentially(value, { delay: 40 }).catch(() => {});
    });
    await this.waitDomSettled(150, 400);
  }

  /**
   * Try to fill an input by a list of CSS selectors (placeholders); if none
   * visible, fall back to a label-based fill. Returns true if filled.
   */
  /**
   * Fill the Script "Description" box ONLY. The description control is a large
   * multi-line box (textarea OR a contenteditable div) with placeholder
   * "Description" — NOT the "Script Name" input. We target it specifically and
   * NEVER fall back to a generic input (which previously put the description
   * into the Script Name field).
   */
  protected async fillScriptDescription(value: string): Promise<void> {
    this.log(`Filling Script Description = "${value}"`);
    // Confirm the Add/Edit Script dialog is still open before filling.
    const dialogOpen = await this.page.evaluate(() =>
      /add script|edit script|script name|upload file/i.test(document.body.innerText || '')
    ).catch(() => false);
    if (!dialogOpen) {
      this.log('  ⚠ Script dialog is not open — cannot fill Description');
      return;
    }

    // DIAGNOSTIC: dump all candidate description fields so we can target the
    // right one. Shows textareas, inputs (ph/label), and contenteditables.
    const fieldDump = await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
      const out: string[] = [];
      Array.from(document.querySelectorAll('textarea')).forEach((t, i) => {
        if ((t as HTMLElement).offsetWidth > 0)
          out.push(`textarea[${i}] ph="${t.getAttribute('placeholder') || ''}" val="${n((t as HTMLTextAreaElement).value).slice(0, 20)}"`);
      });
      Array.from(document.querySelectorAll('input')).forEach((t, i) => {
        if ((t as HTMLElement).offsetWidth > 0)
          out.push(`input[${i}] ph="${t.getAttribute('placeholder') || ''}" val="${n((t as HTMLInputElement).value).slice(0, 20)}"`);
      });
      Array.from(document.querySelectorAll('[contenteditable="true"], [role="textbox"]')).forEach((t, i) => {
        if ((t as HTMLElement).offsetWidth > 0)
          out.push(`editable[${i}] dph="${t.getAttribute('data-placeholder') || ''}" aria="${t.getAttribute('aria-label') || ''}" text="${n(t.textContent || '').slice(0, 20)}"`);
      });
      return out;
    }).catch(() => [] as string[]);
    this.log('  ── SCRIPT DIALOG FIELDS ──');
    fieldDump.forEach(l => this.log('     ' + l));
    this.log('  ── END FIELDS ──');

    const marked = await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const visibleTAs = Array.from(document.querySelectorAll('textarea'))
        .filter(t => (t as HTMLElement).offsetWidth > 0) as HTMLTextAreaElement[];

      // PREFER TEXTAREAS (the Description box is a textarea). This avoids
      // clicking a contenteditable/div that sits near the Type dropdown, which
      // was accidentally opening the Script Type dropdown.
      // Candidate 1: textarea whose placeholder mentions "description".
      let target: HTMLElement | undefined = visibleTAs
        .find(t => /description/i.test(t.getAttribute('placeholder') || ''));

      // Candidate 2: textarea whose NEARBY label text is "Description".
      if (!target) {
        target = visibleTAs.find(t => {
          let p: HTMLElement | null = t;
          for (let i = 0; i < 4 && p; i++) {
            if (/description/i.test(p.textContent || '')
              || /description/i.test(p.getAttribute('aria-label') || '')) return true;
            const prev = p.previousElementSibling;
            if (prev && /description/i.test(prev.textContent || '')) return true;
            p = p.parentElement;
          }
          return false;
        });
      }

      // Candidate 3: the FIRST empty textarea (Description starts empty).
      if (!target) target = visibleTAs.find(t => !t.value) || visibleTAs[0];

      // Candidate 4 (LAST resort): a contenteditable with a Description hint —
      // only if there is NO textarea at all.
      if (!target && visibleTAs.length === 0) {
        target = Array.from(document.querySelectorAll('[contenteditable="true"], [role="textbox"]'))
          .find(e => {
            const ph = n(e.getAttribute('data-placeholder') || e.getAttribute('aria-label') || '');
            return ph.includes('description');
          }) as HTMLElement | undefined;
      }

      if (!target) return false;
      document.querySelectorAll('[data-xmt-desc]').forEach(e => e.removeAttribute('data-xmt-desc'));
      target.setAttribute('data-xmt-desc', 'true');
      return true;
    }).catch(() => false);

    if (!marked) {
      this.log('⚠ Script Description box not found — skipping (NOT writing to Script Name)');
      return;
    }

    const field = this.page.locator('[data-xmt-desc="true"]').first();
    await field.scrollIntoViewIfNeeded().catch(() => {});
    const tag = await field.evaluate(el => el.tagName.toLowerCase()).catch(() => '');
    if (tag === 'textarea' || tag === 'input') {
      await field.fill('').catch(() => {});
      await field.fill(value).catch(async () => { await field.pressSequentially(value, { delay: 20 }); });
    } else {
      // contenteditable
      await field.click({ force: true }).catch(() => {});
      await field.evaluate((el, v) => {
        (el as HTMLElement).textContent = '';
        (el as HTMLElement).focus();
      }, value).catch(() => {});
      await field.pressSequentially(value, { delay: 20 }).catch(() => {});
      await field.evaluate((el) => {
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }).catch(() => {});
    }
    await field.evaluate(el => el.removeAttribute('data-xmt-desc')).catch(() => {});
    await this.waitDomSettled(150, 400);
    this.log('✓ Script Description filled');
  }

  protected async tryFillByPlaceholderOrLabel(selectors: string[], label: string, value: string): Promise<boolean> {
    // 1. Placeholder/CSS selectors
    for (const sel of selectors) {
      const input = this.page.locator(sel).first();
      if (await input.isVisible().catch(() => false)) {
        await this.setInputValue(input, value);
        this.log(`✓ Filled "${label}" = "${value}" (placeholder)`);
        return true;
      }
    }

    // 2. MUI-style: label text sits in the same field container as the input.
    //    Find an input whose associated label/text matches the wanted label
    //    (ignoring case, spaces, asterisks).
    const filled = await this.fillByNearbyLabel(label, value);
    if (filled) {
      this.log(`✓ Filled "${label}" = "${value}" (nearby label)`);
      return true;
    }

    // 3. Original strict label resolver
    await this.fillFieldByLabel(label, value);
    const ok = await this.page.evaluate((val) =>
      Array.from(document.querySelectorAll('input, textarea')).some(i => (i as HTMLInputElement).value === val),
      value
    ).catch(() => false);
    if (ok) {
      this.log(`✓ Filled "${label}" = "${value}" (label resolver)`);
      return true;
    }

    this.log(`⚠ Could not fill "${label}"`);
    return false;
  }

  /**
   * Fill an input by matching label text anywhere in the input's field
   * container (MUI form controls, floating labels, labels above inputs).
   * Matching ignores case, spaces, underscores and asterisks.
   */
  protected async fillByNearbyLabel(label: string, value: string): Promise<boolean> {
    const marked = await this.page.evaluate(({ wantedLabel }) => {
      const norm = (s: string) => s.replace(/[\s_*]+/g, '').toLowerCase();
      const want = norm(wantedLabel);

      const inputs = Array.from(document.querySelectorAll('input, textarea')) as HTMLInputElement[];
      for (const inp of inputs) {
        if (inp.offsetWidth === 0 || inp.disabled) continue;

        // NEVER match the global search box (top of page). Skip search-type
        // inputs and any input whose placeholder/attributes say "search".
        const ph = (inp.getAttribute('placeholder') || '').toLowerCase();
        const nm = (inp.getAttribute('name') || '').toLowerCase();
        const tp = (inp.getAttribute('type') || '').toLowerCase();
        if (tp === 'search' || ph.includes('search') || nm.includes('search')) continue;

        // Gather candidate label text: aria-label, placeholder, nearby labels.
        const texts: string[] = [];
        if (inp.getAttribute('aria-label')) texts.push(inp.getAttribute('aria-label') as string);
        if (inp.placeholder) texts.push(inp.placeholder);

        // Walk up a few ancestors and collect label/legend/span text.
        let el: HTMLElement | null = inp.parentElement;
        for (let i = 0; i < 4 && el; i++) {
          const labels = el.querySelectorAll('label, legend, span, p');
          labels.forEach(l => {
            const t = (l.textContent || '').trim();
            if (t && t.length < 60) texts.push(t);
          });
          el = el.parentElement;
        }

        if (texts.some(t => norm(t).includes(want) || want.includes(norm(t)))) {
          document.querySelectorAll('[data-fill-target]').forEach(e => e.removeAttribute('data-fill-target'));
          inp.setAttribute('data-fill-target', 'true');
          return true;
        }
      }
      return false;
    }, { wantedLabel: label }).catch(() => false);

    if (!marked) return false;

    const target = this.page.locator('[data-fill-target="true"]').first();
    await this.setInputValue(target, value);
    await target.evaluate(el => el.removeAttribute('data-fill-target')).catch(() => {});
    return true;
  }

  /** Select an MUI dropdown option by its visible text value. */
  protected async selectDropdownByValue(value: string): Promise<void> {
    const dropdown = this.page.locator('div.MuiSelect-select, [class*="MuiSelect-select"]').first();
    if (await dropdown.isVisible().catch(() => false)) {
      await dropdown.click({ force: true });
      await this.waitDomSettled(200, 500);
      const option = this.page.locator(`li[role="option"]:has-text("${value}"), [role="option"]:has-text("${value}")`).first();
      if (await option.isVisible().catch(() => false)) {
        await option.click();
        await this.waitDomSettled(200, 500);
      } else {
        await this.page.keyboard.press('Escape').catch(() => {});
      }
    }
  }

  /**
   * Increment a stream name's trailing number: "Custom Stream" → "Custom
   * Stream1" → "Custom Stream2"; "XMT1" → "XMT2".
   */
  protected incrementStreamName(name: string): string {
    const m = name.match(/^(.*?)(\d+)\s*$/);
    if (m) return `${m[1]}${parseInt(m[2]) + 1}`;
    return `${name}1`;
  }

  /** Alias — increment any name's trailing number (+1). */
  protected incrementName(name: string): string {
    return this.incrementStreamName(name);
  }

  /**
   * Select a radio button by its visible label text (e.g. "Bill & Notify",
   * "Volume"). Matches case/space/ampersand tolerantly.
   */
  protected async selectRadioByLabel(label: string): Promise<void> {
    if (!label) return;
    const ok = await this.page.evaluate((wanted) => {
      const norm = (s: string) => s.replace(/\s+/g, ' ').replace(/&/g, 'and').trim().toLowerCase();
      const want = norm(wanted);
      const labels = Array.from(document.querySelectorAll('label.MuiFormControlLabel-root, label'));
      const lab = labels.find(l => {
        const txt = l.querySelector('.MuiFormControlLabel-label')?.textContent || l.textContent || '';
        return norm(txt) === want;
      });
      if (!lab) return false;
      const radio = lab.querySelector('input[type="radio"]') as HTMLInputElement | null;
      if (radio) { radio.click(); return true; }
      (lab as HTMLElement).click();
      return true;
    }, label).catch(() => false);
    this.log(`  ${ok ? '✓' : '⚠'} Radio "${label}" ${ok ? 'selected' : 'not found'}`);
    await this.waitDomSettled(200, 500);
  }

  /**
   * Detect a TRANSIENT backend error toast (e.g. the "Cannot invoke
   * org.apache.http.HttpResponse.getStatusLine() because httpResponse is null"
   * or a generic server/500 error) that warrants a retry rather than a hard
   * failure.
   */
  protected async hasTransientBackendError(): Promise<boolean> {
    return await this.page.evaluate(() => {
      const b = (document.body.innerText || '').toLowerCase();
      return /httpresponse is null|cannot invoke .*getstatusline|internal server error|something went wrong|request failed|unexpected error|status code 5\d\d/.test(b);
    }).catch(() => false);
  }

  /** Dismiss a visible error toast/snackbar (click its × / close control). */
  protected async dismissErrorToast(): Promise<void> {
    const closeBtn = this.page.locator(
      '.MuiAlert-root button, [role="alert"] button, .Toastify__close-button, ' +
      'button[aria-label="Close"], button[aria-label="close"]'
    ).first();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click({ force: true }).catch(() => {});
    } else {
      // Toasts usually auto-dismiss; wait for it to clear.
      await this.waitUntil(async () => !(await this.hasTransientBackendError()), 8000, 500).catch(() => {});
    }
  }
}
