import { Page } from '@playwright/test';
import { FlowPage } from '../flow.page';
import { FlowStepDef } from '../flow.types';

/**
 * SnapshotPage — Create Snapshot step.
 */
export class SnapshotPage extends FlowPage {
  async createSnapshot(snapshotName: string): Promise<void> {
    this.log(`Creating snapshot "${snapshotName}"`);
    await this.waitDomSettled(300, 800);

    // 1. Fill the snapshot name field. This is REQUIRED — if it can't be filled
    //    (and verified), STOP so the log stays in sync with the stuck UI instead
    //    of falsely advancing to the next step.
    if (snapshotName) {
      const filled = await this.fillSnapshotNameField(snapshotName);
      if (!filled) {
        throw new Error('[XmtFlowPage] Snapshot name could not be entered — stopping (UI still on Snapshot page)');
      }
      // Double-check the Snapshot name field holds a non-empty value before
      // clicking Create. Check the SNAPSHOT field specifically (not any input).
      const snapVal = await this.page.evaluate(() => {
        const i = Array.from(document.querySelectorAll('input'))
          .find(x => /snapshot name/i.test(x.getAttribute('placeholder') || '')) as HTMLInputElement | undefined;
        return i ? (i.value || '').trim() : '__nofield__';
      }).catch(() => '');
      this.log(`  Snapshot name field value before Create: "${snapVal}"`);
      if (snapVal === '' ) {
        throw new Error('[XmtFlowPage] Snapshot name field is empty before Create — stopping (UI still on Snapshot page)');
      }
    }

    // 2. Click the "Create Snapshot" button (NOT Proceed — that comes after
    //    success). The button is DISABLED until a valid name is present, so if
    //    it never enables, the name wasn't accepted — STOP (don't advance).
    const createBtn = this.page.locator(
      'button:has-text("Create Snapshot"), button:has-text("Create snapshot"), button:has-text("Create")'
    ).first();
    const start = Date.now();
    let clicked = false;
    while (Date.now() - start < 120000) {
      const visible = await createBtn.isVisible().catch(() => false);
      const enabled = visible ? await createBtn.isEnabled().catch(() => false) : false;
      if (visible && enabled) {
        await createBtn.scrollIntoViewIfNeeded().catch(() => {});
        await createBtn.click({ force: true });
        this.log('✓ Create Snapshot clicked');
        clicked = true;
        break;
      }
      await this.waitDomSettled(400, 3000);
    }
    if (!clicked) {
      throw new Error('[XmtFlowPage] "Create Snapshot" never became clickable (name likely not accepted) — stopping (UI still on Snapshot page)');
    }

    await this.waitDomSettled(200, 500);

    // 2b. A "Confirmation" popup appears ("Are you sure you want to create a
    //     snapshot?") — click "Yes" to confirm.
    const yesBtn = this.page.locator('button:has-text("Yes")').last();
    try {
      await yesBtn.waitFor({ state: 'visible', timeout: 10000 });
      this.log('Confirmation popup — clicking Yes');
      await yesBtn.click({ force: true });
      await this.waitDomSettled(200, 500);
    } catch {
      this.log('No confirmation popup appeared (or already confirmed)');
    }

    await this.page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    await this.waitDomSettled(300, 800);

    // 3. Wait for snapshot creation to SUCCEED (async, can take minutes).
    //    Keep the browser alive throughout. If it never succeeds, STOP so the
    //    log doesn't advance past a UI that's still on the Snapshot page.
    const ok = await this.waitForSnapshotSuccess(10 * 60 * 1000);
    if (!ok) {
      throw new Error('[XmtFlowPage] Snapshot creation did not succeed — stopping (UI still on Snapshot page)');
    }

    // 4. Click Proceed to navigate to the next page
    this.log('Snapshot created — clicking Proceed to continue');
    await this.clickProceedWhenReady(120000);
  }

  /**
   * Wait until snapshot creation succeeds. Detects success via a success message
   * ("snapshot created" / "success" / "completed"), the node-5 status showing
   * Completed, or a Proceed button becoming enabled. Polls every 5s.
   */
  protected async waitForSnapshotSuccess(maxWaitMs: number): Promise<boolean> {
    this.log(`Waiting for snapshot creation to succeed (up to ${Math.round(maxWaitMs / 60000)} min)`);
    const start = Date.now();
    while (Date.now() - start < maxWaitMs) {
      await this.waitDomSettled(500, 5000);

      const state = await this.page.evaluate(() => {
        const body = document.body.innerText.toLowerCase();
        const success = body.includes('snapshot created')
          || body.includes('snapshot creation successful')
          || body.includes('successfully created')
          || body.includes('snapshot is ready');
        const node5 = document.querySelector('[data-id="node-5"]')?.textContent?.toLowerCase() || '';
        const node5Completed = node5.includes('completed');
        const inProgress = body.includes('creating snapshot')
          || body.includes('in progress')
          || body.includes('processing');
        // A Proceed button that is enabled signals we can move on
        const proceedEnabled = Array.from(document.querySelectorAll('button'))
          .some(b => /proceed|next/i.test(b.textContent || '') && !(b as HTMLButtonElement).disabled
            && (b as HTMLElement).offsetWidth > 0);
        return { success, node5Completed, inProgress, proceedEnabled };
      });

      if (state.success || state.node5Completed) {
        this.log('✓ Snapshot creation succeeded');
        await this.waitDomSettled(200, 500);
        return true;
      }
      if (state.proceedEnabled && !state.inProgress) {
        this.log('✓ Proceed enabled and not in progress — snapshot likely done');
        return true;
      }
      this.log('  ...snapshot creation in progress, waiting');
    }
    this.log('⚠ Snapshot creation success wait timed out');
    return false;
  }

  /**
   * Fill the snapshot name field. Tries placeholder match first, then label match.
   */
  protected async fillSnapshotNameField(snapshotName: string): Promise<boolean> {
    await this.waitDomSettled(200, 500);
    // The Snapshot name input has maxlength="15" — truncate so the value is not
    // silently cut off (which would break the later success verification).
    snapshotName = (snapshotName || '').slice(0, 15);

    // WAIT for the "Snapshot name" input to RENDER first. On a fresh profile the
    // Snapshot page opens with only a search box; the VM Snapshot Details form
    // (with the name input) loads a moment later. Poll up to 30s.
    const nameLoc = this.page.locator('input[placeholder*="Snapshot name" i], input[placeholder*="snapshot" i]').first();
    const start = Date.now();
    while (Date.now() - start < 30000) {
      if (await nameLoc.isVisible().catch(() => false)) break;
      await this.waitDomSettled(300, 1500);
    }
    if (!(await nameLoc.isVisible().catch(() => false))) {
      this.log('  ⚠ Snapshot name input did not render within 30s');
    }

    // DIAGNOSTIC: dump every visible text input + its label/placeholder so we
    // target the RIGHT snapshot-name field (the old "*name*" placeholder match
    // wrongly hit a search box and reported success without filling the form).
    const dump = await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
      const labelOf = (el: HTMLElement): string => {
        const ref = el.getAttribute('aria-labelledby') || el.getAttribute('aria-label');
        if (ref) {
          const byId = ref.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ').trim();
          if (byId) return byId;
          return ref;
        }
        let w: HTMLElement | null = el;
        for (let i = 0; i < 5 && w; i++) {
          const lbl = w.querySelector('label, .MuiFormLabel-root, .MuiInputLabel-root');
          if (lbl && (lbl.textContent || '').trim()) return (lbl.textContent || '').trim();
          w = w.parentElement;
        }
        return '';
      };
      return Array.from(document.querySelectorAll('input'))
        .filter(i => (i as HTMLElement).offsetWidth > 0 && !(i as HTMLInputElement).disabled)
        .map((i, idx) => ({
          idx,
          type: i.getAttribute('type') || 'text',
          ph: i.getAttribute('placeholder') || '',
          label: labelOf(i as HTMLElement),
          val: n((i as HTMLInputElement).value).slice(0, 24),
        }));
    }).catch(() => [] as any[]);
    this.log('  ── SNAPSHOT INPUTS ──');
    dump.forEach((d: any) => this.log(`    in[${d.idx}] type=${d.type} ph="${d.ph}" label="${d.label}" val="${d.val}"`));

    const isSearch = (ph: string, label: string) =>
      /search/i.test(ph) || /search/i.test(label);

    // 1. Prefer an input whose LABEL or PLACEHOLDER mentions "snapshot"
    //    (exclude search boxes). Fill + VERIFY the value actually stuck.
    const marked = await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const labelOf = (el: HTMLElement): string => {
        let w: HTMLElement | null = el;
        for (let i = 0; i < 5 && w; i++) {
          const lbl = w.querySelector('label, .MuiFormLabel-root, .MuiInputLabel-root');
          if (lbl && (lbl.textContent || '').trim()) return n(lbl.textContent || '');
          w = w.parentElement;
        }
        return n(el.getAttribute('aria-label') || '');
      };
      const inputs = Array.from(document.querySelectorAll('input'))
        .filter(i => (i as HTMLElement).offsetWidth > 0 && !(i as HTMLInputElement).disabled
          && (i.getAttribute('type') || 'text') !== 'checkbox') as HTMLInputElement[];
      const target = inputs.find(i => {
        const ph = n(i.getAttribute('placeholder') || '');
        const lb = labelOf(i);
        if (/search/.test(ph) || /search/.test(lb)) return false;
        return /snapshot/.test(ph) || /snapshot/.test(lb);
      });
      if (!target) return false;
      document.querySelectorAll('[data-xmt-snapname]').forEach(e => e.removeAttribute('data-xmt-snapname'));
      target.setAttribute('data-xmt-snapname', 'true');
      return true;
    }).catch(() => false);

    if (marked) {
      const field = this.page.locator('[data-xmt-snapname="true"]').first();
      await this.reactFill(field, snapshotName);
      // Verify THIS specific field (not "any input") so we don't mis-detect and
      // then run the fallback, which would clear/overwrite a good value.
      const fieldVal = await field.evaluate(el => (el as HTMLInputElement).value).catch(() => '');
      await field.evaluate(el => el.removeAttribute('data-xmt-snapname')).catch(() => {});
      this.log(`  snapshot field value after fill: "${fieldVal}"`);
      // The input SANITIZES what it accepts (strips "_", lowercases), so
      // "XMT_Snapshot" becomes "xmtsnapshot". Require the FULL sanitized name to
      // be present — NOT a truncated prefix/suffix like "napshot".
      const sanitize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
      const wantSan = sanitize(snapshotName);
      const wantCapped = wantSan.slice(0, 15);
      const gotSan = sanitize(fieldVal);
      // Accept exact, maxlength-capped, OR prefix-aligned (the field may cap the
      // value at its own maxlength). Any of these means the name is entered —
      // do NOT run the fallback (which would type the name a SECOND time).
      const accepted = !!fieldVal && gotSan.length > 0 && (
        gotSan === wantSan || gotSan === wantCapped ||
        wantSan.startsWith(gotSan) || gotSan.startsWith(wantSan)
      );
      if (accepted) {
        this.log(`✓ Snapshot name filled (field="${fieldVal}")`);
        return true;
      }
      this.log(`  ⚠ Snapshot field holds "${fieldVal}" (expected sanitized "${wantSan}") — trying fallback`);
    }

    // 2. Fallback: first VISIBLE, enabled, NON-SEARCH text input. Fill + verify.
    for (const d of dump) {
      if (isSearch(d.ph, d.label)) continue;
      if (d.type !== 'text' && d.type !== '') continue;
      const inp = this.page.locator('input').nth(d.idx);
      if (!(await inp.isVisible().catch(() => false))) continue;
      await this.reactFill(inp, snapshotName);
      if (await this.verifyInputHasValue(snapshotName)) {
        this.log(`✓ Snapshot name filled (input #${d.idx}, non-search)`);
        return true;
      }
    }

    this.log('⚠ No snapshot name input could be filled');
    return false;
  }

  /**
   * Returns true if a snapshot has already been created on the Snapshot page
   * (so we skip re-creating it). Detects an existing snapshot row / success
   * state, or a disabled "Create Snapshot" button.
   */
  async isSnapshotAlreadyCreated(): Promise<boolean> {
    await this.waitDomSettled(300, 800);

    // STRONGEST signal: the Create Snapshot node (node-5) already shows
    // "Completed" in the flow diagram ⇒ snapshot was created in a prior run.
    // In that case the Snapshot page shows the created-snapshot LIST (just a
    // search box) with NO "Snapshot name" input — so trying to create again
    // would fail. Treat node-5 completed as "already created".
    const node5Completed = await this.page.evaluate(() => {
      const t = (document.querySelector('[data-id="node-5"]')?.textContent || '').toLowerCase();
      // Status badge text is glued to the label; match "completed" as substring
      // but exclude "yet to"/"not started"/"in progress" false states.
      if (/yet to|not started|not-started|in progress/.test(t)) return false;
      return t.includes('completed');
    }).catch(() => false);
    if (node5Completed) {
      this.log('Snapshot already created: true (node-5 Completed)');
      return true;
    }

    const info = await this.page.evaluate(() => {
      // IMPORTANT: do NOT scan the whole body — the flow diagram (always
      // mounted) shows node statuses like "...Completed", which would falsely
      // match. Check ONLY concrete snapshot-page signals.

      // (a) The Snapshot NAME input is still EMPTY and present ⇒ NOT created yet.
      const nameInput = Array.from(document.querySelectorAll('input'))
        .find(i => /snapshot name/i.test(i.getAttribute('placeholder') || '')) as HTMLInputElement | undefined;
      const nameInputEmptyPresent = !!nameInput && (nameInput.value || '').trim() === '';

      // (b) An explicit success toast/message on THIS page.
      const successText = /snapshot (created|creation successful)|successfully created snapshot|snapshot is ready/i
        .test(document.body.innerText || '');

      // (c) A created-snapshot ROW: the VM Snapshot Details table shows a row
      //     with a snapshot entry whose status is Available/Ready (NOT the
      //     empty "create" row). Look for a table row containing a status chip.
      let hasCreatedRow = false;
      const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
      for (const r of rows) {
        const t = (r.textContent || '').toLowerCase();
        // Skip header rows and the create row (has the name input / "node name").
        if (r.querySelector('input')) continue;
        if (/node name|source vm/.test(t)) continue;
        if (/\b(available|ready)\b/.test(t) && /snap/.test(t)) { hasCreatedRow = true; break; }
      }

      return { nameInputEmptyPresent, successText, hasCreatedRow };
    }).catch(() => ({ nameInputEmptyPresent: false, successText: false, hasCreatedRow: false }));

    // Created ONLY if there's an explicit success/row AND the empty name input
    // is not sitting there waiting. Empty name input present ⇒ definitely NOT
    // created (this was the stuck case the log skipped past).
    const done = (info.successText || info.hasCreatedRow) && !info.nameInputEmptyPresent;
    this.log(`Snapshot already created: ${done} (successText:${info.successText} createdRow:${info.hasCreatedRow} emptyNameInput:${info.nameInputEmptyPresent})`);
    return done;
  }
}
