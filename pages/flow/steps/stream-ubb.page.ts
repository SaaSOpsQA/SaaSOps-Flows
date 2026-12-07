import { Page, Locator } from '@playwright/test';
import { FlowPage } from '../flow.page';
import { FlowStepDef } from '../flow.types';

/**
 * StreamUbbPage — Stream & UBB step: stream, rule, notification, metering, monitoring.
 */
export class StreamUbbPage extends FlowPage {
  /** Stream & UBB field/rule config, set in configureStreamUbb for the creators */
  protected streamCfg: {
    displayName: string; frequency: string; streamType: string;
    fieldType?: string; fieldName?: string; fieldDisplayName?: string;
    ruleName?: string; ruleFrequency?: string; ruleAggregation?: string;
    ruleUnitField?: string; ruleUsageReduction?: string; ruleCumulativeQuantize?: string;
    notificationName?: string; notificationThreshold?: string;
    notificationCondition?: string; notificationUnitField?: string;
    meteringName?: string; meteringType?: string; meteringChargeModel?: string;
    meteringStart?: string; meteringEnd?: string; meteringPrice?: string;
    invoiceDisplayName?: string; monitoringScript?: string;
  } = { displayName: '', frequency: '', streamType: '' };

  /** Set by createStreamMetering — true only if NAME + a slab price were filled. */
  protected meteringFilled = false;

  // ─── Step 13: Stream & UBB ───────────────────────────────────────────────────

  /**
   * Configure a Stream on the Stream & UBB page, in this exact order:
   *   1. Enter the Stream Name (the "Stream Name" input in the table row)
   *   2. (optional) Select the Frequency from its dropdown (e.g. "05 Minutes")
   *   3. Click the "+" icon in the ACTIONS column to add the stream
   *   4. Select the stream TYPE given in the flow sheet
   *      (KB Stream / Custom Stream / AI Stream)
   */
  async configureStreamUbb(cfg: {
    displayName: string;
    frequency: string;
    streamType: string;
    fieldType?: string;
    fieldName?: string;
    fieldDisplayName?: string;
    ruleName?: string;
    ruleFrequency?: string;
    ruleAggregation?: string;
    ruleUnitField?: string;
    ruleUsageReduction?: string;
    ruleCumulativeQuantize?: string;
    notificationName?: string;
    notificationThreshold?: string;
    notificationCondition?: string;
    notificationUnitField?: string;
    meteringName?: string;
    meteringType?: string;
    meteringChargeModel?: string;
    meteringStart?: string;
    meteringEnd?: string;
    meteringPrice?: string;
    invoiceDisplayName?: string;
    monitoringScript?: string;
  }): Promise<void> {
    // Keep the field/rule/notification/metering config available to the creators.
    this.streamCfg = cfg;
    this.log(`Configuring Stream & UBB — name:"${cfg.displayName}" freq:"${cfg.frequency}" type:"${cfg.streamType}"`);
    await this.waitDomSettled(300, 800);

    // Frequency default detection (used each attempt).
    const freqNorm = (cfg.frequency || '').toLowerCase().replace(/\s+/g, '');
    const isDefault = !cfg.frequency || freqNorm === '05minutes' || freqNorm === '5min'
      || freqNorm === '5minutes' || freqNorm === '5';

    let streamName = cfg.displayName;

    // PRIORITY: if ANY existing stream row still has a column showing
    // "Configure" (not fully "Manage"), work on THAT stream — complete its
    // pending columns. This handles the case where the target stream is fully
    // done but another stream was left partially configured.
    const pendingStream = await this.findStreamWithPendingColumn();
    if (pendingStream) {
      this.log(`✓ Found stream "${pendingStream}" with pending Configure column(s) — completing it`);
      this.streamCfg.displayName = pendingStream;
      await this.configureStreamColumn(pendingStream, 'FIELDS');
      await this.configureStreamColumn(pendingStream, 'RULES');
      await this.configureStreamColumn(pendingStream, 'NOTIFICATION');
      await this.configureStreamColumn(pendingStream, 'METERING');
      await this.configureStreamColumn(pendingStream, 'MONITORING');
      this.log(`✓ Pending stream "${pendingStream}" columns configured`);
      return;
    }

    // REUSE: if a stream with this name already exists (and all are done), DO
    // NOT create a new one — just configure any of its remaining columns.
    if (await this.streamRowExists(streamName)) {
      this.log(`✓ Stream "${streamName}" already exists — reusing it (skip creation)`);
      this.streamCfg.displayName = streamName;
      await this.configureStreamColumn(streamName, 'FIELDS');
      await this.configureStreamColumn(streamName, 'RULES');
      await this.configureStreamColumn(streamName, 'NOTIFICATION');
      await this.configureStreamColumn(streamName, 'METERING');
      await this.configureStreamColumn(streamName, 'MONITORING');
      this.log('✓ Existing stream columns configured');
      return;
    }

    // Create the stream, retrying with an incremented name if "already exists".
    // IMPORTANT: the duplicate-name error is only raised AFTER the stream is
    // actually submitted — i.e. after selecting the TYPE in the modal (NOT
    // right after clicking "+", which only opens the type modal). So the full
    // create sequence (name → "+" → type) must be inside the retry loop and the
    // duplicate check must run AFTER the type is chosen.
    let created = false;
    for (let attempt = 0; attempt < 5; attempt++) {
      this.log(`  Creating stream "${streamName}" (attempt ${attempt + 1})`);

      // 1. Stream Name
      if (streamName) await this.fillStreamName(streamName);

      // 2. Frequency (only if non-default)
      if (!isDefault) {
        await this.selectStreamFrequency(cfg.frequency).catch((e) =>
          this.log(`  ⚠ Frequency select skipped (${e}) — keeping default`));
      }

      // 3. Click the "+" in ACTIONS → opens the stream TYPE modal.
      await this.clickStreamAddAction();
      await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await this.waitDomSettled(300, 800);

      // 4. Select the stream TYPE (KB / Custom / AI). This SUBMITS the stream.
      if (cfg.streamType) {
        await this.selectStreamType(cfg.streamType);
      }
      await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await this.waitDomSettled(300, 800);

      // 5. NOW check for an "already exists" / duplicate name error (it only
      //    appears after submit). If duplicate → +1 and retry the whole create.
      const duplicate = await this.isStreamNameDuplicateError(streamName)
        || await this.hasDuplicateNameError();
      if (duplicate) {
        // Regenerate the stream name with a NEW RANDOM NUMBER and retry.
        const next = this.uniqueName(cfg.displayName || streamName, 40, true);
        this.log(`  ⚠ Stream name "${streamName}" already exists — retrying as "${next}"`);
        streamName = next;
        // Dismiss any open modal/error so the next attempt starts clean.
        await this.dismissStreamTypeModal();
        await this.waitDomSettled(200, 500);
        continue;
      }

      // 6. Confirm the stream row was actually created: FIELDS Configure must
      //    become ready. If it does, we're done; if not (and no duplicate), it
      //    may still be settling — treat as created and let the wait below
      //    verify.
      const readyNow = await this.waitForStreamConfigureReady(streamName, 'FIELDS', 20000);
      if (readyNow) {
        created = true;
        break;
      }
      // Not ready and no duplicate detected — re-check duplicate once more after
      // a longer settle (some builds show the error late).
      const lateDup = await this.hasDuplicateNameError();
      if (lateDup) {
        const next = this.uniqueName(cfg.displayName || streamName, 40, true);
        this.log(`  ⚠ (late) Stream name "${streamName}" already exists — retrying as "${next}"`);
        streamName = next;
        await this.dismissStreamTypeModal();
        await this.waitDomSettled(200, 500);
        continue;
      }
      // No duplicate, not ready yet — accept and let the final wait confirm.
      created = true;
      break;
    }

    // Use the actually-created name for the rest of the flow.
    cfg.displayName = streamName;
    this.streamCfg.displayName = streamName;
    if (!created) this.log('⚠ Could not create a uniquely-named stream after retries');

    // The FIELDS "Configure" link on the created row becomes CLICKABLE only
    // after creation finishes — WAIT for it before proceeding.
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await this.waitDomSettled(300, 800);
    const ready = await this.waitForStreamConfigureReady(cfg.displayName, 'FIELDS', 60000);
    if (!ready) {
      this.log('⚠ FIELDS Configure never became ready — stream may not have been created');
    }

    this.log('✓ Stream added — configuring Fields, Rules, Notification, Metering, Monitoring');

    // Configure each column in order via its "Configure" link. Each column's
    // Configure becomes enabled after the previous is done:
    //   FIELDS → RULES → NOTIFICATION → METERING → MONITORING
    await this.configureStreamColumn(cfg.displayName, 'FIELDS');
    await this.configureStreamColumn(cfg.displayName, 'RULES');
    await this.configureStreamColumn(cfg.displayName, 'NOTIFICATION');
    await this.configureStreamColumn(cfg.displayName, 'METERING');
    await this.configureStreamColumn(cfg.displayName, 'MONITORING');

    this.log('✓ Stream Fields, Rules, Notification, Metering & Monitoring configured');
  }

  /**
   * Returns true if a Stream config dialog/panel for the given column is open.
   * Detected by a MUI dialog/modal being present AND column-specific markers,
   * so we never try to fill the stream TABLE (which would type into the wrong
   * row). Polls briefly to allow the dialog to render.
   */
  protected async isStreamConfigDialogOpen(columnHeader: string): Promise<boolean> {
    for (let i = 0; i < 6; i++) {
      const open = await this.page.evaluate((col) => {
        const body = document.body.innerText.toLowerCase();
        const c = col.toLowerCase();
        // The config panels open as DRAWERS with a heading like "Manage Rules",
        // "Add Custom Stream Fields", etc. Detect by the panel heading first.
        const headings = ['manage rules', 'add custom stream fields', 'manage notifications',
          'manage notification', 'metering component', 'metering components', 'manage monitoring',
          'add monitoring', 'manage fields'];
        const hasHeading = headings.some(h => body.includes(h));

        let marker = false;
        if (c.includes('field')) marker = body.includes('add custom stream fields');
        else if (c.includes('rule')) marker = body.includes('manage rules') || body.includes('define a rule to quantize');
        else if (c.includes('notification')) marker = body.includes('threshold limit') || body.includes('manage notification');
        else if (c.includes('metering')) marker = body.includes('metering component') || body.includes('charge model');
        else if (c.includes('monitoring')) marker = body.includes('add monitoring') || body.includes('upload') && body.includes('browse');
        return marker || hasHeading;
      }, columnHeader).catch(() => false);
      if (open) return true;
      await this.waitDomSettled(300, 1000);
    }
    return false;
  }

  /**
   * Returns true if a stream with the given name already exists as a CREATED
   * row in the stream table (i.e. a data row showing the name and Configure/
   * Manage action links — NOT the empty "Stream Name" input row).
   */
  /**
   * Find the DISPLAY NAME of a created stream row that still has at least one
   * column showing "Configure" (not all "Manage"). Returns '' if none.
   * Prefers the FIRST such stream (top of the table).
   */
  protected async findStreamWithPendingColumn(): Promise<string> {
    await this.waitDomSettled(300, 800);
    const name = await this.page.evaluate(() => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
      for (const r of rows) {
        // Skip the empty "add stream" input row and header rows.
        if (r.querySelector('input[placeholder*="stream name" i]')) continue;
        const t = norm(r.textContent || '');
        if (!t) continue;
        // A data row has Configure/Manage actions. Pending = has "configure".
        const hasConfigure = Array.from(r.querySelectorAll('a, button, span'))
          .some(e => e.children.length === 0 && norm(e.textContent || '').includes('configure')
            && !norm(e.textContent || '').includes('yet to configure')); // exclude status text
        if (!hasConfigure) continue;

        // Extract the DISPLAY NAME = first non-empty cell text that isn't a
        // control/status word.
        const cells = Array.from(r.querySelectorAll('td, [role="cell"], [role="gridcell"]'));
        for (const c of cells) {
          const ct = (c.textContent || '').trim();
          if (ct && ct.length > 1 && ct.length < 60
            && !/configure|manage|^na$|minutes?$/i.test(ct)) {
            return ct;
          }
        }
      }
      return '';
    }).catch(() => '');
    if (name) this.log(`Stream with pending Configure: "${name}"`);
    return name;
  }

  protected async streamRowExists(streamName: string): Promise<boolean> {
    if (!streamName) return false;
    await this.waitDomSettled(300, 800);
    const exists = await this.page.evaluate((name) => {
      const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
      const want = norm(name);
      const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
      return rows.some(r => {
        const t = norm(r.textContent || '');
        // Must contain the exact name, NOT be the empty new-stream input row,
        // and have at least one Configure/Manage action (a created row).
        const isInputRow = !!r.querySelector('input[placeholder]');
        const hasActions = t.includes('configure') || t.includes('manage') || t.includes('na');
        return t.includes(want) && !isInputRow && hasActions;
      });
    }, streamName).catch(() => false);
    this.log(`Stream "${streamName}" exists as a row: ${exists}`);
    return exists;
  }

  /**
   * Returns true if a column in the created stream's row already shows "Manage"
   * (i.e. it has been configured). When a column is done, its "Configure" link
   * changes to "Manage" (e.g. "Manage(1)"). Such columns must be SKIPPED.
   */
  protected async isStreamColumnDone(streamName: string, columnHeader: string): Promise<boolean> {
    await this.waitDomSettled(200, 500);
    return await this.page.evaluate(({ col, name }) => {
      const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
      const bare = (s: string) => s.replace(/[^a-z]/g, '');
      const wantBare = bare(norm(col));

      const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
      const dataRow = rows.find(r => {
        const t = norm(r.textContent || '');
        return name && t.includes(norm(name)) && !r.querySelector('input[placeholder]');
      });
      if (!dataRow) return false;

      const cells = Array.from(dataRow.querySelectorAll('td, [role="cell"], [role="gridcell"]'));
      const headerCells = Array.from(document.querySelectorAll('th, [role="columnheader"]'));
      const headerIdx = headerCells.findIndex(h => {
        const hn = bare(norm(h.textContent || ''));
        return hn === wantBare || hn.startsWith(wantBare);
      });

      if (headerIdx >= 0 && headerIdx < cells.length) {
        const txt = norm(cells[headerIdx].textContent || '');
        // Only trust the cell if it actually holds an action word.
        if (txt.includes('manage') || txt.includes('configure')) {
          return txt.includes('manage') && !txt.includes('configure');
        }
      }
      // If the header-indexed cell wasn't conclusive, we do NOT guess by
      // Configure-only ordering (that mis-indexed earlier). Treat as NOT done
      // so the caller attempts to configure (idempotent — it re-checks).
      return false;
    }, { col: columnHeader, name: streamName }).catch(() => false);
  }

  /**
   * Wait until a given column's "Configure" link is present AND clickable on the
   * created stream's data row. After creating a stream, the FIELDS Configure
   * link (and later each column's) only becomes enabled once the previous step
   * finishes. Polls every 2s up to timeoutMs. Returns true when ready.
   */
  protected async waitForStreamConfigureReady(streamName: string, columnHeader: string, timeoutMs: number): Promise<boolean> {
    this.log(`Waiting for "${columnHeader}" Configure to be ready for "${streamName}"`);
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const ready = await this.page.evaluate(({ col, name }) => {
        const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
        // Strip all non-alpha chars (removes ⓘ icons, symbols) for header matching
        const bare = (s: string) => s.replace(/[^a-z]/g, '');
        const wantCol = norm(col);
        const wantBare = bare(wantCol);

        // Find the created stream's data row (has the display name, not the
        // empty "Stream Name" input row).
        const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
        const dataRow = rows.find(r => {
          const t = norm(r.textContent || '');
          return name && t.includes(norm(name)) && !r.querySelector('input[placeholder]');
        });
        if (!dataRow) return false;

        // Locate the ACTION cell for this column by HEADER-INDEX alignment
        const cells = Array.from(dataRow.querySelectorAll('td, [role="cell"], [role="gridcell"]'));
        const headerCells = Array.from(document.querySelectorAll('th, [role="columnheader"]'));
        const headerIdx = headerCells.findIndex(h => {
          const hn = norm(h.textContent || '');
          return bare(hn) === wantBare || bare(hn).startsWith(wantBare);
        });

        let cell: Element | undefined;
        if (headerIdx >= 0 && headerIdx < cells.length) cell = cells[headerIdx];
        if (!cell) return false;

        // The Configure link inside THIS column's cell.
        const target = Array.from(cell.querySelectorAll('a, button, span'))
          .find(e => norm(e.textContent || '').includes('configure') && e.children.length === 0) as HTMLElement | undefined;
        if (!target) {
          // Already "Manage" in this cell ⇒ considered ready/done (don't block).
          return norm(cell.textContent || '').includes('manage');
        }
        const style = getComputedStyle(target);
        const cursorOk = style.cursor === 'pointer';
        const notDisabled = !(target as HTMLButtonElement).disabled
          && !target.classList.contains('Mui-disabled')
          && style.cursor !== 'not-allowed'
          && parseFloat(style.opacity || '1') > 0.5;
        return cursorOk && notDisabled;
      }, { col: columnHeader, name: streamName }).catch(() => false);

      if (ready) {
        this.log(`✓ "${columnHeader}" Configure is ready`);
        return true;
      }
      await this.waitDomSettled(400, 2000);
    }
    this.log(`⚠ "${columnHeader}" Configure not ready within ${Math.round(timeoutMs / 1000)}s`);
    return false;
  }

  /**
   * Click the "Configure" link in a given column (FIELDS / RULES / NOTIFICATION
   * / METERING / MONITORING) of the created stream row, opening its config
   * dialog. The created row is identified by its DISPLAY NAME; we locate the
   * column by its header index and click the "Configure" link in that cell.
   */
  protected async configureStreamColumn(streamName: string, columnHeader: string): Promise<void> {
    // SKIP if this column already shows "Manage" (already configured). We only
    // click columns that still show "Configure".
    if (await this.isStreamColumnDone(streamName, columnHeader)) {
      this.log(`✓ "${columnHeader}" already shows Manage — skipping`);
      return;
    }

    // Ensure this column's Configure link is ready before clicking it.
    await this.waitForStreamConfigureReady(streamName, columnHeader, 60000);
    this.log(`Opening "${columnHeader}" Configure for stream "${streamName}"`);
    await this.waitDomSettled(200, 500);

    // Find and click the correct "Configure" link by column header + row.
    const clicked = await this.page.evaluate(({ col, name }) => {
      const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
      const bare = (s: string) => s.replace(/[^a-z]/g, '');
      const wantCol = norm(col);
      const wantBare = bare(wantCol);

      const headerCells = Array.from(document.querySelectorAll('th, [role="columnheader"]'));
      let colIndex = headerCells.findIndex(h => {
        const hn = bare(norm(h.textContent || ''));
        return hn === wantBare || hn.startsWith(wantBare);
      });

      // Find the data row for this stream (the one showing its display name,
      // NOT the empty "Stream Name" input row).
      const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
      const dataRow = rows.find(r => {
        const t = norm(r.textContent || '');
        return name && t.includes(norm(name)) && !r.querySelector('input[placeholder]');
      }) || rows.find(r => (r.textContent || '').includes('Configure'));
      if (!dataRow) return 'no-row';

      const cells = Array.from(dataRow.querySelectorAll('td, [role="cell"], [role="gridcell"]'));

      // The Configure link text may include an emoji prefix ("🛠️ Configure"),
      // so match CONTAINS "configure" on a leaf element.
      const isConfigure = (e: Element) =>
        norm(e.textContent || '').includes('configure') && e.children.length === 0;

      const findConfigure = (root: Element | undefined) => {
        if (!root) return null;
        const links = Array.from(root.querySelectorAll('a, button, span, div')).filter(isConfigure);
        return links[0] as HTMLElement | undefined;
      };

      // Click the Configure link in THIS column's cell, located by HEADER-INDEX
      // alignment (colIndex). Do NOT fall back to Configure-only ordering — that
      // mis-indexed once FIELDS/RULES switched to "Manage" (the exact bug that
      // left NOTIFICATION/METERING/MONITORING unconfigured).
      let cell: Element | undefined;
      if (colIndex >= 0 && colIndex < cells.length) cell = cells[colIndex];
      let link = findConfigure(cell);
      if (!link) return 'no-configure';

      link.setAttribute('data-xmt-configure', 'true');
      return 'ok';
    }, { col: columnHeader, name: streamName }).catch(() => 'error');

    if (clicked !== 'ok') {
      this.log(`  ⚠ Could not find "${columnHeader}" Configure link (${clicked})`);
      // DIAGNOSTIC: dump header texts + data-row cell texts so we can see the
      // header↔cell alignment when a column can't be located.
      const dump = await this.page.evaluate(({ name }) => {
        const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
        const headers = Array.from(document.querySelectorAll('th, [role="columnheader"]'))
          .map(h => norm(h.textContent || '').slice(0, 20));
        const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
        const n = (s: string) => norm(s).toLowerCase();
        const dataRow = rows.find(r => n(r.textContent || '').includes(n(name)) && !r.querySelector('input[placeholder]'));
        const cells = dataRow
          ? Array.from(dataRow.querySelectorAll('td, [role="cell"], [role="gridcell"]')).map(c => norm(c.textContent || '').slice(0, 20))
          : [];
        return { headers, cells };
      }, { name: streamName }).catch(() => ({ headers: [], cells: [] }));
      this.log(`    headers=[${dump.headers.join(' | ')}]`);
      this.log(`    cells  =[${dump.cells.join(' | ')}]`);
      return;
    }

    const link = this.page.locator('[data-xmt-configure="true"]').first();
    await link.scrollIntoViewIfNeeded().catch(() => {});
    await link.click({ force: true }).catch(() => {});
    await link.evaluate(el => el.removeAttribute('data-xmt-configure')).catch(() => {});
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await this.waitDomSettled(300, 800);

    // VERIFY the config dialog actually OPENED before filling anything. If it
    // didn't open, the stream table is still showing — filling now would type
    // into the wrong row (the empty "Stream Name" input). Abort in that case.
    const dialogOpen = await this.isStreamConfigDialogOpen(columnHeader);
    if (!dialogOpen) {
      this.log(`  ⚠ "${columnHeader}" dialog did NOT open — skipping to avoid wrong-field entry`);
      return;
    }
    this.log(`  ✓ Opened "${columnHeader}" configuration dialog`);

    // After opening, create the entry for this column. The exact form fields
    // are handled by the dedicated builders once their layout is known.
    if (/fields/i.test(columnHeader)) {
      await this.createStreamField();
    } else if (/rules/i.test(columnHeader)) {
      await this.createStreamRule();
    } else if (/notification/i.test(columnHeader)) {
      await this.createStreamNotification();
    } else if (/metering/i.test(columnHeader)) {
      this.meteringFilled = false;
      await this.createStreamMetering();
      // Do NOT close the metering drawer if the NAME/slab weren't filled —
      // closing would discard the data. Leave it open for inspection.
      if (!this.meteringFilled) {
        this.log('  ⚠ Metering not filled — leaving drawer OPEN (not closing)');
        return;
      }
    } else if (/monitoring/i.test(columnHeader)) {
      await this.createStreamMonitoring();
    }

    // Close the config drawer to return to the STREAM TABLE (not flow diagram).
    await this.closeStreamSubDrawer(columnHeader);

    // SAFETY: closing a sub-drawer must NOT close the whole Stream & UBB panel.
    // If the stream table is gone (panel accidentally closed), reopen the
    // Stream node so the remaining columns (e.g. MONITORING) can still run.
    if (!(await this.isStreamTableVisible())) {
      this.log(`  ⚠ Stream table not visible after closing "${columnHeader}" — reopening Stream node`);
      await this.reopenStreamPanel();
    }
  }

  /** True if the Stream & UBB table (with Configure/Manage links) is visible. */
  protected async isStreamTableVisible(): Promise<boolean> {
    return await this.page.evaluate(() => {
      const b = (document.body.innerText || '').toLowerCase();
      // The stream table shows the column headers and Configure/Manage links.
      const hasCols = b.includes('fields') && b.includes('metering') && b.includes('monitoring');
      const hasAction = b.includes('configure') || b.includes('manage');
      const hasStreamUi = b.includes('stream name') || b.includes('stream & ubb') || b.includes('custom stream');
      return (hasCols && hasAction) || hasStreamUi;
    }).catch(() => false);
  }

  /** Reopen the Stream & UBB (node-12) panel after an accidental close. */
  protected async reopenStreamPanel(): Promise<void> {
    await this.returnToFlowDiagram(20000).catch(() => {});
    await this.waitDomSettled(200, 500);
    await this.clickFlowNodeSetup('node-12', 'Stream & UBB').catch(() => {});
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await this.waitDomSettled(300, 800);
  }

  /**
   * Close a stream sub-config drawer (Fields/Rules/Notification/Metering/
   * Monitoring) and return to the stream TABLE. Clicks the drawer's X/Close
   * (top-right red "×"), or Escape, then waits for the stream table (the row
   * with Configure/Manage links) to be visible again.
   */
  protected async closeStreamSubDrawer(columnHeader: string): Promise<void> {
    this.log(`  Closing "${columnHeader}" drawer`);

    // Markers that indicate a sub-drawer is still OPEN (its heading/content).
    const drawerOpen = async () => this.page.evaluate(() => {
      const b = document.body.innerText.toLowerCase();
      return b.includes('manage rules') || b.includes('define a rule to quantize')
        || b.includes('add custom stream fields')
        || b.includes('manage notification') || b.includes('threshold limit')
        || b.includes('metering component') || b.includes('charge model')
        || b.includes('add monitoring');
    }).catch(() => false);

    for (let attempt = 0; attempt < 5; attempt++) {
      if (!(await drawerOpen())) { this.log('  ✓ Drawer closed — back on stream table'); return; }

      // Click the SUB-DRAWER's close "X" — but ONLY the X that belongs to the
      // sub-config drawer, NEVER the main Stream & UBB panel's X (which would
      // close the whole stream section). We identify the sub-drawer CONTAINER
      // by its heading text (e.g. "Manage Rules", "Metering Component", "Add
      // Monitoring") and click the X inside THAT container only.
      const clicked = await this.page.evaluate(() => {
        const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
        // Heading markers that uniquely identify each sub-drawer.
        const subMarkers = [
          'manage rules', 'define a rule to quantize', 'add custom stream fields',
          'manage notification', 'threshold limit', 'metering component',
          'charge model', 'add monitoring', 'manage metering',
        ];
        // Find the element that contains a sub-drawer heading.
        const headingEl = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6,p,span,div'))
          .find(e => {
            const t = n(e.textContent || '');
            return subMarkers.some(m => t === m || t.startsWith(m)) && t.length < 60;
          });
        if (!headingEl) return 'no-heading';

        // Walk UP to the sub-drawer CONTAINER: the MUI Dialog/Drawer/Modal
        // paper that wraps this heading. This container is NOT the main panel.
        let container: HTMLElement | null = headingEl as HTMLElement;
        for (let i = 0; i < 8 && container; i++) {
          const cls = (container.className || '').toString();
          if (/MuiDialog-paper|MuiDrawer-paper|MuiModal-root|MuiDialog-container/.test(cls)) break;
          container = container.parentElement;
        }
        if (!container) container = headingEl.parentElement as HTMLElement;

        // Within the container, the close X is an icon button (X svg path) OR a
        // button with aria-label close. Pick the one in the container only.
        const btns = Array.from(container.querySelectorAll('button')) as HTMLButtonElement[];
        const xBtn = btns.find(b => {
          const p = b.querySelector('svg path');
          const d = p?.getAttribute('d') || '';
          return d.includes('M19 6.41') || d.includes('6.41 5 12 10.59') || d.includes('M6 18L18 6');
        });
        const target = xBtn
          || btns.find(b => (b.getAttribute('aria-label') || '').toLowerCase().includes('close'));
        if (target) { target.click(); return 'ok'; }
        return 'no-x-in-container';
      }).catch(() => 'error');

      this.log(`    sub-drawer close attempt: ${clicked}`);
      if (clicked !== 'ok') {
        // Do NOT press Escape blindly — on some builds Escape closes the whole
        // stream panel. Instead click the backdrop of the sub-drawer if any.
        const backdropClicked = await this.page.evaluate(() => {
          const bd = document.querySelector('.MuiBackdrop-root');
          if (bd) { (bd as HTMLElement).click(); return true; }
          return false;
        }).catch(() => false);
        if (!backdropClicked) {
          await this.page.keyboard.press('Escape').catch(() => {});
        }
      }
      await this.waitDomSettled(400, 2000);
    }
    this.log('  ⚠ Could not confirm drawer closed — continuing');
  }

  /**
   * Create a FIELD inside the Fields configuration dialog. Clicks an add/create
   * control and fills the field form. (Field details come from the sheet once
   * the form layout is confirmed.)
   */
  protected async createStreamField(): Promise<void> {
    const fType = this.streamCfg.fieldType || 'Integer';
    const fName = this.streamCfg.fieldName || '';
    const fDisplay = this.streamCfg.fieldDisplayName || '';
    this.log(`  Creating stream field — type:"${fType}" name:"${fName}" display:"${fDisplay}"`);
    await this.waitDomSettled(300, 800);

    // Data Type dropdown (MUI Select, default "Integer"). Only change if needed.
    if (fType && fType.toLowerCase() !== 'integer') {
      const typeDd = this.page.locator('div.MuiSelect-select[role="combobox"], [role="combobox"]').first();
      if (await typeDd.isVisible().catch(() => false)) {
        await typeDd.click({ force: true }).catch(() => {});
        await this.waitDomSettled(200, 500);
        const opt = this.page.locator(`li[role="option"]:has-text("${fType}"), [role="option"]:has-text("${fType}")`).first();
        if (await opt.isVisible().catch(() => false)) { await opt.click().catch(() => {}); }
        else await this.page.keyboard.press('Escape').catch(() => {});
        await this.waitDomSettled(200, 500);
      }
    }

    // The FIELDS form is a right-side DRAWER ("Add Custom Stream Fields") with
    // columns DATA TYPE | NAME | DISPLAY NAME | ACTIONS. It is NOT a role=dialog.
    // Anchor on the panel heading, take the text inputs AFTER the DATA TYPE
    // dropdown (excluding the stream-table "Stream Name" input).
    const marked = await this.page.evaluate(() => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();

      // Find the panel that contains the "Add Custom Stream Fields" heading.
      const headingEl = Array.from(document.querySelectorAll('div, span, p, h1, h2, h3, h4'))
        .find(e => norm(e.textContent || '').includes('add custom stream fields')) as HTMLElement | undefined;

      // Panel = a reasonably-sized ancestor of the heading; fallback = document.
      let panel: HTMLElement | Document = document;
      if (headingEl) {
        let el: HTMLElement | null = headingEl;
        for (let i = 0; i < 6 && el; i++) {
          if (el.querySelectorAll('input').length >= 2) { panel = el; break; }
          el = el.parentElement;
        }
      }

      const root: ParentNode = panel as ParentNode;
      const inputs = Array.from(root.querySelectorAll('input'))
        .filter(i => {
          const el = i as HTMLInputElement;
          const ph = (el.getAttribute('placeholder') || '').toLowerCase();
          const type = (el.getAttribute('type') || 'text').toLowerCase();
          const hidden = el.getAttribute('aria-hidden') === 'true';
          return el.offsetWidth > 0 && !el.disabled && !hidden
            && (type === 'text' || type === '')
            && !ph.includes('stream name') && !ph.includes('search');
        }) as HTMLInputElement[];

      if (inputs.length === 0) return 0;
      inputs.forEach(e => e.removeAttribute('data-xmt-field'));
      // NAME is the first text input, DISPLAY NAME the second.
      if (inputs[0]) inputs[0].setAttribute('data-xmt-field', 'name');
      if (inputs[1]) inputs[1].setAttribute('data-xmt-field', 'display');
      return inputs.length;
    }).catch(() => 0);
    this.log(`  (field inputs found in panel: ${marked})`);

    if (fName && marked >= 1) {
      await this.setInputValue(this.page.locator('[data-xmt-field="name"]').first(), fName);
      this.log(`  ✓ Field Name = "${fName}"`);
    }
    if (fDisplay && marked >= 2) {
      await this.setInputValue(this.page.locator('[data-xmt-field="display"]').first(), fDisplay);
      this.log(`  ✓ Field Display Name = "${fDisplay}"`);
    }
    await this.page.evaluate(() =>
      document.querySelectorAll('[data-xmt-field]').forEach(e => e.removeAttribute('data-xmt-field'))
    ).catch(() => {});

    // Only ONE field is needed, so DO NOT click the "+" (that adds an extra
    // empty row). Click SAVE directly after filling NAME + DISPLAY NAME.
    // (The "+" would only be used to add additional fields.)
    const saveBtn = this.page.locator('button:has-text("SAVE"), button:has-text("Save")').first();
    const start = Date.now();
    while (Date.now() - start < 20000) {
      const visible = await saveBtn.isVisible().catch(() => false);
      const enabled = visible ? await saveBtn.isEnabled().catch(() => false) : false;
      if (visible && enabled) {
        await saveBtn.scrollIntoViewIfNeeded().catch(() => {});
        await saveBtn.click({ force: true }).catch(() => {});
        await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
        await this.waitDomSettled(300, 800);
        this.log('  ✓ Clicked SAVE — field saved');
        return;
      }
      await this.waitDomSettled(300, 1500);
    }
    this.log('  ⚠ SAVE button not ready');
  }

  /**
   * Detect a "stream name already exists / duplicate" error after clicking "+".
   * Looks for common error phrases and MUI error-colored helper text.
   */
  protected async isStreamNameDuplicateError(name: string): Promise<boolean> {
    await this.waitDomSettled(300, 800);
    return await this.page.evaluate((streamName) => {
      const body = document.body.innerText.toLowerCase();
      const phrases = [
        'already exists', 'already exist', 'already taken', 'duplicate',
        'name exists', 'stream name exists', 'must be unique', 'already in use',
      ];
      const hasPhrase = phrases.some(p => body.includes(p));
      // MUI error helper text (red) near an input.
      const hasError = !!document.querySelector('.Mui-error, .MuiFormHelperText-root.Mui-error, [class*="error"][class*="Helper"]');
      // Still shows the just-typed name in the stream-name INPUT (not yet added
      // to a row) — a sign the add was rejected.
      const nameStillInInput = Array.from(document.querySelectorAll('input'))
        .some(i => (i as HTMLInputElement).value === streamName);
      return hasPhrase || (hasError && nameStillInInput);
    }, name).catch(() => false);
  }

  /**
   * Detect a generic "already exists / duplicate / must be unique" error
   * anywhere on the page (field/rule/notification/metering name collisions).
   */
  protected async hasDuplicateNameError(): Promise<boolean> {
    await this.waitDomSettled(200, 600);
    return await this.page.evaluate(() => {
      const b = document.body.innerText.toLowerCase();
      const phrases = [
        'already exists', 'already exist', 'already taken', 'duplicate',
        'name exists', 'must be unique', 'already in use', 'name is taken',
        'is already', 'exists already',
      ];
      return phrases.some(p => b.includes(p));
    }).catch(() => false);
  }

  /**
   * Return a locator for the Nth text input INSIDE the active config
   * dialog/drawer, EXCLUDING the stream-table "Stream Name" input. This
   * prevents Rule/Notification names from being typed into the stream row.
   * Returns null if not found.
   */
  protected async panelTextInput(index: number): Promise<Locator | null> {
    const found = await this.page.evaluate((idx) => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();

      // ANCHOR on the open config drawer's heading. These drawers have a title
      // like "Manage Rules", "Add Custom Stream Fields", "Manage Notifications",
      // "Metering Components", "Add Monitoring".
      const headings = ['manage rules', 'add custom stream fields', 'manage notifications',
        'manage notification', 'metering components', 'metering component', 'add monitoring',
        'manage fields', 'manage monitoring'];
      const headingEl = Array.from(document.querySelectorAll('div, span, p, h1, h2, h3, h4, button'))
        .find(e => {
          const t = norm(e.textContent || '');
          return headings.some(h => t === h || t.startsWith(h + ' '));
        }) as HTMLElement | undefined;

      // Panel = ancestor of the heading that holds the form inputs.
      let panel: HTMLElement | Document = document;
      if (headingEl) {
        let el: HTMLElement | null = headingEl;
        for (let i = 0; i < 8 && el; i++) {
          if (el.querySelectorAll('input').length >= 1) { panel = el; break; }
          el = el.parentElement;
        }
      }

      const inStreamTableRow = (el: HTMLElement): boolean => {
        // Exclude ONLY the main stream TABLE row — identified by the empty
        // "Stream Name" placeholder input in the same row. Do NOT exclude on
        // "configure"/"manage" text, since the Rules/Notification drawer rows
        // also contain "Yet to Configure" etc.
        let p: HTMLElement | null = el;
        for (let i = 0; i < 6 && p; i++) {
          if (p.matches('tr, [role="row"]')) {
            const hasStreamNameInput = !!p.querySelector('input[placeholder="Stream Name" i], input[placeholder*="stream name" i]');
            if (hasStreamNameInput) return true;
          }
          p = p.parentElement;
        }
        return false;
      };

      const collect = (root: ParentNode) =>
        Array.from(root.querySelectorAll('input'))
          .filter(i => {
            const el = i as HTMLInputElement;
            const ph = (el.getAttribute('placeholder') || '').toLowerCase();
            const type = (el.getAttribute('type') || 'text').toLowerCase();
            const hidden = el.getAttribute('aria-hidden') === 'true';
            return el.offsetWidth > 0 && !el.disabled && !hidden
              && (type === 'text' || type === '')
              && !ph.includes('stream name') && !ph.includes('search')
              && !inStreamTableRow(el);
          }) as HTMLInputElement[];

      let inputs = collect(panel as ParentNode);
      // Fallback: if the heading-anchored panel yielded nothing, scan the whole
      // document — still excluding the stream-name input and stream-table rows.
      if (inputs.length === 0) inputs = collect(document);

      if (idx >= inputs.length) return false;
      document.querySelectorAll('[data-xmt-panel-input]').forEach(e => e.removeAttribute('data-xmt-panel-input'));
      inputs[idx].setAttribute('data-xmt-panel-input', String(idx));
      return true;
    }, index).catch(() => false);

    if (!found) return null;
    return this.page.locator(`[data-xmt-panel-input="${index}"]`).first();
  }

  /**
   * Click the circular "+" (AddCircle) icon button that adds a field/rule row
   * inside a Stream config dialog. Waits for it to be enabled (it's disabled
   * until the required inputs are filled).
   */
  protected async clickStreamRowPlus(): Promise<void> {
    // The ACTIONS "+" is a GREEN success-colored IconButton (MuiIconButton-
    // colorSuccess). It becomes enabled after required inputs are filled.
    // Find it via the DOM (mark it) so we click the exact green add button in
    // the drawer's ACTIONS column — not some other icon button.
    const start = Date.now();
    while (Date.now() - start < 25000) {
      const state = await this.page.evaluate(() => {
        // Candidate "+" add buttons, most-specific first.
        const candidates = [
          ...Array.from(document.querySelectorAll('button.MuiIconButton-colorSuccess')),
          ...Array.from(document.querySelectorAll('button[aria-label*="add" i]')),
          // IconButtons whose svg path looks like AddCircle (has "M12 2C6.48").
          ...Array.from(document.querySelectorAll('button.MuiIconButton-root')).filter(b => {
            const p = b.querySelector('svg path');
            return p && (p.getAttribute('d') || '').includes('M12 2C6.48');
          }),
        ] as HTMLButtonElement[];

        // Pick the LAST visible, enabled one (the ACTIONS add in the data row).
        const usable = candidates.filter(b =>
          (b as HTMLElement).offsetWidth > 0 && !b.disabled
          && !b.classList.contains('Mui-disabled'));
        if (usable.length === 0) {
          return { found: false, anyDisabled: candidates.length > 0 };
        }
        document.querySelectorAll('[data-xmt-plus]').forEach(e => e.removeAttribute('data-xmt-plus'));
        usable[usable.length - 1].setAttribute('data-xmt-plus', 'true');
        return { found: true, anyDisabled: false };
      }).catch(() => ({ found: false, anyDisabled: false }));

      if (state.found) {
        const plus = this.page.locator('[data-xmt-plus="true"]').first();
        await plus.scrollIntoViewIfNeeded().catch(() => {});
        await plus.click({ force: true }).catch(() => {});
        await plus.evaluate(el => el.removeAttribute('data-xmt-plus')).catch(() => {});
        this.log('  ✓ Clicked "+" add button (ACTIONS)');
        await this.waitDomSettled(300, 800);
        return;
      }
      if (state.anyDisabled) this.log('  "+" present but disabled — waiting');
      await this.waitDomSettled(300, 1500);
    }
    this.log('  ⚠ "+" add button not enabled/visible');
  }

  /**
   * Create a RULE inside the Rules configuration dialog. Clicks an add/create
   * control and fills the rule form. (Rule details come from the sheet once the
   * form layout is confirmed.)
   */
  protected async createStreamRule(): Promise<void> {
    const rName = this.streamCfg.ruleName || '';
    const rFreq = this.streamCfg.ruleFrequency || 'Daily';
    const rAgg = this.streamCfg.ruleAggregation || 'Sum';
    // Unit Field may be a template like "${field Display Name}" → resolve to the
    // actual field display name we created.
    let rUnit = this.streamCfg.ruleUnitField || '';
    if (/\$\{.*field.*display.*\}/i.test(rUnit)) rUnit = this.streamCfg.fieldDisplayName || rUnit;
    const rReduction = this.streamCfg.ruleUsageReduction || '0';
    const rCumulative = (this.streamCfg.ruleCumulativeQuantize || 'NO').toUpperCase() === 'YES';

    this.log(`  Creating stream rule — name:"${rName}" freq:"${rFreq}" agg:"${rAgg}" unit:"${rUnit}" reduction:"${rReduction}" cumulative:${rCumulative}`);
    await this.waitDomSettled(300, 800);

    // 1. Rule Name — first text input INSIDE the rule dialog (NOT the stream
    //    table's "Stream Name" input).
    if (rName) {
      // Retry finding + filling the Rule Name input (the drawer may still be
      // rendering right after Configure opens it).
      let filled = false;
      for (let attempt = 0; attempt < 6 && !filled; attempt++) {
        const nameInput = await this.panelTextInput(0);
        if (nameInput) {
          // Type character-by-character + fire React events so the controlled
          // input commits (plain fill may not update React state / enable "+").
          await nameInput.scrollIntoViewIfNeeded().catch(() => {});
          await nameInput.click({ force: true }).catch(() => {});
          await nameInput.fill('').catch(() => {});
          await nameInput.pressSequentially(rName, { delay: 50 }).catch(async () => {
            await nameInput.fill(rName).catch(() => {});
          });
          await nameInput.evaluate((el) => {
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
          }).catch(() => {});
          await this.waitDomSettled(200, 600);
          const val = await nameInput.inputValue().catch(() => '');
          await nameInput.evaluate(el => el.removeAttribute('data-xmt-panel-input')).catch(() => {});
          if (val === rName || (val && val.trim().length > 0)) {
            filled = true;
            this.log(`  ✓ Rule Name = "${val}"`);
            break;
          }
        } else {
          this.log(`  (rule name input not found yet, attempt ${attempt + 1})`);
        }
        await this.waitDomSettled(300, 1000);
      }
      if (!filled) {
        // Diagnostic: dump visible text inputs so we can see the drawer's RULE
        // NAME input and why it wasn't matched.
        const dump = await this.page.evaluate(() =>
          Array.from(document.querySelectorAll('input'))
            .filter(i => (i as HTMLElement).offsetWidth > 0)
            .map(i => ({
              id: i.id, ph: i.getAttribute('placeholder') || '',
              type: i.getAttribute('type') || '', val: (i as HTMLInputElement).value,
            }))
        ).catch(() => []);
        this.log(`  ⚠ Rule Name not entered — visible inputs: ${JSON.stringify(dump)}`);
        this.log('  ⚠ NOT clicking "+" to avoid empty rule');
        return;
      }
    }

    // 2-4. Dropdowns default to Daily / SUM / <field> which usually match the
    //      sheet, so each SKIPS if already matching. NON-FATAL — a dropdown
    //      issue must NOT close the page before we click "+".
    if (rFreq) await this.selectRuleCombobox(0, rFreq, 'Frequency').catch((e) => this.log(`  ⚠ Frequency skip (${e})`));

    if (rAgg) await this.selectRuleCombobox(1, rAgg, 'Aggregation').catch((e) => this.log(`  ⚠ Aggregation skip (${e})`));
    if (rUnit) await this.selectRuleCombobox(2, rUnit, 'Unit Field').catch((e) => this.log(`  ⚠ Unit Field skip (${e})`));

    // 5. Usage Reduction (number input, min 0 max 100)
    if (rReduction && rReduction !== '0') {
      const numInput = this.page.locator('input[type="number"]').first();
      if (await numInput.isVisible().catch(() => false)) {
        await this.setInputValue(numInput, rReduction).catch(() => {});
        this.log(`  ✓ Usage Reduction = "${rReduction}"`);
      }
    }

    // 6. Cumulative Quantize checkbox — tick only if "YES"
    if (rCumulative) {
      const checkbox = this.page.locator('input[type="checkbox"]').first();
      if (await checkbox.isVisible().catch(() => false)) {
        const checked = await checkbox.isChecked().catch(() => false);
        if (!checked) { await checkbox.click({ force: true }).catch(() => {}); this.log('  ✓ Cumulative Quantize checked'); }
      }
    }

    // 7. Click the "+" to add the rule, then wait for creation to register
    //    (the rule row should appear / the input row should clear) before the
    //    caller closes the drawer.
    await this.clickStreamRowPlus();
    await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    await this.waitDomSettled(300, 800);

    // Confirm the rule was added (name appears in a committed row, or the name
    // input cleared), so we don't close before creation succeeds.
    for (let i = 0; i < 6; i++) {
      const ok = await this.page.evaluate((name) => {
        const body = document.body.toLowerCase ? '' : '';
        void body;
        // The name input should no longer hold the typed value (added to list),
        // OR a committed row containing the name exists.
        const inputs = Array.from(document.querySelectorAll('input')) as HTMLInputElement[];
        const nameStillInInput = inputs.some(i => i.value === name);
        const txt = (document.body.innerText || '');
        const appearsAsRow = txt.includes(name);
        return !nameStillInInput || appearsAsRow;
      }, rName).catch(() => true);
      if (ok) break;
      await this.waitDomSettled(300, 1500);
    }
    this.log('  ✓ Rule added');
  }

  /**
   * Select a value in one of the rule row's MUI comboboxes by POSITION.
   * index 0 = Frequency, 1 = Aggregation, 2 = Unit Field (order on screen).
   * Matches the option case-insensitively (e.g. sheet "Sum" → option "SUM").
   */
  protected async selectRuleCombobox(index: number, value: string, label: string): Promise<void> {
    // Mark only the comboboxes INSIDE the rules drawer (anchored on its heading
    // "Manage Rules" / "Define a rule...") so we never touch the main stream
    // table's Frequency dropdown.
    const n = await this.page.evaluate(() => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      // Find the drawer panel containing the rules form.
      const headingEl = Array.from(document.querySelectorAll('div, span, p, h1, h2, h3, h4'))
        .find(e => {
          const t = norm(e.textContent || '');
          return t === 'manage rules' || t.includes('define a rule to quantize');
        }) as HTMLElement | undefined;
      let panel: HTMLElement | Document = document;
      if (headingEl) {
        let el: HTMLElement | null = headingEl;
        for (let i = 0; i < 8 && el; i++) {
          if (el.querySelectorAll('[role="combobox"], .MuiSelect-select').length >= 2) { panel = el; break; }
          el = el.parentElement;
        }
      }
      const combos = Array.from((panel as ParentNode).querySelectorAll('div.MuiSelect-select[role="combobox"], [role="combobox"]'))
        .filter(c => (c as HTMLElement).offsetWidth > 0) as HTMLElement[];
      combos.forEach((c, i) => c.setAttribute('data-xmt-rulecombo', String(i)));
      return combos.length;
    }).catch(() => 0);

    if (index >= n) {
      this.log(`  ⚠ ${label} combobox #${index} not present in rules drawer (found ${n})`);
      return;
    }
    const combo = this.page.locator(`[data-xmt-rulecombo="${index}"]`).first();
    const normCmp = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const current = normCmp((await combo.textContent().catch(() => '')) ?? '');
    const want = normCmp(value);
    // Already matching (case/space-insensitive, or one contains the other) →
    // skip the dropdown interaction entirely (defaults already correct).
    if (current && (current === want || current.includes(want) || want.includes(current))) {
      this.log(`  ${label} already "${current}" — no change`);
      return;
    }
    await combo.scrollIntoViewIfNeeded().catch(() => {});
    await combo.click({ force: true }).catch(() => {});
    await this.waitDomSettled(200, 500);

    // Match the option case-insensitively in the open menu.
    const picked = await this.page.evaluate((val) => {
      const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
      const want = norm(val);
      const opts = Array.from(document.querySelectorAll('li[role="option"], .MuiMenu-list li'));
      let el = opts.find(o => norm(o.textContent || '') === want) as HTMLElement | undefined;
      if (!el) el = opts.find(o => norm(o.textContent || '').includes(want)) as HTMLElement | undefined;
      if (el) { el.click(); return el.textContent?.trim() || ''; }
      return '';
    }, value).catch(() => '');

    if (picked) {
      this.log(`  ✓ ${label} = "${picked}"`);
    } else {
      await this.page.keyboard.press('Escape').catch(() => {});
      this.log(`  ⚠ ${label} option "${value}" not found — kept current`);
    }
    await this.waitDomSettled(200, 500);
  }

  /**
   * Create a NOTIFICATION inside the Notification dialog.
   * Fields: Notification Name (text), Threshold Limit (decimal text),
   * Condition (combobox, default "≥"), Unit Field (dropdown), then "+".
   */
  protected async createStreamNotification(): Promise<void> {
    // Notification names must be unique on the server; prior runs already took
    // "Threshold limit reach" and its +1 variants. Use a per-run unique suffix.
    const nName = this.uniqueName(this.streamCfg.notificationName || '', 40);
    const nThreshold = this.streamCfg.notificationThreshold || '';
    let nCondition = this.streamCfg.notificationCondition || '>=';
    let nUnit = this.streamCfg.notificationUnitField || '';
    if (/\$\{.*field.*display.*\}/i.test(nUnit)) nUnit = this.streamCfg.fieldDisplayName || nUnit;

    // Map textual conditions to the symbol the UI shows.
    const condMap: Record<string, string> = {
      '>=': '≥', '=>': '≥', 'gte': '≥', 'greater than or equal': '≥',
      '<=': '≤', '=<': '≤', 'lte': '≤', 'less than or equal': '≤',
      '>': '>', 'gt': '>', 'greater than': '>',
      '<': '<', 'lt': '<', 'less than': '<',
      '=': '=', '==': '=', 'equal': '=',
    };
    const condKey = nCondition.trim().toLowerCase();
    const condSymbol = condMap[condKey] || nCondition;

    this.log(`  Creating notification — name:"${nName}" threshold:"${nThreshold}" condition:"${condSymbol}" unit:"${nUnit}"`);
    await this.waitDomSettled(300, 800);

    // 1. Notification Name — first text input INSIDE the dialog (NOT the stream
    //    table's "Stream Name" input).
    if (nName) {
      const nameInput = await this.panelTextInput(0);
      if (nameInput) {
        await this.setInputValue(nameInput, nName);
        await nameInput.evaluate(el => el.removeAttribute('data-xmt-panel-input')).catch(() => {});
        this.log(`  ✓ Notification Name = "${nName}"`);
      } else {
        this.log('  ⚠ Notification Name input not found in dialog');
      }
    }

    // 2. Threshold Limit (decimal input — inputmode="decimal", type=text)
    if (nThreshold) {
      const thr = this.page.locator('input[inputmode="decimal"], input[type="number"]').first();
      if (await thr.isVisible().catch(() => false)) {
        await this.setInputValue(thr, nThreshold);
        this.log(`  ✓ Threshold Limit = "${nThreshold}"`);
      }
    }

    // Comboboxes INSIDE the notification drawer (scoped on its heading) so we
    // never touch the main stream table's Frequency dropdown. Index 0 =
    // Condition, index 1 = Unit Field (left-to-right order in the row).
    const markNotifCombos = async () => this.page.evaluate(() => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const headingEl = Array.from(document.querySelectorAll('div, span, p, h1, h2, h3, h4'))
        .find(e => {
          const t = norm(e.textContent || '');
          return t.includes('manage notification') || t.includes('threshold limit');
        }) as HTMLElement | undefined;
      let panel: HTMLElement | Document = document;
      if (headingEl) {
        let el: HTMLElement | null = headingEl;
        for (let i = 0; i < 8 && el; i++) {
          if (el.querySelectorAll('[role="combobox"], .MuiSelect-select').length >= 1) { panel = el; break; }
          el = el.parentElement;
        }
      }
      const combos = Array.from((panel as ParentNode).querySelectorAll('div.MuiSelect-select[role="combobox"], [role="combobox"]'))
        .filter(c => (c as HTMLElement).offsetWidth > 0) as HTMLElement[];
      combos.forEach((c, i) => c.setAttribute('data-xmt-notifcombo', String(i)));
      return combos.length;
    }).catch(() => 0);

    const nCount = await markNotifCombos();

    const selectNotifCombo = async (idx: number, symbol: string, label: string) => {
      const combo = this.page.locator(`[data-xmt-notifcombo="${idx}"]`).first();
      if (!(await combo.isVisible().catch(() => false))) { this.log(`  ⚠ ${label} combobox not in drawer`); return; }
      const cur = ((await combo.textContent().catch(() => '')) ?? '').trim();
      const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
      if (cur && (norm(cur) === norm(symbol) || norm(cur).includes(norm(symbol)))) {
        this.log(`  ${label} already "${cur}" — no change`); return;
      }
      await combo.click({ force: true }).catch(() => {});
      await this.waitDomSettled(200, 500);
      const picked = await this.page.evaluate((val) => {
        const n = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
        const want = n(val);
        const opts = Array.from(document.querySelectorAll('li[role="option"], .MuiMenu-list li'));
        let el = opts.find(o => n(o.textContent || '') === want) as HTMLElement | undefined;
        if (!el) el = opts.find(o => n(o.textContent || '').includes(want)) as HTMLElement | undefined;
        if (el) { el.click(); return el.textContent?.trim() || ''; }
        return '';
      }, symbol).catch(() => '');
      if (picked) this.log(`  ✓ ${label} = "${picked}"`);
      else { await this.page.keyboard.press('Escape').catch(() => {}); this.log(`  ⚠ ${label} "${symbol}" not found — kept current`); }
      await this.waitDomSettled(150, 400);
    };

    // 3. Condition dropdown (index 0, default "≥") — non-fatal.
    if (condSymbol && nCount >= 1) await selectNotifCombo(0, condSymbol, 'Condition').catch(() => {});

    // 4. Unit Field dropdown (index 1) — select "CPU Usage" — non-fatal.
    if (nUnit && nCount >= 2) await selectNotifCombo(1, nUnit, 'Unit Field').catch(() => {});

    // Clean up combobox markers
    await this.page.evaluate(() =>
      document.querySelectorAll('[data-xmt-notifcombo]').forEach(e => e.removeAttribute('data-xmt-notifcombo'))
    ).catch(() => {});

    // 5. Click SAVE. If a "name already exists" error shows, bump the name +1
    //    and re-save (retry up to 4 times).
    let currentName = nName;
    for (let attempt = 0; attempt < 4; attempt++) {
      const saveBtn = this.page.locator('button:has-text("SAVE"), button:has-text("Save")').first();
      let clickedSave = false;
      const start = Date.now();
      while (Date.now() - start < 15000) {
        const visible = await saveBtn.isVisible().catch(() => false);
        const enabled = visible ? await saveBtn.isEnabled().catch(() => false) : false;
        if (visible && enabled) {
          await saveBtn.scrollIntoViewIfNeeded().catch(() => {});
          await saveBtn.click({ force: true }).catch(() => {});
          clickedSave = true;
          await this.waitDomSettled(300, 800);
          break;
        }
        await this.waitDomSettled(300, 1000);
      }
      if (!clickedSave) { this.log('  ⚠ Notification SAVE button not ready'); return; }

      if (!(await this.hasDuplicateNameError())) {
        this.log('  ✓ Clicked SAVE — notification added');
        return;
      }

      // Duplicate → regenerate the name with a NEW RANDOM NUMBER and refill.
      currentName = this.uniqueName(this.streamCfg.notificationName || '', 40, true);
      this.log(`  ⚠ Notification name exists — retrying as "${currentName}"`);
      const nameInput = await this.panelTextInput(0);
      if (nameInput) {
        await this.setInputValue(nameInput, currentName);
        await nameInput.evaluate(el => el.removeAttribute('data-xmt-panel-input')).catch(() => {});
      }
      await this.waitDomSettled(300, 800);
    }
    this.log('  ⚠ Notification could not be saved after duplicate retries');
  }

  /**
   * Configure METERING inside the Metering dialog. Clicks the add/create/enable
   * control. (Metering details come from the sheet once the form is confirmed.)
   */
  protected async createStreamMetering(): Promise<void> {
    // Metering component names must be globally unique on the server. Previous
    // test runs already created "CPU Usage metering", "...1".."...4", so a plain
    // +1 retry collides every time. Use a per-run unique suffix (maxlength=30).
    const mName = this.uniqueName(this.streamCfg.meteringName || '', 30);
    const mType = this.streamCfg.meteringType || 'Bill & Notify';
    const mCharge = this.streamCfg.meteringChargeModel || 'Volume';
    const invoiceName = this.streamCfg.invoiceDisplayName || mName;

    // Parse slabs from the Start/Price strings:
    //   Start: "1-10 , 10-20 , 20-30 ,50 - infinite"
    //   Price: "slab 1 = 10 ,slab 2 = 5 , slab 3 = 3 , after all 2"
    const slabs = this.parseMeteringSlabs(this.streamCfg.meteringStart || '', this.streamCfg.meteringPrice || '');

    this.log(`  Configuring metering — name:"${mName}" type:"${mType}" charge:"${mCharge}" slabs:${slabs.length}`);
    await this.waitDomSettled(300, 800);

    // 0. The Metering "Configure" opens a "Metering Components" page with a
    //    quantization-rule row and a "REVIEW & SETUP" button. Click it to open
    //    the actual metering form (NAME / TYPE / CHARGE MODEL / slabs).
    const reviewBtn = this.page.locator(
      'button:has-text("REVIEW & SETUP"), button:has-text("Review & Setup"), button:has-text("Review and Setup")'
    ).first();
    // DIAGNOSTIC: dump state BEFORE clicking REVIEW & SETUP.
    const before = await this.page.evaluate(() => ({
      reviewBtns: Array.from(document.querySelectorAll('button')).filter(b => /review\s*&?\s*setup/i.test(b.textContent || '')).length,
      snippet: document.body.innerText.replace(/\s+/g, ' ').slice(0, 200),
    })).catch(() => ({ reviewBtns: 0, snippet: '' }));
    this.log(`  [before REVIEW] reviewBtns=${before.reviewBtns} | "${before.snippet}"`);

    if (await reviewBtn.isVisible().catch(() => false)) {
      await reviewBtn.scrollIntoViewIfNeeded().catch(() => {});
      await reviewBtn.click({ force: true }).catch(() => {});
      await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await this.waitDomSettled(300, 800);
      this.log('  ✓ Clicked REVIEW & SETUP');

      // DIAGNOSTIC: dump state AFTER the click to see where we landed.
      const after = await this.page.evaluate(() => ({
        hasNameInput: !!document.querySelector('input[maxlength="30"]'),
        snippet: document.body.innerText.replace(/\s+/g, ' ').slice(0, 220),
      })).catch(() => ({ hasNameInput: false, snippet: '' }));
      this.log(`  [after REVIEW] nameInput=${after.hasNameInput} | "${after.snippet}"`);
    } else {
      this.log('  (no REVIEW & SETUP button — may already be on the metering form)');
    }

    // WAIT for the metering FORM to render. The form is identified by its NAME
    // input (required, maxlength=30), TYPE/CHARGE MODEL radios, or the slab
    // table (INVOICE DISPLAY NAME / CHARGE MODEL). Keep re-clicking REVIEW &
    // SETUP while the list page is still showing.
    let formReady = false;
    for (let i = 0; i < 15; i++) {
      const state = await this.page.evaluate(() => {
        const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const b = document.body.innerText.toLowerCase();
        // Form is open only when CHARGE MODEL / INVOICE DISPLAY NAME is present
        // (maxlength=30 alone matches the stream-name input, so don't use it).
        const hasFormText = b.includes('charge model') || b.includes('invoice display name');

        // Also confirm the metering NAME field exists INSIDE the form container.
        let hasNameField = false;
        if (hasFormText) {
          const marker = Array.from(document.querySelectorAll('div, p, span, legend, fieldset'))
            .find(e => {
              const t = norm(e.textContent || '');
              return t.includes('charge model') || t.includes('invoice display name');
            }) as HTMLElement | undefined;
          if (marker) {
            let el: HTMLElement | null = marker;
            for (let i = 0; i < 8 && el; i++) {
              if (el.querySelector('input[maxlength="30"]')) { hasNameField = true; break; }
              el = el.parentElement;
            }
          }
        }

        const onForm = hasFormText && hasNameField;
        const onList = (b.includes('review & setup') || b.includes('review and setup')) && !onForm;
        return { onForm, onList };
      }).catch(() => ({ onForm: false, onList: false }));

      if (state.onForm) { formReady = true; break; }

      if (state.onList) {
        const rb = this.page.locator('button:has-text("REVIEW & SETUP"), button:has-text("Review & Setup")').first();
        if (await rb.isVisible().catch(() => false)) {
          await rb.click({ force: true }).catch(() => {});
          this.log('  (re-clicking REVIEW & SETUP)');
        }
      }
      await this.waitDomSettled(300, 1500);
    }
    if (!formReady) {
      this.log('  ⚠ Metering form not detected — will still try the maxlength=30 NAME input if present');
    } else {
      this.log('  ✓ Metering form rendered');
    }

    // Hard guard: the metering FORM must be open AND its NAME field (maxlength=
    // 30 inside the form) must be present. The stream-name input is ALSO
    // maxlength=30, so we require the NAME field to sit inside the CHARGE MODEL
    // / INVOICE DISPLAY NAME form container.
    const onMeteringForm = await this.page.evaluate(() => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const b = document.body.innerText.toLowerCase();
      if (!(b.includes('charge model') || b.includes('invoice display name'))) return false;
      const marker = Array.from(document.querySelectorAll('div, p, span, legend, fieldset'))
        .find(e => {
          const t = norm(e.textContent || '');
          return t.includes('charge model') || t.includes('invoice display name');
        }) as HTMLElement | undefined;
      if (!marker) return false;
      let el: HTMLElement | null = marker;
      for (let i = 0; i < 8 && el; i++) {
        if (el.querySelector('input[maxlength="30"]')) return true;
        el = el.parentElement;
      }
      return false;
    }).catch(() => false);
    if (!onMeteringForm) {
      this.log('  ⚠ Metering form / NAME field not ready — aborting metering fill');
      return;
    }
    this.log('  ✓ Metering NAME field present inside Review & Setup form');

    // 1. NAME — the metering component NAME input INSIDE the form (maxlength=30
    //    / id _r_3fa_), EXCLUDING the stream-table "Stream Name" input.
    if (mName) {
      // The metering NAME input is maxlength=30 BUT so is the stream-table
      // "Stream Name" input — so we must target the one INSIDE the metering
      // FORM (anchored on "charge model"/"invoice display name"/"metering
      // component"), excluding any stream-table row input.
      const marked = await this.page.evaluate(() => {
        const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();

        // Find the metering form container (ancestor that holds CHARGE MODEL /
        // INVOICE DISPLAY NAME and the NAME input).
        const marker = Array.from(document.querySelectorAll('div, p, span, legend, fieldset'))
          .find(e => {
            const t = norm(e.textContent || '');
            return t.includes('charge model') || t.includes('invoice display name');
          }) as HTMLElement | undefined;

        let form: HTMLElement | Document = document;
        if (marker) {
          let el: HTMLElement | null = marker;
          for (let i = 0; i < 8 && el; i++) {
            if (el.querySelector('input[maxlength="30"]')) { form = el; break; }
            el = el.parentElement;
          }
        }

        const inStreamRow = (el: HTMLElement) => {
          let p: HTMLElement | null = el;
          for (let k = 0; k < 6 && p; k++) {
            if (p.matches('tr, [role="row"]')) {
              // The stream table row has a Frequency dropdown + Configure/Manage.
              const t = norm(p.textContent || '');
              if (t.includes('configure') || t.includes('manage') || t.includes(' na ')
                || p.querySelector('input[placeholder*="stream name" i]')) return true;
            }
            p = p.parentElement;
          }
          return false;
        };

        // The NAME input inside the metering form, not in a stream row.
        const candidates = Array.from((form as ParentNode).querySelectorAll('input[maxlength="30"]')) as HTMLInputElement[];
        const target = candidates.find(i =>
          (i as HTMLElement).offsetWidth > 0 && !i.disabled && !inStreamRow(i));
        if (!target) return false;
        document.querySelectorAll('[data-xmt-metername]').forEach(e => e.removeAttribute('data-xmt-metername'));
        target.setAttribute('data-xmt-metername', 'true');
        return true;
      }).catch(() => false);

      if (!marked) {
        this.log('  ⚠ Metering NAME input not found inside the form — aborting metering fill');
        return;
      }
      const nameInput = this.page.locator('[data-xmt-metername="true"]').first();
      await nameInput.scrollIntoViewIfNeeded().catch(() => {});
      await nameInput.click({ force: true }).catch(() => {});
      await nameInput.fill('').catch(() => {});
      await nameInput.pressSequentially(mName.slice(0, 30), { delay: 40 }).catch(async () => {
        await nameInput.fill(mName.slice(0, 30)).catch(() => {});
      });
      await nameInput.evaluate((el) => {
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.removeAttribute('data-xmt-metername');
      }).catch(() => {});
      await this.waitDomSettled(200, 500);
      this.log(`  ✓ Metering Name = "${mName}"`);
    }

    // 2. TYPE radio (Bill & Notify / Bill)
    await this.selectRadioByLabel(mType);

    // 3. CHARGE MODEL radio (Volume / Definite Volume / Fixed Volume / Overage / Per Unit)
    await this.selectRadioByLabel(mCharge);

    // 4. Slab rows: fill START / END / PRICE / INVOICE DISPLAY NAME. Click the
    //    green "+" (aria-label="Add slab") to add a new row for each extra slab.
    for (let i = 0; i < slabs.length; i++) {
      const s = slabs[i];
      this.log(`    Slab ${i + 1}: start="${s.start}" end="${s.end}" price="${s.price}"`);
      await this.fillMeteringSlabRow(i, s.start, s.end, s.price, invoiceName);

      // Add a new slab row for the next slab (except after the last one).
      if (i < slabs.length - 1) {
        const addSlab = this.page.locator('button[aria-label="Add slab"], button[aria-label*="slab" i]').first();
        if (await addSlab.isVisible().catch(() => false)) {
          await addSlab.click({ force: true }).catch(() => {});
          await this.waitDomSettled(200, 500);
        } else {
          this.log('    ⚠ "Add slab" button not found — stopping slab loop');
          break;
        }
      }
    }

    // VERIFY the metering NAME and at least one slab PRICE were actually
    // entered BEFORE finishing/closing. If not filled, do NOT click Setup (and
    // the caller will not close the drawer) — so the data isn't lost.
    const verify = await this.page.evaluate((wantName) => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();

      // Locate the metering FORM (anchored on CHARGE MODEL / INVOICE DISPLAY NAME).
      const marker = Array.from(document.querySelectorAll('div, p, span, legend, fieldset'))
        .find(e => {
          const t = norm(e.textContent || '');
          return t.includes('charge model') || t.includes('invoice display name');
        }) as HTMLElement | undefined;
      let form: HTMLElement | Document = document;
      if (marker) {
        let el: HTMLElement | null = marker;
        for (let i = 0; i < 8 && el; i++) {
          if (el.querySelector('input[maxlength="30"]')) { form = el; break; }
          el = el.parentElement;
        }
      }

      const inStreamRow = (el: HTMLElement) => {
        let p: HTMLElement | null = el;
        for (let k = 0; k < 6 && p; k++) {
          if (p.matches('tr, [role="row"]') && p.querySelector('input[placeholder*="stream name" i]')) return true;
          p = p.parentElement;
        }
        return false;
      };

      // NAME input inside the form (not a stream row).
      const nameInput = Array.from((form as ParentNode).querySelectorAll('input[maxlength="30"]'))
        .find(i => !inStreamRow(i as HTMLElement)) as HTMLInputElement | undefined;
      const nameOk = !!nameInput && norm(nameInput.value) === norm(wantName) && nameInput.value.length > 0;

      // Slab PRICE values inside the form. The PRICE column defaults to "0.00";
      // a filled slab has a numeric price > 0 OR a START value. Count filled slabs.
      const formInputs = Array.from((form as ParentNode).querySelectorAll('input'))
        .filter(i => (i as HTMLElement).offsetWidth > 0 && !inStreamRow(i as HTMLElement)) as HTMLInputElement[];
      const numericVals = formInputs.map(i => (i.value || '').trim())
        .filter(v => /^\d+(\.\d+)?$/.test(v));
      const nonZero = numericVals.filter(v => parseFloat(v) > 0);
      const slabsOk = nonZero.length > 0; // at least one filled (non-zero) slab value

      return { nameOk, nameVal: nameInput?.value || '', slabsOk, numericCount: numericVals.length, nonZeroCount: nonZero.length };
    }, mName).catch(() => ({ nameOk: false, nameVal: '', slabsOk: false, numericCount: 0, nonZeroCount: 0 }));

    this.meteringFilled = verify.nameOk && verify.slabsOk;
    this.log(`  Metering verify — name:"${verify.nameVal}" nameOk:${verify.nameOk} slabsOk:${verify.slabsOk} (numeric:${verify.numericCount}, nonZero:${verify.nonZeroCount})`);

    if (!this.meteringFilled) {
      this.log('  ⚠ Metering NAME/slab not filled — NOT clicking Setup / NOT closing (data would be lost)');
      return;
    }

    // 5. Click "Setup Metering Component". If a "name already exists" error
    //    appears, bump the metering NAME +1 and retry (up to 4 times).
    let currentName = mName;
    for (let attempt = 0; attempt < 4; attempt++) {
      const setupBtn = this.page.locator(
        'button:has-text("Setup Metering Component"), button:has-text("SETUP METERING COMPONENT")'
      ).first();
      if (!(await setupBtn.isVisible().catch(() => false))) {
        this.log('  ⚠ Setup Metering Component button not found');
        return;
      }
      await setupBtn.scrollIntoViewIfNeeded().catch(() => {});
      await setupBtn.click({ force: true }).catch(() => {});
      await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await this.waitDomSettled(300, 800);

      // SUCCESS if the metering drawer closed OR this column now shows "Manage".
      const meteringClosed = await this.page.evaluate(() => {
        const b = (document.body.innerText || '').toLowerCase();
        // Drawer heading gone ⇒ setup succeeded and drawer closed.
        return !/metering component|charge model|invoice display name|review & setup/i.test(b);
      }).catch(() => false);

      // Only treat as duplicate if there's an ACTUAL duplicate error near the
      // metering name (red helper text / explicit phrase in the OPEN drawer),
      // NOT any "exists" word elsewhere on the page.
      const duplicate = !meteringClosed && await this.isMeteringDuplicateError();

      if (meteringClosed || !duplicate) {
        this.log('  ✓ Clicked Setup Metering Component');
        this.log('  ✓ Metering configured');
        return;
      }

      // Duplicate metering name → regenerate with a NEW RANDOM NUMBER and refill.
      currentName = this.uniqueName(this.streamCfg.meteringName || '', 30, true);
      this.log(`  ⚠ Metering name exists — retrying as "${currentName}"`);
      const nameInput = this.page.locator('input[maxlength="30"]').first();
      // Re-scope: fill the form's NAME input (maxlength=30 inside the form).
      const marked = await this.page.evaluate(() => {
        const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const marker = Array.from(document.querySelectorAll('div, p, span, legend, fieldset'))
          .find(e => { const t = norm(e.textContent || ''); return t.includes('charge model') || t.includes('invoice display name'); }) as HTMLElement | undefined;
        let form: HTMLElement | Document = document;
        if (marker) { let el: HTMLElement | null = marker; for (let i = 0; i < 8 && el; i++) { if (el.querySelector('input[maxlength="30"]')) { form = el; break; } el = el.parentElement; } }
        const inStreamRow = (el: HTMLElement) => { let p: HTMLElement | null = el; for (let k = 0; k < 6 && p; k++) { if (p.matches('tr, [role="row"]') && p.querySelector('input[placeholder*="stream name" i]')) return true; p = p.parentElement; } return false; };
        const target = Array.from((form as ParentNode).querySelectorAll('input[maxlength="30"]')).find(i => !inStreamRow(i as HTMLElement)) as HTMLInputElement | undefined;
        if (!target) return false;
        document.querySelectorAll('[data-xmt-metername]').forEach(e => e.removeAttribute('data-xmt-metername'));
        target.setAttribute('data-xmt-metername', 'true');
        return true;
      }).catch(() => false);
      if (marked) {
        const t = this.page.locator('[data-xmt-metername="true"]').first();
        await this.setInputValue(t, currentName.slice(0, 30));
        await t.evaluate(el => el.removeAttribute('data-xmt-metername')).catch(() => {});
      } else {
        await this.setInputValue(nameInput, currentName.slice(0, 30)).catch(() => {});
      }
      await this.waitDomSettled(300, 800);
    }
    this.log('  ⚠ Metering could not be set up after duplicate retries');
  }

  /**
   * Detect a REAL duplicate-name error in the OPEN metering drawer only. Looks
   * for an explicit duplicate phrase combined with the metering drawer still
   * being open, or MUI error helper text near the name input. Avoids false
   * positives from unrelated "exists" text elsewhere on the page.
   */
  protected async isMeteringDuplicateError(): Promise<boolean> {
    await this.waitDomSettled(200, 500);
    const info = await this.page.evaluate(() => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const drawerOpen = /metering component|charge model|invoice display name|review & setup/i
        .test(document.body.innerText || '');
      if (!drawerOpen) return { dup: false, reason: 'drawer-closed(success)' };

      const phrases = ['already exists', 'already exist', 'already taken', 'duplicate',
        'name exists', 'must be unique', 'already in use', 'name is taken'];
      const body = norm(document.body.innerText || '');
      const matched = phrases.find(p => body.includes(p)) || '';

      const errHelpers = Array.from(document.querySelectorAll('.Mui-error, .MuiFormHelperText-root.Mui-error'))
        .filter(e => (e as HTMLElement).offsetWidth > 0 && (e.textContent || '').trim().length > 0)
        .map(e => (e.textContent || '').trim().slice(0, 40));

      const dup = !!matched || errHelpers.length > 0;
      return { dup, reason: matched ? `phrase:"${matched}"` : (errHelpers.length ? `helper:"${errHelpers[0]}"` : 'drawer-open-no-error') };
    }).catch(() => ({ dup: false, reason: 'error' }));
    this.log(`    metering dup-check: dup=${info.dup} (${info.reason})`);
    // IMPORTANT: if the drawer is still open but there's NO explicit duplicate
    // error, the Setup click simply hasn't settled — that is NOT a duplicate.
    return info.dup;
  }

  /**
   * Parse the sheet's Start + Price strings into slab objects.
   *   Start: "1-10 , 10-20 , 20-30 ,50 - infinite"
   *   Price: "slab 1 = 10 ,slab 2 = 5 , slab 3 = 3 , after all 2"
   * Returns [{start:'1', end:'10', price:'10'}, ... {start:'50', end:'', price:'2'}]
   * (End blank = infinite.)
   */
  protected parseMeteringSlabs(startStr: string, priceStr: string): { start: string; end: string; price: string }[] {
    // Split ranges on commas
    const ranges = startStr.split(',').map(s => s.trim()).filter(Boolean);

    // Extract numeric prices in order (any number after "=" or standalone).
    const priceTokens = priceStr.split(',').map(s => s.trim()).filter(Boolean);
    const prices = priceTokens.map(tok => {
      const m = tok.match(/(\d+(?:\.\d+)?)\s*$/); // last number in the token
      return m ? m[1] : '';
    });

    const slabs: { start: string; end: string; price: string }[] = [];
    for (let i = 0; i < ranges.length; i++) {
      const r = ranges[i];
      // "1-10", "50 - infinite"
      const parts = r.split('-').map(p => p.trim());
      const start = (parts[0] || '').replace(/[^\d.]/g, '');
      let end = (parts[1] || '').trim();
      end = /infinite|inf|∞/i.test(end) ? '' : end.replace(/[^\d.]/g, ''); // blank = infinite
      slabs.push({ start, end, price: prices[i] ?? '' });
    }
    return slabs;
  }

  /** Fill a metering slab row (by row index) with start/end/price/invoice name. */
  protected async fillMeteringSlabRow(rowIndex: number, start: string, end: string, price: string, invoiceName: string): Promise<void> {
    // The slab table has headers START | END | PRICE | INVOICE DISPLAY NAME |
    // ACTIONS. We anchor on that header row, then take the rowIndex-th data row
    // of inputs UNDER it — so we NEVER touch the metering NAME field (which is
    // above the slab table and is also maxlength=30) or the stream-name input.
    const marked = await this.page.evaluate((idx) => {
      const norm = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();

      // Find the slab-table header cells to locate the table container.
      const headerCells = Array.from(document.querySelectorAll('th, td, div, span'))
        .filter(e => e.children.length === 0 && ['start', 'end', 'price', 'invoice display name'].includes(norm(e.textContent || '')));
      // Identify the common table container that holds the slab inputs.
      // Walk up from a "PRICE" header to a container that also holds inputs.
      const priceHeader = headerCells.find(e => norm(e.textContent || '') === 'price');
      let table: HTMLElement | null = priceHeader as HTMLElement | null;
      for (let i = 0; i < 8 && table; i++) {
        if (table.querySelectorAll('input').length >= 3) break;
        table = table.parentElement;
      }
      if (!table) return 'no-table';

      // Collect slab-row inputs within the table (exclude the metering NAME
      // maxlength=30 input and any stream-name input).
      const inputs = Array.from(table.querySelectorAll('input'))
        .filter(i => {
          const el = i as HTMLInputElement;
          const ph = (el.getAttribute('placeholder') || '').toLowerCase();
          return (el as HTMLElement).offsetWidth > 0 && !el.disabled
            && el.getAttribute('maxlength') !== '30'
            && !ph.includes('stream name') && !ph.includes('search');
        }) as HTMLInputElement[];

      const base = idx * 4;
      if (base >= inputs.length) return 'row-out-of-range';
      const mark = (el: HTMLInputElement | undefined, attr: string) => {
        if (!el) return;
        document.querySelectorAll(`[${attr}]`).forEach(e => e.removeAttribute(attr));
        el.setAttribute(attr, 'true');
      };
      mark(inputs[base + 0], 'data-slab-start');
      mark(inputs[base + 1], 'data-slab-end');
      mark(inputs[base + 2], 'data-slab-price');
      mark(inputs[base + 3], 'data-slab-invoice');
      return 'ok';
    }, rowIndex).catch(() => 'error');

    if (marked !== 'ok') {
      this.log(`    ⚠ Slab row ${rowIndex} inputs not found (${marked})`);
      return;
    }

    // Fill START, END (blank for infinite), PRICE, INVOICE DISPLAY NAME.
    if (start) await this.setInputValue(this.page.locator('[data-slab-start="true"]').first(), start);
    if (end) await this.setInputValue(this.page.locator('[data-slab-end="true"]').first(), end);
    if (price) await this.setInputValue(this.page.locator('[data-slab-price="true"]').first(), price);
    if (invoiceName) await this.setInputValue(this.page.locator('[data-slab-invoice="true"]').first(), invoiceName);

    await this.page.evaluate(() => {
      ['data-slab-start', 'data-slab-end', 'data-slab-price', 'data-slab-invoice']
        .forEach(a => document.querySelectorAll(`[${a}]`).forEach(e => e.removeAttribute(a)));
    }).catch(() => {});
    this.log(`    ✓ Slab ${rowIndex + 1} filled (start=${start}, end=${end || '∞'}, price=${price})`);
  }

  /**
   * Configure MONITORING inside the Monitoring dialog. Clicks the add/create/
   * activate control. (Monitoring details come from the sheet once confirmed.)
   */
  protected async createStreamMonitoring(): Promise<void> {
    const scriptFile = this.streamCfg.monitoringScript || '';
    this.log(`  Configuring stream monitoring — script:"${scriptFile}"`);
    await this.waitDomSettled(300, 800);

    // 1. Upload the monitoring script via the hidden file input (the "Browse"
    //    button triggers it). Resolve the file name to a path in test-data.
    //    IMPORTANT: scope to the LAST file input (the monitoring drawer's one),
    //    not the first on the page (which may belong to another panel).
    const resolved = this.resolveScriptFilePath(scriptFile);
    if (resolved) {
      // The monitoring form's ADD button only enables when React's file-change
      // handler fires. Setting the hidden input directly attaches the file
      // (files=1) but may NOT trigger React's onChange, so ADD stays disabled.
      // PREFER the real file chooser via the "Browse" button — that fires the
      // native change event React listens to.
      const browse = this.page.locator(
        'button:has-text("Browse"), button:has-text("BROWSE"), label:has-text("Browse")'
      ).first();

      let usedChooser = false;
      if (await browse.isVisible().catch(() => false)) {
        const [chooser] = await Promise.all([
          this.page.waitForEvent('filechooser', { timeout: 10000 }).catch(() => null),
          browse.click({ force: true }),
        ]);
        if (chooser) {
          await chooser.setFiles(resolved).catch(() => {});
          usedChooser = true;
          this.log('  Monitoring file set via Browse file chooser');
        }
      }

      // Fallback: set the hidden input directly + dispatch a proper change event
      // with the files, so React updates even without the chooser.
      if (!usedChooser) {
        const allInputs = this.page.locator('input[type="file"]');
        const inputCount = await allInputs.count().catch(() => 0);
        let targetInput = inputCount > 0 ? allInputs.nth(inputCount - 1) : allInputs.first();
        for (let i = 0; i < inputCount; i++) {
          const accept = (await allInputs.nth(i).getAttribute('accept').catch(() => '')) ?? '';
          if (accept.toLowerCase().includes('zip')) { targetInput = allInputs.nth(i); break; }
        }
        await targetInput.setInputFiles(resolved).catch(() => {});
        await targetInput.evaluate((el) => {
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }).catch(() => {});
        this.log('  Monitoring file set via hidden input (chooser not available)');
      }

      await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await this.waitDomSettled(300, 800);
      this.log(`  ✓ Monitoring script uploaded: ${resolved.split(/[\\/]/).pop()}`);
    } else {
      this.log(`  ⚠ Monitoring script "${scriptFile}" not found in test-data`);
    }

    // DIAGNOSTIC: screenshot + full button/field dump of the monitoring drawer
    // so we can see what ADD is waiting on.
    await this.page.screenshot({ path: 'reports/screenshots/monitoring-drawer.png', fullPage: true }).catch(() => {});
    const btnDump = await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
      return Array.from(document.querySelectorAll('button'))
        .filter(b => (b as HTMLElement).offsetWidth > 0)
        .map(b => `btn "${n(b.textContent || '').slice(0, 24)}" disabled=${(b as HTMLButtonElement).disabled}`)
        .filter(s => /monitoring|add|upload|save|browse|submit/i.test(s));
    }).catch(() => [] as string[]);
    this.log('  ── MONITORING BUTTONS ──');
    btnDump.forEach(l => this.log('    ' + l));

    // 2. Wait for "Add Monitoring" to become ENABLED (disabled until uploaded),
    //    then click it.
    const addBtn = this.page.locator('button:has-text("Add Monitoring")').first();
    const start = Date.now();
    while (Date.now() - start < 30000) {
      const visible = await addBtn.isVisible().catch(() => false);
      const enabled = visible ? await addBtn.isEnabled().catch(() => false) : false;
      if (visible && enabled) {
        await addBtn.scrollIntoViewIfNeeded().catch(() => {});
        await addBtn.click({ force: true });
        await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
        await this.waitDomSettled(300, 800);
        this.log('  ✓ Clicked Add Monitoring');
        return;
      }
      if (visible && !enabled) this.log('  Add Monitoring disabled — waiting for upload to register');
      await this.waitDomSettled(400, 2000);
    }
    this.log('  ⚠ Add Monitoring never became enabled');

    // DIAGNOSTIC: dump the monitoring drawer's fields + the filename shown, so
    // we can see what ADD is waiting on (e.g. a required name, or the upload
    // didn't attach).
    const dump = await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
      const inputs = Array.from(document.querySelectorAll('input'))
        .filter(i => (i as HTMLElement).offsetWidth > 0 || i.type === 'file')
        .map(i => `in[type=${i.type}] ph="${i.getAttribute('placeholder') || ''}" val="${(i as HTMLInputElement).value.slice(0, 24)}" files=${(i as HTMLInputElement).files?.length || 0}`);
      const showsZip = /\.zip\b/i.test(document.body.innerText || '');
      const addBtn = Array.from(document.querySelectorAll('button')).find(b => /add monitoring/i.test(b.textContent || ''));
      return { inputs, showsZip, addDisabled: addBtn ? (addBtn as HTMLButtonElement).disabled : 'no-btn' };
    }).catch(() => ({ inputs: [], showsZip: false, addDisabled: 'err' }));
    this.log(`    monitoring showsZip=${dump.showsZip} addDisabled=${dump.addDisabled}`);
    dump.inputs.forEach(l => this.log('    ' + l));
  }

  /**
   * Fill the Stream Name field. The input may not use the exact "Stream Name"
   * placeholder, so we try several strategies:
   *   1. placeholder contains "stream"
   *   2. the first visible text input inside the stream table row
   *   3. the first visible, enabled, empty text input on the page that is NOT
   *      the global search box
   * A diagnostic dump of candidate inputs is logged if nothing matches.
   */
  protected async fillStreamName(name: string): Promise<void> {
    // Try by placeholder first
    const byPlaceholder = this.page.locator(
      'input[placeholder*="stream" i], input[placeholder="Stream Name"], #_r_a3_'
    ).first();
    if (await byPlaceholder.isVisible().catch(() => false)) {
      await byPlaceholder.scrollIntoViewIfNeeded().catch(() => {});
      await this.reactFill(byPlaceholder, name);
      this.log(`  ✓ Stream Name = "${name}" (placeholder/id)`);
      return;
    }

    // 2. First text input inside a table row (not search)
    const marked = await this.page.evaluate(() => {
      const isSearch = (el: HTMLInputElement) => {
        const ph = (el.getAttribute('placeholder') || '').toLowerCase();
        return (el.getAttribute('type') || '') === 'search' || ph.includes('search');
      };
      const visible = (el: HTMLElement) => el.offsetWidth > 0 && el.offsetHeight > 0;
      const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
      for (const row of rows) {
        const inp = row.querySelector('input[type="text"], input:not([type])') as HTMLInputElement | null;
        if (inp && visible(inp) && !inp.disabled && !isSearch(inp)) {
          document.querySelectorAll('[data-xmt-streamname]').forEach(e => e.removeAttribute('data-xmt-streamname'));
          inp.setAttribute('data-xmt-streamname', 'true');
          return true;
        }
      }
      return false;
    }).catch(() => false);

    if (marked) {
      const target = this.page.locator('[data-xmt-streamname="true"]').first();
      await this.reactFill(target, name);
      await target.evaluate(el => el.removeAttribute('data-xmt-streamname')).catch(() => {});
      this.log(`  ✓ Stream Name = "${name}" (row input)`);
      return;
    }

    const dump = await this.page.evaluate(() =>
      Array.from(document.querySelectorAll('input'))
        .filter(i => (i as HTMLElement).offsetWidth > 0)
        .map(i => ({ placeholder: i.getAttribute('placeholder') || '', type: i.getAttribute('type') || '' }))
    ).catch(() => []);
    this.log(`  ⚠ Stream Name input not found. Visible inputs: ${JSON.stringify(dump)}`);
  }

  /**
   * Select the stream type tab/button (KB Stream / Custom Stream / AI Stream).
   * Finds the exact-text element and clicks its nearest clickable ancestor.
   */
  /**
   * Dismiss the stream-type modal and/or a duplicate-name error so a retry can
   * start from a clean state. Clicks Cancel/Close if present, else Escape.
   */
  protected async dismissStreamTypeModal(): Promise<void> {
    const cancel = this.page.locator(
      '.MuiDialog-root button:has-text("Cancel"), .MuiModal-root button:has-text("Cancel"), ' +
      'button[aria-label="close"], button[aria-label="Close"]'
    ).first();
    if (await cancel.isVisible().catch(() => false)) {
      await cancel.click({ force: true }).catch(() => {});
    } else {
      await this.page.keyboard.press('Escape').catch(() => {});
    }
    await this.waitDomSettled(300, 800);
  }

  protected async selectStreamType(streamType: string): Promise<void> {
    this.log(`  Selecting stream type "${streamType}"`);
    // A MUI modal opens after "+" — wait for the dialog/backdrop to render.
    await this.waitDomSettled(300, 800);

    const marked = await this.page.evaluate((wantedRaw) => {
      const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

      // Map sheet values to the EXACT option title shown in the modal.
      // Modal options (from the <p class="MuiTypography-body2"> title):
      //   "Custom"      → upload a custom monitoring script
      //   "Custom API"  → SaaS Link API
      //   "KB"          → predefined monitoring stream from the library
      // NOTE: "Custom" is a prefix of "Custom API", so we MUST match EXACTLY.
      let w = norm(wantedRaw);
      if (w === 'custom stream') w = 'custom';
      else if (w === 'kb stream') w = 'kb';
      else if (w === 'custom api' || w === 'api') w = 'custom api';
      else if (w === 'ai' || w === 'ai stream') w = 'kb'; // AI image uses KB label in some builds; prefer explicit

      // The option title lives in <p class="MuiTypography-body2">. Find the <p>
      // whose EXACT trimmed text equals the wanted label.
      const titles = Array.from(document.querySelectorAll('p.MuiTypography-body2, p'));
      const titleEl = titles.find(p => norm(p.textContent || '') === w) as HTMLElement | undefined;
      if (!titleEl) return false;

      // Click target = the option CARD: walk up to the clickable MuiBox ancestor.
      let el: HTMLElement | null = titleEl;
      let target: HTMLElement = titleEl;
      for (let i = 0; i < 5 && el; i++) {
        const style = getComputedStyle(el);
        const cls = (el.className || '').toString();
        if (style.cursor === 'pointer' || /MuiBox-root/.test(cls)) {
          target = el;
          if (style.cursor === 'pointer') break; // prefer the pointer element
        }
        el = el.parentElement;
      }
      document.querySelectorAll('[data-xmt-streamtype]').forEach(e => e.removeAttribute('data-xmt-streamtype'));
      target.setAttribute('data-xmt-streamtype', 'true');
      return true;
    }, streamType).catch(() => false);

    if (!marked) {
      this.log(`  ⚠ Stream type "${streamType}" not found`);
      return;
    }

    const tab = this.page.locator('[data-xmt-streamtype="true"]').first();
    await tab.scrollIntoViewIfNeeded().catch(() => {});
    await tab.click({ force: true }).catch(() => {});
    await tab.evaluate(el => el.removeAttribute('data-xmt-streamtype')).catch(() => {});
    await this.page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    await this.waitDomSettled(300, 800);
    this.log(`  ✓ Stream type "${streamType}" selected`);
  }

  /** Select the Frequency value from the Stream row dropdown. */
  protected async selectStreamFrequency(freq: string): Promise<void> {
    this.log(`  Selecting frequency "${freq}"`);

    // Scope the dropdown to the stream table ROW so we don't grab an unrelated
    // MuiSelect elsewhere on the page (which could close the panel on click).
    const rowDropdown = this.page.locator(
      'tr:has(input) div.MuiSelect-select, [role="row"]:has(input) div.MuiSelect-select, ' +
      'tr:has(input) [class*="MuiSelect-select"]'
    ).first();
    const dropdown = (await rowDropdown.isVisible().catch(() => false))
      ? rowDropdown
      : this.page.locator('div.MuiSelect-select, [class*="MuiSelect-select"]').first();

    if (!(await dropdown.isVisible().catch(() => false))) {
      this.log('  ⚠ Frequency dropdown not found');
      return;
    }
    await dropdown.scrollIntoViewIfNeeded().catch(() => {});
    await dropdown.click({ force: true }).catch(() => {});
    await this.waitDomSettled(200, 500);

    // Pick the option from the OPEN MUI menu (li[role="option"]). Match the
    // option text exactly, then by contains. Clicking a menu item must NOT
    // close the stream panel.
    const option = this.page.locator(
      `li[role="option"]:text-is("${freq}"), ` +
      `li[role="option"]:has-text("${freq}"), ` +
      `.MuiMenu-list li:has-text("${freq}")`
    ).first();

    if (await option.isVisible().catch(() => false)) {
      await option.click();
      await this.waitDomSettled(200, 500);
      this.log(`  ✓ Frequency "${freq}" selected`);
    } else {
      // Close the menu WITHOUT selecting (keeps the default, keeps panel open).
      await this.page.keyboard.press('Escape').catch(() => {});
      this.log(`  ⚠ Frequency option "${freq}" not found — kept default`);
    }
  }

  /**
   * Click the "+" add icon in the ACTIONS column of the Stream row.
   * The "+" is DISABLED until the Stream Name is entered, so we WAIT for it to
   * become enabled (up to 30s) before clicking.
   */
  protected async clickStreamAddAction(): Promise<void> {
    const addIcon = this.page.locator(
      'button[aria-label*="add"], button[aria-label*="Add"], ' +
      'td:last-child button, [role="gridcell"]:last-child button, ' +
      'button:has(svg[data-testid*="Add"]), button:has(svg[data-testid*="AddCircle"])'
    ).first();

    // Wait for the "+" to become visible AND enabled (enabled only after the
    // stream name is filled).
    const start = Date.now();
    while (Date.now() - start < 30000) {
      const visible = await addIcon.isVisible().catch(() => false);
      const enabled = visible ? await addIcon.isEnabled().catch(() => false) : false;
      if (visible && enabled) {
        await addIcon.scrollIntoViewIfNeeded().catch(() => {});
        await addIcon.click({ force: true });
        this.log('  ✓ Clicked "+" Actions to add stream');
        return;
      }
      if (visible && !enabled) this.log('  "+" present but disabled — waiting (needs stream name)');
      await this.waitDomSettled(400, 2000);
    }

    // Fallback: click the last ENABLED button in the stream table row via JS.
    const clicked = await this.page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('tr, [role="row"]'));
      for (const row of rows) {
        if (row.querySelector('input')) {
          const btns = Array.from(row.querySelectorAll('button')) as HTMLButtonElement[];
          const enabledBtn = btns.reverse().find(b => !b.disabled);
          if (enabledBtn) { enabledBtn.click(); return true; }
        }
      }
      return false;
    }).catch(() => false);
    this.log(`  "+" Actions clicked (fallback, enabled only): ${clicked}`);
  }
}
