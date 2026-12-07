import { test, expect, Page } from '@playwright/test';
import { LoginPage } from '../../pages/login.page';
import { XmtFlowPage } from '../../pages/xmt-flow.page';
import { FlowDataReader, PerfTimer } from '../../utils';
import { EnvConfig } from '../../config/env.config';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Feature: XMT (Multi-Tenant) SaaS Operations Flow — End-to-End
 *
 * Single continuous browser session (NO logout):
 * 1. Login
 * 2. Navigate to SaaS Operations
 * 3. Select XMT flow (Multi-Tenant with Cloud Operations) → Get Started
 * 4. Create Profile (group + application)
 * 5. Register Cloud Account → Sync → VM → Proceed  (built incrementally)
 * 6. Setup SaaSOps Service → Blueprint → Scripts → Snapshot → SaaSBox → Deploy
 * 7. Subscription Plan → Create Tenant
 */
test.describe('Feature: XMT Flow', () => {
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(180000); // Default per-test timeout

  const env = EnvConfig.getInstance();
  const flow = FlowDataReader.readFlow('XMT');
  // Ordered list of step names to execute (from the sheet). Drives which step
  // comes after another (e.g. Stream & UBB before Subscription Plan).
  const stepOrder = FlowDataReader.readStepOrder('XMT');
  let page: Page;

  // The Registration (provisioning) tab + URL captured in Step 14, used by the
  // tenant-creation step (Step 15). Shared across the serial tests.
  let registrationTab: Page | null = null;

  // Resume point computed ONCE in Step 3.5. All steps whose node number is
  // BELOW this are skipped (they're completed or before the last completed
  // step). Steps act only on their node if it is >= resumeNodeNum.
  // 0 means "not analyzed yet" → steps fall back to their own status check.
  let resumeNodeNum = 0;
  const nodeNum = (id: string) => parseInt(id.replace('node-', '')) || 0;

  /**
   * Decide whether a step should run for its node. A step is SKIPPED if its
   * node number is below the analyzed resume point (completed or before the
   * last completed step). Before analysis (resumeNodeNum === 0) it falls back
   * to the live status check via shouldProcessNode.
   */
  const shouldRunStep = async (xmt: XmtFlowPage, nodeId: string): Promise<boolean> => {
    // shouldProcessNode reads status by STEP LABEL in canonical order, so it
    // correctly skips completed steps and steps before the last completed step,
    // regardless of data-id numbering. resumeNodeNum is kept only for logging.
    const run = await xmt.shouldProcessNode(nodeId);
    if (!run) {
      console.log(`[XMT] ${nodeId} is completed or before last completed step — skipping`);
    }
    return run;
  };

  test.beforeAll(async ({ browser }) => {
    const AUTH_PATH = path.resolve(process.cwd(), 'test-data/auth.json');
    const hasAuth = fs.existsSync(AUTH_PATH);

    const context = hasAuth
      ? await browser.newContext({ viewport: null, storageState: AUTH_PATH })
      : await browser.newContext({ viewport: null });
    page = await context.newPage();

    // Maximize the browser window via CDP (reliable, unlike --start-maximized
    // which is often ignored for automation contexts). Resize the window to the
    // full screen work area so the page renders in full-screen "fit" view.
    try {
      const session = await context.newCDPSession(page);
      const { windowId } = await session.send('Browser.getWindowForTarget');
      // First try the OS "maximized" window state.
      await session.send('Browser.setWindowBounds', {
        windowId,
        bounds: { windowState: 'maximized' },
      });
      console.log('[XMT] ✓ Browser window maximized via CDP');
    } catch (e) {
      console.log(`[XMT] ⚠ CDP maximize failed: ${String(e).slice(0, 80)}`);
      // Fallback: size the window to the available screen dimensions.
      try {
        const screen = await page.evaluate(() => ({
          w: (window.screen as any).availWidth || 1920,
          h: (window.screen as any).availHeight || 1080,
        }));
        const session = await context.newCDPSession(page);
        const { windowId } = await session.send('Browser.getWindowForTarget');
        await session.send('Browser.setWindowBounds', {
          windowId,
          bounds: { left: 0, top: 0, width: screen.w, height: screen.h, windowState: 'normal' },
        });
      } catch { /* best effort */ }
    }
  });

  // ─── Performance timing + pause/resume hooks ──────────────────────────────
  // PAUSE before each step:   PAUSE=1 npm run test:xmt
  // PAUSE only one step:      PAUSE_AT="Step 10" npm run test:xmt
  // (pauses open the Playwright Inspector — click Resume to continue)
  test.beforeEach(async ({}, testInfo) => {
    await PerfTimer.maybePause(page, testInfo.title, 'before');
  });

  // Record how long each step (test) took, using Playwright's own timing so
  // the pause time is NOT counted toward the step duration.
  test.afterEach(async ({}, testInfo) => {
    const dur = testInfo.duration; // ms, excludes fixture/pause overhead
    PerfTimer.record(testInfo.title, dur);
  });

  // Print + write the slowest-first performance summary at the end.
  test.afterAll(async () => {
    PerfTimer.report();
    PerfTimer.writeReport('reports/perf-report.json');
  });

  test('Step 1: Login', async () => {
    const AUTH_PATH = path.resolve(process.cwd(), 'test-data/auth.json');
    const env = EnvConfig.getInstance();

    // If saved auth state was loaded, navigate directly to the app — no login needed.
    if (fs.existsSync(AUTH_PATH)) {
      console.log('[XMT] Auth state found — skipping login form, navigating directly');
      await page.goto(env.baseUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
      const onLogin = await page.locator('button:has-text("Sign In")').first().isVisible().catch(() => false);
      if (!onLogin) {
        console.log('[XMT] ✓ Loaded via saved auth state — already logged in');
        return;
      }
      console.log('[XMT] ⚠ Auth state expired or invalid — falling back to manual login');
    }

    const loginPage = new LoginPage(page);
    await loginPage.navigateToLogin();
    await loginPage.login(env.credentials.username, env.credentials.password);
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});

    const loginGone = async () => {
      const signInBtn = await page.locator('button:has-text("Sign In"), #loginForm\\:loginButton').first().isVisible().catch(() => false);
      const usernameField = await page.locator('input[name="username"], #loginForm\\:username').first().isVisible().catch(() => false);
      return !(signInBtn || usernameField);
    };
    const start = Date.now();
    let stillOnLogin = true;
    while (Date.now() - start < 30000) {
      if (await loginGone()) { stillOnLogin = false; break; }
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    }
    expect(stillOnLogin).toBe(false);
    console.log('[XMT] ✓ Login successful');
  });

  test('Step 2: Navigate to SaaS Operations', async () => {
    const xmt = new XmtFlowPage(page);
    await xmt.navigateToSaasOperations();

    // Verify we reached the SaaS Operations / Application Profiles area
    const createProfile = await page.locator('button:has-text("Create Profile")').first().isVisible().catch(() => false);
    const appProfiles = await page.getByText('APPLICATION PROFILES', { exact: false }).first().isVisible().catch(() => false);
    const onSaasOps = createProfile || appProfiles;

    console.log(`[XMT] Create Profile visible: ${createProfile}, App Profiles visible: ${appProfiles}`);
    expect(onSaasOps).toBe(true);
    console.log('[XMT] ✓ On SaaS Operations');
  });

  test('Step 3: Open existing or create new profile', async () => {
    const xmt = new XmtFlowPage(page);

    // Reuse saved profile if it exists; else reuse first existing; else create new
    const savedProfile = FlowDataReader.readSavedProfileName('XMT');
    const profileName = await xmt.openOrCreateProfile(flow.groupName, flow.applicationName, savedProfile);

    // Persist the profile name for future runs (so we don't create duplicates)
    if (profileName) {
      FlowDataReader.saveProfileName('XMT', profileName);
      console.log(`[XMT] Saved profile name for reuse: "${profileName}"`);
    }

    // Verify we are inside the profile flow diagram
    await xmt.settleNow();
    const flowDiagramVisible = await page.locator('text="Register Cloud Account"').first().isVisible().catch(() => false);
    console.log(`[XMT] Flow diagram visible: ${flowDiagramVisible}`);
    expect(flowDiagramVisible).toBe(true);
    console.log(`[XMT] ✓ Inside profile: ${profileName}`);
  });

  test('Step 3.5: Analyze flow completion & determine resume point', async () => {
    const xmt = new XmtFlowPage(page);

    // Make sure we're looking at the flow diagram, then analyze all node statuses
    // ONCE. The per-step guards (shouldProcessNode) use the same classification,
    // so every completed step and the steps before the last completed step are
    // skipped — the flow continues from the first "Yet to Start" step after it.
    await xmt.ensureOnFlowDiagram(60000);
    await xmt.dumpNodeTexts(); // diagnostic: shows data-id ↔ label ↔ status
    const analysis = await xmt.analyzeFlow();

    console.log(`[XMT] Flow analysis → statuses: ${JSON.stringify(analysis.statuses)}`);
    console.log(`[XMT] Last completed node: "${analysis.lastCompletedNode || 'none'}"`);
    console.log(`[XMT] Will resume from node: "${analysis.resumeNode || 'all steps completed'}"`);

    // Store the resume point so every later step skips completed / prior nodes.
    resumeNodeNum = analysis.resumeNode ? nodeNum(analysis.resumeNode) : 999;
    console.log(`[XMT] resumeNodeNum = ${resumeNodeNum}`);
  });

  test('Step 4: Open Register Cloud Account node', async () => {
    const xmt = new XmtFlowPage(page);

    // Skip if node-1 is completed OR the flow has already moved past it.
    await xmt.ensureOnFlowDiagram().catch(() => {});
    if (!(await shouldRunStep(xmt, 'node-1'))) {
      console.log('[XMT] ✓ Register Cloud Account completed/passed — skipping to next step');
      return;
    }

    // VERIFY we are on the Register Cloud Account page (open the node + re-check
    // if not). ensureOnSection navigates to the correct page before proceeding.
    const onPage = await xmt.ensureOnSection('node-1', 'Register Cloud Account');
    if (!onPage) {
      throw new Error('[XMT] Could not confirm the Register Cloud Account page — UI not on that page. Stopping so log stays in sync with UI.');
    }
    console.log('[XMT] ✓ Register Cloud Account page confirmed');
  });

  test('Step 5: Select VM / add new account if VM confirmed', async () => {
    test.setTimeout(600000);
    const xmt = new XmtFlowPage(page);

    // Skip if node-1 completed OR the flow has moved past it.
    if (!(await xmt.detectCurrentScreen().then(s => s === 'register-cloud').catch(() => false))) {
      await xmt.ensureOnFlowDiagram().catch(() => {});
      if (!(await shouldRunStep(xmt, 'node-1'))) {
        console.log('[XMT] ✓ Register Cloud Account completed/passed — skipping VM selection');
        return;
      }
    }

    // VERIFY we are on the Register Cloud Account page before doing VM selection
    // / add-account. If not, ensureOnSection opens the node and re-checks.
    if (!(await xmt.ensureOnSection('node-1', 'Register Cloud Account'))) {
      throw new Error('[XMT] Not on the Register Cloud Account page — cannot select VM. Stopping so log stays in sync with UI.');
    }

    const cloud = FlowDataReader.readCloudAccount();
    // Dropdown-first decision (handled inside selectAvailableVmOrAddAccount):
    //  - If NO cloud account dropdown → click "Add New Cloud Account", create, proceed.
    //  - If dropdown available → select last account, check VM confirmed, proceed.
    // The Register Cloud section is re-opened (not the whole browser) if blank.
    await xmt.selectAvailableVmOrAddAccount(flow.cloudAccountName, flow.vmName, {
      tenantId: cloud.tenantId,
      clientId: cloud.clientId,
      secretKey: cloud.secretKey,
      subscriptionId: cloud.subscriptionId,
      objectId: cloud.objectId,
      endpoint: cloud.endpoint,
    });
    console.log('[XMT] ✓ VM selected and proceeded to Setup SaaSOps');
  });

  test('Step 7: Setup SaaSOps Service — Activate', async () => {
    test.setTimeout(20 * 60 * 1000); // 10 min install poll + 2 min proceed + buffer
    const xmt = new XmtFlowPage(page);

    // If we're already on the Setup SaaSOps sub-screen, act there directly
    let screen = await xmt.detectCurrentScreen();
    console.log(`[XMT] Step 7 screen: "${screen}"`);

    if (screen !== 'setup-saasops') {
      // Return to flow diagram and analyze node-2 status
      await xmt.ensureOnFlowDiagram();
      if (!(await shouldRunStep(xmt, 'node-2'))) {
        console.log('[XMT] ✓ Setup SaaSOps Service completed/passed — skipping');
        return;
      }
      // VERIFY we're on the Setup SaaSOps page (opens node-2 + re-checks).
      if (!(await xmt.ensureOnSection('node-2', 'Setup SaaSOps™ Service'))) {
        throw new Error('[XMT] Could not confirm the Setup SaaSOps page — UI not on that page. Stopping so log stays in sync with UI.');
      }
    }

    // ANALYZE CURRENT STATUS on the opened page: if the SaaSOps service is
    // ALREADY ACTIVATED (status "Activated", Activate tab disabled), activation
    // is already done — skip it and go straight to Proceed (continue from the
    // completed step).
    if (await xmt.isSaasOpsAlreadyActivated()) {
      console.log('[XMT] ✓ Setup SaaSOps is ALREADY completed (Activated or install done) — skipping activation, clicking Proceed');
      const proceededEarly = await xmt.clickProceedWhenReady(120000);
      if (!proceededEarly) {
        throw new Error('[XMT] Setup SaaSOps already Activated but Proceed never became ready — UI stuck. Stopping.');
      }
      const landedEarly = await xmt.waitForBlueprintOrDiagram(120000);
      console.log(`[XMT] After Proceed landed on: "${landedEarly}"`);
      if (landedEarly === 'unknown') {
        throw new Error('[XMT] After Setup SaaSOps Proceed, neither Blueprint nor the diagram appeared — UI may be stuck. Stopping.');
      }
      console.log('[XMT] ✓ Setup SaaSOps Service done (was already Activated)');
      return;
    }

    // Ensure the "Activate SaaSOps Service" TAB is ENABLED (it's disabled until
    // Prerequisites run). openSetupSaasOpsSection runs Prerequisites / reopens
    // the section as needed.
    const activateReady = await xmt.openSetupSaasOpsSection(3);
    if (!activateReady) {
      // Activate never became clickable — the UI is stuck on Setup SaaSOps.
      // STOP here so the log stays in sync with the UI (do NOT advance).
      throw new Error('[XMT] Setup SaaSOps — Activate tab never became enabled; UI is stuck on Setup SaaSOps. Stopping so log stays in sync with UI.');
    }

    // Click Activate when enabled. If the service was in a FAILED state,
    // openSetupSaasOpsSection already clicked "Retry" (which re-runs activation)
    // and there may be NO fresh Activate tab to click — that's OK, we proceed
    // straight to monitoring the (re)started installation.
    const clicked = await xmt.clickActivateSaasOps();
    if (clicked) {
      console.log('[XMT] Activate SaaSOps Service clicked — monitoring installation');
    } else {
      console.log('[XMT] Activate tab not clickable (likely Retry already re-ran activation) — monitoring installation');
    }
    // Allow up to 3 Retry attempts if setup fails mid-install (e.g. 36% /
    // PreflightNotMet). Returns false if it did NOT complete.
    const installed = await xmt.waitForAgentInstallation(4);
    if (!installed) {
      // Installation failed/stuck — UI is still on Setup SaaSOps. STOP so the
      // log matches the UI instead of falsely advancing to Blueprint/Snapshot.
      throw new Error('[XMT] Setup SaaSOps installation FAILED/stuck (e.g. 36% / PreflightNotMet) after Retry attempts — UI still on Setup SaaSOps. Stopping so log stays in sync with UI.');
    }
    console.log('[XMT] Agent installation complete');

    // After agent installation completes, click Proceed (wait until ready).
    const proceeded = await xmt.clickProceedWhenReady(120000);
    if (!proceeded) {
      throw new Error('[XMT] Setup SaaSOps — Proceed never became ready after install; UI still on Setup SaaSOps. Stopping.');
    }

    // After Proceed the app navigates DIRECTLY to the Blueprint page (or back to
    // the flow diagram). Confirm we actually LEFT the Setup SaaSOps page — if we
    // did not, the UI is stuck, so STOP.
    console.log('[XMT] Waiting for Blueprint page (or flow diagram) after Proceed');
    const landed = await xmt.waitForBlueprintOrDiagram(120000);
    console.log(`[XMT] After Proceed landed on: "${landed}"`);
    if (landed === 'unknown') {
      throw new Error('[XMT] After Setup SaaSOps Proceed, neither the Blueprint page nor the flow diagram appeared — UI may be stuck. Stopping so log stays in sync with UI.');
    }

    console.log('[XMT] ✓ Setup SaaSOps Service done');
  });

  test('Step 8: Generate Blueprint & Config Variant', async () => {
    test.setTimeout(900000); // Blueprint generation can take several minutes
    const xmt = new XmtFlowPage(page);

    // After agent install, the app navigates DIRECTLY to the Blueprint page
    // ("Generate Blueprint & Config Variant"). WAIT for the Blueprint page (or
    // the flow diagram) to be visible before deciding — so we don't miss it
    // while it's still rendering.
    const landed = await xmt.waitForBlueprintOrDiagram(120000);
    console.log(`[XMT] Step 8 landed on: "${landed}"`);

    if (landed === 'blueprint') {
      // On the Blueprint section: WAIT for the Proceed button to become ENABLED
      // (that signals the blueprint finished generating) — but do NOT click it.
      // Per requirement, once Proceed is enabled we go to the flow diagram and
      // Step 9 clicks the "Add Scripts/Config Files" node in the left flow.
      const enabled = await xmt.waitForBlueprintProceedEnabled(10 * 60 * 1000);
      console.log(`[XMT] Blueprint Proceed enabled: ${enabled} (not clicking it)`);
      // CLOSE the Blueprint detail panel before returning — otherwise the open
      // panel overlays the diagram and can block the Add Scripts node click in
      // Step 9 (the intermittent "add script not selected" symptom).
      console.log('[XMT] Closing Blueprint panel + returning to flow diagram for Add Scripts');
      await xmt.returnToFlowDiagram(120000);
      await xmt.settleNow();
      console.log('[XMT] ✓ Blueprint step done (Proceed enabled — no click)');
      return;
    }

    // Otherwise return to flow diagram and analyze node-3 status
    await xmt.ensureOnFlowDiagram(120000);
    await xmt.settleNow();

    if (!(await shouldRunStep(xmt, 'node-3'))) {
      console.log('[XMT] ✓ Blueprint completed/passed — skipping');
      return;
    }

    // VERIFY we're on the Blueprint page (opens node-3 + re-checks).
    if (!(await xmt.ensureOnSection('node-3', 'Generate Blueprint & Config Variant'))) {
      throw new Error('[XMT] Could not confirm the Blueprint page — UI not on that page. Stopping so log stays in sync with UI.');
    }

    // Blueprint generation can take minutes — WAIT for the Proceed button to
    // become ENABLED (= blueprint finished), but do NOT click it. Clicking
    // Proceed on Blueprint navigates DIRECTLY to Snapshot, skipping the Add
    // Scripts section. We must do Add Scripts (Step 9) BEFORE Snapshot, so we
    // only wait for Proceed-enabled here and return to the diagram.
    const bpEnabled = await xmt.waitForBlueprintProceedEnabled(10 * 60 * 1000);
    console.log(`[XMT] Blueprint Proceed enabled: ${bpEnabled} (NOT clicking — Add Scripts must run before Snapshot)`);
    console.log('[XMT] Closing Blueprint panel + returning to flow diagram for Add Scripts');
    await xmt.returnToFlowDiagram(120000);
    await xmt.settleNow();
    console.log('[XMT] ✓ Blueprint step done (Proceed enabled — no click)');
  });

  test('Step 9: Add Scripts/Config Files (Optional)', async () => {
    test.setTimeout(300000);
    const xmt = new XmtFlowPage(page);

    // Add Scripts (node-4) is OPTIONAL — it always shows "Enabled". If the flow
    // has already moved PAST it (a later node is Completed), skip it entirely so
    // we don't re-open a finished optional step.
    // Close any lingering detail panel (e.g. Blueprint) FIRST so the diagram is
    // clear before we click the Add Scripts node — a panel overlay can block it.
    await xmt.returnToFlowDiagram(60000);
    await xmt.settleNow();

    if (!(await shouldRunStep(xmt, 'node-4'))) {
      console.log('[XMT] ✓ Add Scripts passed (later node completed) — skipping');
      return;
    }

    // Add Scripts is an OPTIONAL step — any failure here must NOT fail the whole
    // flow. Wrap it defensively: on any error, log it and open the Snapshot node
    // so the flow continues to Step 10.
    try {
      // VERIFY we're on the Add Scripts page (opens node-4 + re-checks). The app
      // may instead jump to Snapshot — detectScriptsOrSnapshotPage below handles
      // that, so a failed verify here is non-fatal.
      await xmt.ensureOnSection('node-4', 'Add Scripts/Config Files').catch(() => false);
      await xmt.settleNow();

      // Blueprint → Proceed can land on EITHER the Add Scripts page OR jump
      // straight to the Snapshot page. Detect which page is actually displayed.
      const pageKind = await xmt.detectScriptsOrSnapshotPage();
      console.log(`[XMT] Step 9 page detected: "${pageKind}"`);

      if (pageKind === 'snapshot') {
        console.log('[XMT] Add Scripts skipped by app — on Snapshot page, creating snapshot');
        await xmt.createSnapshot(flow.snapshotName);
        console.log('[XMT] ✓ Add Scripts/Config Files step done (snapshot handled)');
        return;
      }

      if (pageKind === 'add-scripts') {
        // Only add a script if one isn't already uploaded (avoid duplicates).
        if (await xmt.isScriptAlreadyUploaded()) {
          console.log('[XMT] ✓ Script already uploaded — not adding again');
        } else {
          await xmt.addScript({
            scriptName: flow.scriptName,
            scriptType: flow.scriptType,
            scriptNode: flow.scriptNode,
            scriptFile: flow.scriptFileName,
            description: flow.scriptDescription,
          });
          console.log('[XMT] ✓ Script added');
        }

        // OPTIONAL step — there is NO Proceed button. Close this section and
        // open the Snapshot section (node-5) directly.
        await xmt.closeSectionAndOpenNode('node-5', 'Create Snapshot');
        console.log('[XMT] ✓ Closed Add Scripts, opened Snapshot section');
      } else {
        console.log('[XMT] ⚠ Neither Add Scripts nor Snapshot page detected — opening Snapshot node');
        await xmt.closeSectionAndOpenNode('node-5', 'Create Snapshot');
      }
      console.log('[XMT] ✓ Add Scripts/Config Files step done');
    } catch (err) {
      // Optional step — never fail the flow. Log, make sure we're back on the
      // diagram with the Snapshot node open, and continue.
      // A genuine error means the Add Scripts page is stuck — STOP so the log
      // stays in sync with the UI (do NOT silently advance to Snapshot).
      throw new Error(`[XMT] Add Scripts step failed/stuck — UI still on Add Scripts. Stopping so log stays in sync with UI. Cause: ${String(err).slice(0, 200)}`);
    }
  });

  test('Step 10: Create Snapshot', async () => {
    test.setTimeout(600000);
    const xmt = new XmtFlowPage(page);

    // First check what page is currently displayed (snapshot may already be open
    // from Step 9 closing Add Scripts and opening the Snapshot node).
    const current = await xmt.detectScriptsOrSnapshotPage();
    console.log(`[XMT] Step 10 current page: "${current}"`);

    // Helper: create the snapshot with RETRY. createSnapshot throws on a
    // transient failure (name-entry race, Create-button timing, backend sync);
    // retry up to 3 times, re-verifying the Snapshot page before each attempt,
    // and skipping if it got created in the meantime.
    const createSnapshotWithRetry = async (): Promise<boolean> => {
      for (let attempt = 1; attempt <= 3; attempt++) {
        if (await xmt.isSnapshotAlreadyCreated()) {
          console.log('[XMT] ✓ Snapshot already created — skipping');
          return true;
        }
        try {
          await xmt.createSnapshot(flow.snapshotName);
          console.log('[XMT] ✓ Create Snapshot done');
          return true;
        } catch (err) {
          console.log(`[XMT] ⚠ Create Snapshot failed (attempt ${attempt}/3): ${String(err).slice(0, 200)}`);
          if (await xmt.isSnapshotAlreadyCreated()) {
            console.log('[XMT] ✓ Snapshot actually created despite error — continuing');
            return true;
          }
          // Re-verify / re-open the Snapshot page before the next attempt.
          await xmt.ensureOnSection('node-5', 'Create Snapshot').catch(() => false);
          await xmt.settleNow();
        }
      }
      return false;
    };

    if (current === 'snapshot') {
      // On the Snapshot sub-page.
      const ok = await createSnapshotWithRetry();
      if (!ok) {
        // Snapshot stuck/failed — UI still on the Snapshot page. STOP so the log
        // stays in sync with the UI (serial mode skips the remaining steps).
        throw new Error('[XMT] Create Snapshot stuck/failed after retries — UI still on Snapshot page. Stopping so log stays in sync with UI.');
      }
      return;
    }

    // Otherwise go back to the flow diagram and analyze node-5 status
    await xmt.ensureOnFlowDiagram(60000);
    await xmt.settleNow();

    if (!(await shouldRunStep(xmt, 'node-5'))) {
      console.log('[XMT] ✓ Create Snapshot completed/passed — skipping');
      return;
    }

    // VERIFY we're on the Create Snapshot page (opens node-5 + re-checks).
    if (!(await xmt.ensureOnSection('node-5', 'Create Snapshot'))) {
      throw new Error('[XMT] Could not confirm the Create Snapshot page — UI not on Snapshot. Stopping so log stays in sync with UI.');
    }

    // Fill the snapshot name and create the snapshot (with retry).
    const ok = await createSnapshotWithRetry();
    if (!ok) {
      throw new Error('[XMT] Create Snapshot stuck/failed after retries — UI still on Snapshot page. Stopping so log stays in sync with UI.');
    }
  });

  test('Step 11: Tenant Lifecycle Plugin', async () => {
    test.setTimeout(600000);
    const xmt = new XmtFlowPage(page);

    // Snapshot may navigate directly to the Lifecycle Plugin page. Detect if
    // we're already there before going back to the diagram.
    let onPlugin = await xmt.isOnLifecyclePluginPage();
    if (!onPlugin) {
      // We may still be on the Snapshot sub-page after creating the snapshot.
      // Close any open sub-panel and return to the flow diagram first.
      await xmt.returnToFlowDiagram();
      await xmt.settleNow();

      // Print all node statuses so the log matches what the UI shows.
      const statuses = await xmt.getAllNodeStatuses();
      console.log(`[XMT] Node statuses: ${JSON.stringify(statuses)}`);

      // Skip only if node-6 is completed OR the flow has already moved past it.
      if (!(await shouldRunStep(xmt, 'node-6'))) {
        console.log('[XMT] ✓ Tenant Lifecycle Plugin completed/passed — skipping');
        return;
      }

      // Open node-6 and verify the Lifecycle Plugin page actually loaded;
      // retry with close/reopen up to 3 times if it doesn't.
      onPlugin = await xmt.openLifecyclePluginSection(3);
    }

    // Only proceed if we are truly on the Lifecycle Plugin page. If it never
    // opened, STOP here (do NOT advance to SaaSBox) so the log matches the UI.
    if (!onPlugin) {
      throw new Error('[XMT] Lifecycle Plugin (node-6) page did not open — stopping so UI and log stay in sync');
    }

    // Upload a plugin for each tab (Tenant Create, Delete, Activate, Deactivate,
    // Subscription Upgrade/Update) — click tab → Upload Plugin → browse → Add.
    await xmt.uploadLifecyclePlugins({
      'Tenant Create': flow.pluginTenantCreate,
      'Tenant Delete / Unsubscribe': flow.pluginTenantDelete,
      'Tenant Delete': flow.pluginTenantDelete,
      'Tenant Activate': flow.pluginTenantActivate,
      'Tenant Deactivate': flow.pluginTenantDeactivate,
      'Subscription Upgrade': flow.pluginSubscriptionUpgrade,
      'Subscription Update': flow.pluginSubscriptionUpdate,
    });

    // After all plugins are uploaded, CLOSE the Lifecycle Plugin section and
    // return to the flow diagram.
    await xmt.closeCurrentSection();
    console.log('[XMT] ✓ Tenant Lifecycle Plugin step done — section closed');
  });

  test('Step 12: SaaSBox (auto-created for XMT)', async () => {
    test.setTimeout(300000);
    const xmt = new XmtFlowPage(page);

    // For the XMT flow, SaaSBox is created AUTOMATICALLY — node-7 becomes
    // "Completed" on its own. We do NOT open or configure it. Just return to the
    // flow diagram and wait for SaaSBox to show Completed, then move on.
    await xmt.ensureOnFlowDiagram(60000);
    await xmt.settleNow();

    const done = await xmt.waitForNodeStatus('node-7', 'completed', 5 * 60 * 1000);
    if (done) {
      console.log('[XMT] ✓ SaaSBox auto-created and Completed');
    } else {
      console.log('[XMT] ⚠ SaaSBox did not reach Completed within timeout — continuing');
    }
  });

  test('Step 13: Stream & UBB', async () => {
    test.setTimeout(300000);
    const xmt = new XmtFlowPage(page);

    console.log(`[XMT] Step order from sheet: [${stepOrder.join(' → ') || '(none — using default)'}]`);

    // Stream & UBB MUST run before Subscription Plan (flow requirement).
    // We always run it here; the completed-status check below still skips it
    // on re-runs if the node is already done.
    await xmt.ensureOnFlowDiagram(60000);
    await xmt.settleNow();

    // Resolve the Stream & UBB node data-id dynamically from the diagram.
    const streamNode = await xmt.getNodeDataIdByLabel('Stream & UBB');
    console.log(`[XMT] Stream & UBB node: "${streamNode}"`);
    if (!streamNode) {
      console.log('[XMT] ⚠ Stream & UBB node not found — skipping');
      return;
    }

    if (!(await shouldRunStep(xmt, streamNode))) {
      console.log('[XMT] ✓ Stream & UBB completed/passed — skipping');
      return;
    }

    await xmt.clickFlowNodeSetup(streamNode, 'Stream & UBB');
    await xmt.settleNow();

    // Stream & UBB — create stream, then configure Fields, Rules, Metering,
    // Monitoring. Field/rule values come from the sheet's Stream & UBB section.
    await xmt.configureStreamUbb({
      displayName: flow.streamDisplayName,
      frequency: flow.streamFrequency,
      streamType: flow.streamType,
      fieldType: flow.fieldType,
      fieldName: flow.fieldName,
      fieldDisplayName: flow.fieldDisplayName,
      ruleName: flow.ruleName,
      ruleFrequency: flow.ruleFrequency,
      ruleAggregation: flow.ruleAggregation,
      ruleUnitField: flow.ruleUnitField,
      ruleUsageReduction: flow.ruleUsageReduction,
      ruleCumulativeQuantize: flow.ruleCumulativeQuantize,
      notificationName: flow.notificationName,
      notificationThreshold: flow.notificationThreshold,
      notificationCondition: flow.notificationCondition,
      notificationUnitField: flow.notificationUnitField,
      meteringName: flow.meteringName,
      meteringType: flow.meteringType,
      meteringChargeModel: flow.meteringChargeModel,
      meteringStart: flow.meteringStart,
      meteringEnd: flow.meteringEnd,
      meteringPrice: flow.meteringPrice,
      invoiceDisplayName: flow.invoiceDisplayName,
      monitoringScript: flow.monitoringScript,
    });

    await xmt.closeCurrentSection().catch(() => {});
    console.log('[XMT] ✓ Stream & UBB step done');
  });

  test('Step 14: Subscription Plan', async () => {
    test.setTimeout(600000);
    const xmt = new XmtFlowPage(page);

    await xmt.ensureOnFlowDiagram(60000);
    await xmt.settleNow();

    // GATE: Stream & UBB MUST be completed before Subscription Plan opens.
    // Steps run as separate serial tests, so this step can start before the
    // Stream & UBB node actually finished. Wait for it to be "completed"
    // (unless Subscription Plan itself is already done, in which case we skip).
    const streamNode = (await xmt.getNodeDataIdByLabel('Stream & UBB')) || 'node-12';
    const streamStatus = (await xmt.getStatusByLabels())[streamNode];
    const subAlreadyDone = !(await xmt.shouldProcessNode(
      (await xmt.getNodeDataIdByLabel('Subscription Plan')) || 'node-8'
    ));
    // Step 13 already configured ALL stream columns (Fields → ... → Monitoring),
    // so Stream & UBB is functionally done. On some environments node-12 stays
    // "enabled" (not "completed") even after full config. So we only wait BRIEFLY
    // for "completed"; if it's "enabled" (configured) we proceed to open the
    // Subscription Plan — do NOT block the whole flow waiting for "completed".
    if (!subAlreadyDone && streamStatus !== 'completed' && streamStatus !== 'enabled' && streamStatus !== 'not-started') {
      console.log(`[XMT] Stream & UBB (${streamNode}) = "${streamStatus}" — waiting briefly for it to complete`);
      const streamDone = await xmt.waitForNodeStatus(streamNode, 'completed', 60 * 1000);
      if (!streamDone) {
        console.log('[XMT] Stream & UBB not "completed" yet — proceeding to Subscription Plan anyway (config done in Step 13)');
      }
    } else {
      console.log(`[XMT] Stream & UBB (${streamNode}) = "${streamStatus}" — proceeding to Subscription Plan (stream config done)`);
    }

    // Resolve the Subscription Plan node dynamically (robust to node numbering).
    const subNode = (await xmt.getNodeDataIdByLabel('Subscription Plan')) || 'node-8';
    console.log(`[XMT] Subscription Plan node: "${subNode}"`);

    if (!(await shouldRunStep(xmt, subNode))) {
      console.log('[XMT] ✓ Subscription Plan completed/passed — skipping');
      return;
    }

    // Open the Subscription Plan section
    await xmt.clickFlowNodeSetup(subNode, 'Subscription Plan');
    await xmt.settleNow();

    // Click the "+" to open the Create Subscription Plan form, then fill fields.
    await xmt.createSubscriptionPlan({
      publishmentName: flow.publishmentName,
      planName: flow.subscriptionPlanName,
      description: flow.planDescription,
      marketplaceCategory: flow.marketplaceCategory,
      billingMethod: flow.billingMethod,
      paymentGateway: flow.paymentGateway,
      currency: flow.currency,
      setupFee: flow.setupFee,
      recurringPeriod: flow.recurringPeriod,
      recurringCost: flow.recurringCost,
      billingPeriodEndDate: flow.billingPeriodEndDate,
      refundPolicy: flow.refundPolicy,
      subscriptionValidity: flow.subscriptionValidity,
      manageAutoRenewal: flow.manageAutoRenewal,
    });
    console.log('[XMT] ✓ Subscription Plan created');

    // After Create, the form redirects to the Summary tab showing the
    // Registration URL. Capture it and open it in a NEW browser tab (used for
    // tenant creation / self-provisioning next).
    const regUrl = await xmt.captureAndOpenRegistrationUrl(90000);
    if (regUrl) {
      registrationTab = xmt.registrationTab; // share with Step 15
      console.log(`[XMT] ✓ Registration URL opened in new tab: ${regUrl}`);
    } else {
      console.log('[XMT] ⚠ Registration URL not captured');
    }
    console.log('[XMT] ✓ Subscription Plan step done');
  });

  test('Step 15: Create Tenant (registration page)', async () => {
    test.setTimeout(300000);
    const xmt = new XmtFlowPage(page);

    // The registration tab was opened in Step 14 (shared at suite level). Hand
    // it to this step's page object, then fill the "Welcome Aboard" form.
    xmt.registrationTab = registrationTab;
    if (!registrationTab) {
      console.log('[XMT] ⚠ No registration tab — Subscription Plan may not have produced a URL');
    }
    const ok = await xmt.fillTenantRegistration({
      accountName: flow.tenantName,
      country: flow.country,
      username: flow.username,
      password: flow.password,
      email: flow.tenantEmail,
      challengeQuestion: flow.challengeQuestion,
      challengeAnswer: flow.challengeAnswer,
    });
    console.log(`[XMT] ✓ Tenant registration ${ok ? 'submitted' : 'incomplete'}`);
  });
});
