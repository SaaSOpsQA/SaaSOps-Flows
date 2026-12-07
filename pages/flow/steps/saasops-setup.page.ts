import { Page } from '@playwright/test';
import { FlowPage } from '../flow.page';
import { FlowStepDef } from '../flow.types';

/**
 * SaasOpsSetupPage — Setup SaaSOps Service step: agent installation, activation.
 */
export class SaasOpsSetupPage extends FlowPage {
  // ─── Flow Diagram Node Actions ──────────────────────────────────────────────

  /**
   * Monitor SaaSOps agent installation after clicking "Activate SaaSOps Service".
   * - Polls every 5 seconds for up to 10 minutes
   * - If progress reaches 100% → proceeds
   * - If status shows "failed" → clicks Retry, then re-monitors
   * - Max 3 retry attempts before giving up
   */
  /**
   * Monitor agent installation. Returns TRUE only when it actually completed,
   * FALSE if it failed (after Retry attempts) or timed out. The caller MUST NOT
   * advance the flow when this returns false — the UI is still on Setup SaaSOps.
   */
  async waitForAgentInstallation(maxRetries: number = 3): Promise<boolean> {
    this.log('Monitoring agent installation...');

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      this.log(`Agent installation monitor — attempt ${attempt}/${maxRetries}`);
      const result = await this.pollInstallationStatus();

      if (result === 'completed') {
        this.log('✓ Agent installation completed (100%)');
        return true;
      }

      if (result === 'failed' && attempt < maxRetries) {
        this.log(`⚠ Setup SaaSOps failed (e.g. stuck/failed at 36% / PreflightNotMet) — clicking Retry (attempt ${attempt}/${maxRetries - 1})`);
        const clickedRetry = await this.clickSaasOpsRetry();
        if (clickedRetry) {
          // Re-run prerequisites may be needed; wait for the install to restart,
          // then loop back into pollInstallationStatus to monitor the new run.
          await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
          await this.waitDomSettled(300, 1000);
          this.log('  ✓ Retry clicked — re-monitoring installation');
        } else {
          this.log('⚠ Retry button not found/clickable — stopping retries');
          return false;
        }
      } else if (result === 'failed') {
        this.log('⚠ Agent installation FAILED after all Retry attempts — UI still on Setup SaaSOps');
        return false;
      } else if (result === 'timeout') {
        this.log('⚠ Agent installation did not confirm within the poll window');
        return false;
      }
    }
    return false;
  }

  /**
   * Click the "Retry" button shown when Setup SaaSOps installation fails
   * (e.g. stuck/failed at 36%, "PreflightNotMet"). Targets the exact-text Retry
   * button, waits for it to be clickable, and tries real/force/DOM clicks.
   * Returns true if the click fired.
   */
  protected async clickSaasOpsRetry(): Promise<boolean> {
    const retry = this.page.locator('button:text-is("Retry"), button:has-text("Retry")').first();
    const ready = await this.waitUntil(async () =>
      (await retry.isVisible().catch(() => false)) && (await retry.isEnabled().catch(() => false)),
      15000, 300);
    if (!ready) {
      // DOM fallback — click the Retry button directly in-page.
      const clicked = await this.page.evaluate(() => {
        const b = Array.from(document.querySelectorAll('button'))
          .find(x => /^retry$/i.test((x.textContent || '').trim()) && (x as HTMLElement).offsetWidth > 0);
        if (b) { (b as HTMLButtonElement).click(); return true; }
        return false;
      }).catch(() => false);
      return clicked;
    }
    await retry.scrollIntoViewIfNeeded().catch(() => {});
    if (await retry.click({ timeout: 4000 }).then(() => true).catch(() => false)) return true;
    if (await retry.click({ force: true, timeout: 4000 }).then(() => true).catch(() => false)) return true;
    return await this.page.evaluate(() => {
      const b = Array.from(document.querySelectorAll('button'))
        .find(x => /^retry$/i.test((x.textContent || '').trim()) && (x as HTMLElement).offsetWidth > 0);
      if (b) { (b as HTMLButtonElement).click(); return true; }
      return false;
    }).catch(() => false);
  }

  /**
   * Poll the agent installation status page.
   * Returns: 'completed' | 'failed' | 'timeout'
   */
  protected async pollInstallationStatus(): Promise<'completed' | 'failed' | 'timeout'> {
    const maxWaitMs = 10 * 60 * 1000; // 10 minutes
    const pollIntervalMs = 5000;       // 5 seconds
    const startTime = Date.now();

    while (Date.now() - startTime < maxWaitMs) {
      await this.waitDomSettled(500, pollIntervalMs);

      const status = await this.page.evaluate(() => {
        const rawBody = document.body.innerText;
        // The "Activate SaaSOps™ Service" CONFIRMATION popup lists prerequisite
        // checks containing "20% of free space in CPU" etc. Those percentages
        // are NOT install progress. If the confirmation popup is still showing
        // (Yes, Proceed button present), the install hasn't started — treat as
        // 0% and skip percentage parsing from that text.
        const confirmPopupOpen = Array.from(document.querySelectorAll('button'))
          .some(b => /yes,?\s*proceed/i.test((b.textContent || '').trim())
            && (b as HTMLElement).offsetWidth > 0)
          || /do you want to proceed further/i.test(rawBody);

        // Strip the prerequisite "free space" lines so their "20%" doesn't match.
        const body = rawBody.toLowerCase()
          .replace(/\d{1,3}\s*%\s*of\s*free\s*space[^\n]*/g, ' ');

        // Detect install percentage — ONLY when the confirmation popup is gone.
        const percentMatch = confirmPopupOpen ? null : body.match(/(\d{1,3})\s*%/);
        const percent = percentMatch ? parseInt(percentMatch[1]) : (confirmPopupOpen ? 0 : -1);

        // A visible, ENABLED "Retry" button is the strongest failure signal —
        // the app shows it next to the prerequisites row ONLY when setup failed.
        const retryBtn = Array.from(document.querySelectorAll('button'))
          .find(b => /^retry$/i.test((b.textContent || '').trim())
            && (b as HTMLElement).offsetWidth > 0) as HTMLButtonElement | undefined;
        const hasEnabledRetry = !!retryBtn && !retryBtn.disabled
          && retryBtn.getAttribute('aria-disabled') !== 'true';

        // Failure indicators: explicit failure text, a "PreflightNotMet" /
        // preflight error status, or a generic "encountered an error" banner.
        const failureText =
          body.includes('installation failed')
          || body.includes('agent installation failed')
          || body.includes('preflightnotmet')
          || body.includes('preflight not met')
          || body.includes('preflight failed')
          || body.includes('encountered an error')
          || body.includes('setup failed')
          || body.includes('activation failed')
          || body.includes('failed to install');

        // FAILED when the Retry button is offered (the app shows an ENABLED
        // Retry only on failure) OR an explicit failure message is present.
        // While the confirmation popup is still open, nothing has failed yet.
        const isFailed = !confirmPopupOpen && (hasEnabledRetry || failureText);

        // Completed: 100% of the INSTALL, explicit completion text, "Activated"
        // service status (and no Retry offered), or node-2 marked Completed.
        // Do NOT match a bare "successfully" (that matches the blueprint column).
        const node2 = document.querySelector('[data-id="node-2"]')?.textContent?.toLowerCase() || '';
        const isCompleted = !isFailed && !confirmPopupOpen && (
          percent === 100
          || body.includes('installation complete')
          || body.includes('agent installed')
          || (/\bactivated\b/.test(body) && !hasEnabledRetry)
          || node2.includes('completed')
        );

        return { percent, isFailed, isCompleted, isRetryVisible: hasEnabledRetry, confirmPopupOpen };
      });

      // If the "Activate SaaSOps™ Service" confirmation popup is (still) open,
      // the install hasn't started — click "Yes, Proceed" to start it, then
      // continue polling WITHOUT treating this cycle as progress.
      if (status.confirmPopupOpen) {
        this.log('  Activate confirmation popup is open — clicking "Yes, Proceed" to start installation');
        await this.confirmActivateSaasOpsPopup();
        await this.waitDomSettled(300, 1500);
        continue;
      }

      this.log(`  Agent status — ${status.percent}% | failed: ${status.isFailed} | completed: ${status.isCompleted}`);

      if (status.isCompleted) return 'completed';
      if (status.isFailed) return 'failed';
    }

    this.log('⚠ Agent installation timed out after 10 minutes');
    return 'timeout';
  }

  /**
   * Open the Setup SaaSOps Service section (node-2) and make sure the
   * "Activate SaaSOps Service" tab is ENABLED (not just visible). The tab is
   * disabled until Prerequisites run. If it's not ready, we run Prerequisites
   * and/or reopen the section (not a browser reload) up to `maxReopens` times.
   *
   * Returns true if the Activate tab became enabled.
   */

  /**
   * Inspect the "Activate SaaSOps Service" tab: is it present, and is it
   * enabled (clickable) vs disabled (greyed / aria-disabled / pointer-events
   * none)? A disabled tab must NOT be force-clicked (invalid-location error).
   */
  protected async getActivateTabState(): Promise<{ present: boolean; enabled: boolean }> {
    return await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const all = Array.from(document.querySelectorAll('button, [role="tab"], a, div'))
        .filter(e => (e as HTMLElement).offsetWidth > 0) as HTMLElement[];
      // The tab whose text is exactly / starts with "activate saasops service".
      const tab = all.find(e => {
        const t = n(e.textContent || '');
        return (t === 'activate saasops service' || t.startsWith('activate saasops'))
          && t.length < 40;
      });
      if (!tab) return { present: false, enabled: false };

      const btn = (tab.tagName.toLowerCase() === 'button' ? tab : tab.closest('button')) as HTMLElement | null;
      const el = btn || tab;
      const style = getComputedStyle(el);
      const ariaDisabled = el.getAttribute('aria-disabled') === 'true';
      const domDisabled = (el as HTMLButtonElement).disabled === true;
      const cls = (el.className || '').toString().toLowerCase();
      const classDisabled = /disabled|mui-disabled/.test(cls);
      const pointerNone = style.pointerEvents === 'none';
      const lowOpacity = parseFloat(style.opacity || '1') < 0.6;
      const enabled = !ariaDisabled && !domDisabled && !classDisabled && !pointerNone && !lowOpacity;
      return { present: true, enabled };
    }).catch(() => ({ present: false, enabled: false }));
  }

  /**
   * Click the "Activate SaaSOps Service" tab/button ONLY when it is enabled.
   * Waits (polls) up to 60s for it to become enabled, then clicks via a precise
   * element click (NOT force — a force click on a disabled tab lands at an
   * invalid location). Returns true if the click fired.
   */
  async clickActivateSaasOps(): Promise<boolean> {
    const start = Date.now();
    let noTabPolls = 0;
    while (Date.now() - start < 60000) {
      const state = await this.getActivateTabState();
      // If the Activate tab is NOT present at all for several consecutive polls,
      // the service was likely re-run via "Retry" (which re-activates directly
      // and shows no Activate tab). Don't waste the full 60s — exit quickly so
      // the caller proceeds straight to monitoring the installation.
      if (!state.present) {
        if (++noTabPolls >= 3) {
          this.log('  No Activate tab present (Retry likely re-ran activation) — skipping Activate click');
          return false;
        }
      } else {
        noTabPolls = 0;
      }
      if (state.present && state.enabled) {
        const clicked = await this.page.evaluate(() => {
          const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
          const all = Array.from(document.querySelectorAll('button, [role="tab"], a, div'))
            .filter(e => (e as HTMLElement).offsetWidth > 0) as HTMLElement[];
          const tab = all.find(e => {
            const t = n(e.textContent || '');
            return (t === 'activate saasops service' || t.startsWith('activate saasops')) && t.length < 40;
          });
          if (!tab) return false;
          const target = (tab.tagName.toLowerCase() === 'button' ? tab : tab.closest('button') || tab) as HTMLElement;
          target.scrollIntoView({ block: 'center' });
          target.click();
          return true;
        }).catch(() => false);
        if (clicked) {
          await this.waitDomSettled(300, 800);
          this.log('✓ Activate SaaSOps Service clicked (enabled)');
          // Clicking Activate opens a CONFIRMATION popup ("Activate SaaSOps™
          // Service … Do you want to proceed further?") — the installation does
          // NOT start until its "Yes, Proceed" button is clicked. Confirm it.
          await this.confirmActivateSaasOpsPopup();
          await this.page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
          await this.waitDomSettled(300, 800);
          return true;
        }
      }
      this.log('  Activate tab not enabled yet — waiting');
      await this.waitDomSettled(400, 3000);
    }
    this.log('⚠ Activate SaaSOps tab never became enabled within 60s');
    return false;
  }

  /**
   * Confirm the "Activate SaaSOps™ Service" popup by clicking its "Yes, Proceed"
   * button. The installation only starts after this confirmation. No-op if the
   * popup didn't appear.
   */
  protected async confirmActivateSaasOpsPopup(): Promise<void> {
    const yesProceed = this.page.locator(
      'button:has-text("Yes, Proceed"), button:has-text("Yes,Proceed"), ' +
      'button:text-is("Yes, Proceed"), button:has-text("Proceed")'
    ).first();
    // Wait briefly for the popup to render; click the moment it's clickable.
    const ready = await this.waitUntil(async () =>
      (await yesProceed.isVisible().catch(() => false)) && (await yesProceed.isEnabled().catch(() => false)),
      10000, 250);
    if (ready) {
      await yesProceed.scrollIntoViewIfNeeded().catch(() => {});
      let ok = await yesProceed.click({ timeout: 4000 }).then(() => true).catch(() => false);
      if (!ok) ok = await yesProceed.click({ force: true, timeout: 4000 }).then(() => true).catch(() => false);
      if (!ok) {
        // DOM fallback — click the "Yes, Proceed" button directly in-page.
        ok = await this.page.evaluate(() => {
          const b = Array.from(document.querySelectorAll('button'))
            .find(x => /yes,?\s*proceed/i.test((x.textContent || '').trim())
              && (x as HTMLElement).offsetWidth > 0);
          if (b) { (b as HTMLButtonElement).click(); return true; }
          return false;
        }).catch(() => false);
      }
      this.log(ok ? '  ✓ Confirmed Activate popup ("Yes, Proceed")' : '  ⚠ Could not click "Yes, Proceed"');
      await this.waitDomSettled(300, 1000);
    } else {
      // The popup might be present but the button text slightly different — try
      // a direct DOM click as a last resort.
      const domClicked = await this.page.evaluate(() => {
        const b = Array.from(document.querySelectorAll('button'))
          .find(x => /yes,?\s*proceed/i.test((x.textContent || '').trim())
            && (x as HTMLElement).offsetWidth > 0);
        if (b) { (b as HTMLButtonElement).click(); return true; }
        return false;
      }).catch(() => false);
      this.log(domClicked ? '  ✓ Confirmed Activate popup via DOM ("Yes, Proceed")'
        : '  (no Activate confirmation popup appeared)');
      if (domClicked) await this.waitDomSettled(300, 1000);
    }
  }

  /**
   * Click the "SaaSOps Service Prerequisites" tab and let it run its checks so
   * the Activate tab becomes enabled. Returns true if the Prerequisites tab was
   * found and clicked.
   */
  protected async runSaasOpsPrerequisites(): Promise<boolean> {
    this.log('  Running SaaSOps Service Prerequisites to enable Activate');
    const clicked = await this.page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const all = Array.from(document.querySelectorAll('button, [role="tab"], a, div'))
        .filter(e => (e as HTMLElement).offsetWidth > 0) as HTMLElement[];
      const tab = all.find(e => {
        const t = n(e.textContent || '');
        return (t === 'saasops service prerequisites' || t.startsWith('saasops service prerequisite'))
          && t.length < 45;
      });
      if (!tab) return false;
      const target = (tab.tagName.toLowerCase() === 'button' ? tab : tab.closest('button') || tab) as HTMLElement;
      target.click();
      return true;
    }).catch(() => false);
    if (clicked) {
      // Let the prerequisites checks run (they may take a bit to validate).
      await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await this.waitDomSettled(300, 800);
    }
    return clicked;
  }

  async openSetupSaasOpsSection(maxReopens: number = 3): Promise<boolean> {
    for (let attempt = 0; attempt <= maxReopens; attempt++) {
      // Give the panel a moment to render before checking
      await this.waitDomSettled(200, 500);

      // FAILED STATE: the Setup SaaSOps service previously failed (status shows
      // "PreflightNotMet" / an error) and the panel offers a "Retry" button
      // INSTEAD of a fresh "Activate" tab. In that case, click Retry to re-run
      // the setup, then monitor — otherwise we'd loop forever looking for an
      // Activate tab that isn't present.
      if (await this.saasOpsIsInFailedState()) {
        this.log('  Setup SaaSOps is in a FAILED state (Retry offered) — clicking Retry');
        const retried = await this.clickSaasOpsRetry();
        if (retried) {
          this.log('  ✓ Retry clicked — waiting for setup to re-run');
          await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
          await this.waitDomSettled(500, 2000);
          // Give the install a moment to restart; the Retry itself re-runs the
          // activation, so report ready = false here and let the CALLER's
          // waitForAgentInstallation monitor the new run after it re-opens.
          // But first try: if an Activate tab now appears enabled, use it.
          const st = await this.getActivateTabState();
          if (st.present && st.enabled) { this.log('  ✓ Activate tab enabled after Retry'); return true; }
          // Otherwise the Retry re-ran activation directly — signal "ready" so
          // the caller monitors installation (Retry == re-activate).
          return true;
        }
      }

      // The Setup SaaSOps panel sometimes opens showing "No VMs to display"
      // (the VM list hasn't loaded). In that case re-open the node ONCE more so
      // the list reloads — the Activate tab can't enable without a VM row.
      if (await this.saasOpsHasNoVms()) {
        this.log('  Setup SaaSOps shows "No VMs to display" — re-clicking the node to reload VM list');
        await this.reopenNodeSection('node-2', 'Setup SaaSOps Service');
        await this.waitDomSettled(300, 1000);
        // Wait briefly for a VM row to appear after the reload.
        await this.waitUntil(async () => !(await this.saasOpsHasNoVms()), 20000, 500);
      }

      // The "Activate SaaSOps Service" control is a TAB that stays DISABLED
      // (greyed, aria-disabled) until the Prerequisites tab has run and a VM is
      // present. Being merely VISIBLE is NOT enough — clicking a disabled tab
      // with force lands at an invalid location. Wait until it's ENABLED.
      const state = await this.getActivateTabState();
      this.log(`  Activate tab — present:${state.present} enabled:${state.enabled}`);
      if (state.present && state.enabled) {
        if (attempt > 0) this.log('✓ Activate SaaSOps tab enabled after reopen');
        return true;
      }

      // If present but DISABLED, try to advance via the Prerequisites tab so
      // Activate becomes enabled (instead of reopening blindly).
      if (state.present && !state.enabled) {
        const advanced = await this.runSaasOpsPrerequisites();
        if (advanced) {
          // Re-check enabled after prerequisites.
          await this.waitDomSettled(200, 500);
          const s2 = await this.getActivateTabState();
          this.log(`  After prerequisites — Activate enabled:${s2.enabled}`);
          if (s2.enabled) return true;
        }
      }

      this.log(`Activate SaaSOps tab not ready (attempt ${attempt + 1}/${maxReopens + 1})`);
      if (attempt < maxReopens) {
        // Close and reopen node-2 — refresh only the section
        await this.reopenNodeSection('node-2', 'Setup SaaSOps Service');
        await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      }
    }
    this.log('⚠ Activate SaaSOps button never became visible after reopen attempts');
    return false;
  }

  /**
   * True when the Setup SaaSOps service is ALREADY ACTIVATED — the "SaaSOps
   * Service Status" shows "Activated" AND the "Activate SaaSOps Service" tab is
   * DISABLED (nothing left to do except Proceed). In this state the flow should
   * NOT re-activate — just click Proceed and move on.
   */
  async isSaasOpsAlreadyActivated(): Promise<boolean> {
    return await this.page.evaluate(() => {
      const body = (document.body.innerText || '');
      const onSaasOps = /setup saasops|saasops.{0,3} service status|search by vm name/i.test(body);
      if (!onSaasOps) return false;

      // No ENABLED Retry button (that would mean failure, not success).
      const enabledRetry = Array.from(document.querySelectorAll('button')).some(b => {
        const t = (b.textContent || '').trim();
        return /^retry$/i.test(t) && (b as HTMLElement).offsetWidth > 0
          && !(b as HTMLButtonElement).disabled
          && b.getAttribute('aria-disabled') !== 'true';
      });
      if (enabledRetry) return false;

      // Case 1: status shows "Activated"
      const activated = /\bactivated\b/i.test(body)
        && !/preflightnotmet|preflight not met|preflight failed/i.test(body);

      // Case 2: agent install already completed (100% / completion text shown)
      const installDone = /installation complete|agent installed|successfully installed/i.test(body)
        || (/\b100\s*%/.test(body) && /install/i.test(body));

      return activated || installDone;
    }).catch(() => false);
  }

  /**
   * True when the Setup SaaSOps panel is in a FAILED state — it shows a visible,
   * ENABLED "Retry" button and/or a failure status like "PreflightNotMet". In
   * this state there is NO fresh "Activate" tab, so the flow must click Retry.
   */
  protected async saasOpsIsInFailedState(): Promise<boolean> {
    return await this.page.evaluate(() => {
      const body = (document.body.innerText || '').toLowerCase();
      // Must be on the Setup SaaSOps panel.
      const onSaasOps = /setup saasops|saasops.{0,3} service status|search by vm name/.test(body);
      if (!onSaasOps) return false;

      const retryBtn = Array.from(document.querySelectorAll('button'))
        .find(b => /^retry$/i.test((b.textContent || '').trim())
          && (b as HTMLElement).offsetWidth > 0) as HTMLButtonElement | undefined;
      const hasEnabledRetry = !!retryBtn && !retryBtn.disabled
        && retryBtn.getAttribute('aria-disabled') !== 'true';

      const failureStatus = /preflightnotmet|preflight not met|preflight failed|failed|error/.test(body);
      return hasEnabledRetry && failureStatus;
    }).catch(() => false);
  }
}
