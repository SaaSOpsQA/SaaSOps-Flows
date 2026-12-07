import { Page } from '@playwright/test';
import * as path from 'path';
import { FlowPage } from '../flow.page';
import { FlowStepDef } from '../flow.types';

/**
 * ScriptsPage — Add Scripts/Config Files step.
 */
export class ScriptsPage extends FlowPage {
  // ─── Step 10: Create Snapshot ────────────────────────────────────────────────

  /**
   * Fill the snapshot name (if a field exists) and click the Create/Proceed
   * button to start snapshot creation. Snapshot creation runs asynchronously,
   * so we wait for it to finish (node-5 Completed or a success indicator)
   * before returning. Keeps the browser alive during the process.
   *
   * @param snapshotName - snapshot name from the sheet (e.g. "XMT_Snapshot")
   */
  /**
   * Detect whether the currently-displayed page is the "Add Scripts/Config
   * Files" page or the "Create Snapshot" page (the app may skip Add Scripts and
   * jump straight to Snapshot). Returns 'add-scripts' | 'snapshot' | 'unknown'.
   */
  async detectScriptsOrSnapshotPage(): Promise<'add-scripts' | 'snapshot' | 'unknown'> {
    await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    await this.waitDomSettled(200, 500);
    const kind = await this.page.evaluate(() => {
      const body = document.body.innerText;
      const lower = body.toLowerCase();

      // Snapshot page markers
      const isSnapshot = lower.includes('create snapshot')
        || lower.includes('snapshot name')
        || (lower.includes('snapshot') && /create snapshot/i.test(body));

      // Add Scripts page markers (Add Script button / script table)
      const hasAddScript = Array.from(document.querySelectorAll('button, a'))
        .some(el => /add script/i.test(el.textContent || ''));
      const isAddScripts = hasAddScript
        || lower.includes('scripts/config')
        || lower.includes('add scripts')
        || lower.includes('config files');

      // Prefer Add Scripts if its Add Script button is present; else Snapshot
      if (isAddScripts && hasAddScript) return 'add-scripts';
      if (isSnapshot) return 'snapshot';
      if (isAddScripts) return 'add-scripts';
      return 'unknown';
    });
    this.log(`Scripts/Snapshot page detected: "${kind}"`);
    return kind as 'add-scripts' | 'snapshot' | 'unknown';
  }

  /**
   * Returns true if a script row already exists in the SCRIPTS table on the
   * Add Scripts page (so we don't add a duplicate on re-runs).
   */
  async isScriptAlreadyUploaded(): Promise<boolean> {
    await this.waitDomSettled(300, 800);
    const exists = await this.page.evaluate(() => {
      const body = document.body.innerText;
      // The SCRIPTS table shows column headers and a data row with a .zip file.
      const hasTable = /SCRIPT NAME/i.test(body) && /FILE NAME/i.test(body);
      const hasZipRow = /\.zip/i.test(body);
      // A data row (not just the header) exists if there's a .zip reference.
      return hasTable && hasZipRow;
    }).catch(() => false);
    this.log(`Script already uploaded: ${exists}`);
    return exists;
  }

  /**
   * Add a script on the "Add Scripts/Config Files" page:
   *  1. Click "Add Script"
   *  2. Enter the script name
   *  3. Choose script type = "init" (or provided type)
   *  4. Verify the node is selected in the dropdown; select it if not
   *  5. Click "Upload Script" and upload the zip from test-data
   *  6. Enter the description
   *  7. Click "Add"
   */
  async addScript(opts: {
    scriptName: string;
    scriptType: string;
    scriptNode: string;
    scriptFile: string;
    description: string;
  }): Promise<void> {
    this.log(`Adding script "${opts.scriptName}" (type: ${opts.scriptType})`);

    // 1. Click "Add Script"
    const addScriptBtn = this.page.locator(
      'button:has-text("Add Script"), a:has-text("Add Script"), :text-is("Add Script")'
    ).first();
    // Wait for the Add Script button to appear instead of a blind 1.5s sleep.
    await addScriptBtn.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    if (await addScriptBtn.isVisible().catch(() => false)) {
      await addScriptBtn.scrollIntoViewIfNeeded().catch(() => {});
      await addScriptBtn.click({ force: true });
      await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await this.waitDomSettled(300, 800);
    } else {
      this.log('⚠ "Add Script" button not found');
    }

    // 2. Enter script name
    if (opts.scriptName) {
      await this.tryFillByPlaceholderOrLabel(
        ['input[placeholder*="Script Name"], input[placeholder*="script name"], input[placeholder*="name"]'],
        'Script Name',
        opts.scriptName
      );
    }

    // 3. Choose script type (e.g. "init")
    if (opts.scriptType) {
      await this.selectScriptType(opts.scriptType);
    }

    // 4. Verify a node is selected in the node dropdown; if not, select one
    await this.ensureScriptNodeSelected(opts.scriptNode);

    // Resolve the uploaded file name up-front (used in the description template).
    const resolvedFile = this.resolveScriptFilePath(opts.scriptFile);
    const uploadedFileName = resolvedFile ? path.basename(resolvedFile) : opts.scriptFile;

    // 5. Enter DESCRIPTION BEFORE uploading the file. On this environment the
    //    dropzone upload can auto-submit/close the dialog, so we fill the
    //    description (and other text fields) while the dialog is guaranteed
    //    open, then upload last.
    if (opts.description) {
      const resolvedDescription = this.resolveDescriptionTemplate(opts.description, {
        scriptFileName: uploadedFileName,
        scriptName: opts.scriptName,
        scriptType: opts.scriptType,
        scriptNode: opts.scriptNode,
      });
      this.log(`Description resolved: "${resolvedDescription}"`);
      await this.fillScriptDescription(resolvedDescription);
    }

    // 6. Upload the script file (LAST, since it may trigger a submit).
    if (resolvedFile) {
      await this.uploadScriptFile(resolvedFile);
    } else {
      this.log(`⚠ Script file "${opts.scriptFile}" not found in test-data`);
    }

    // 7. Click "Add"
    // 7. Click "Add"/"Save" to submit — UNLESS the dialog already closed (the
    //    upload may auto-submit on this environment).
    // Check by looking for a dialog/modal container with a submit button.
    const dialogContainer = this.page.locator(
      '.MuiDialog-root, .MuiDrawer-root, [role="dialog"], [role="alertdialog"]'
    ).last();
    const dialogVisible = await dialogContainer.isVisible().catch(() => false);
    if (!dialogVisible) {
      this.log('  Script dialog already closed (upload auto-submitted) — no Add click needed');
      await this.waitDomSettled(300, 800);
      return;
    }
    // Scope to the dialog container to avoid matching the "+ Add Script" page button.
    const addBtn = dialogContainer.locator('button').filter({ hasText: /^(add|save)$/i }).last();
    const start = Date.now();
    while (Date.now() - start < 30000) {
      const visible = await addBtn.isVisible().catch(() => false);
      const enabled = visible ? await addBtn.isEnabled().catch(() => false) : false;
      if (visible && enabled) {
        await addBtn.scrollIntoViewIfNeeded().catch(() => {});
        await addBtn.click({ force: true });
        this.log('✓ Add/Save clicked — script added');
        break;
      }
      await this.waitDomSettled(400, 2000);
    }
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await this.waitDomSettled(300, 800);
    // Verify the script row actually appeared in the table.
    const added = await this.page.evaluate(() =>
      /SCRIPT NAME/i.test(document.body.innerText) && !/No scripts to display/i.test(document.body.innerText)
    ).catch(() => false);
    this.log(added ? '✓ Script row confirmed in table' : '⚠ Script row NOT found — script may not have been saved');
  }

  /**
   * Resolve template variables in a description string.
   *
   * Supports ${...} placeholders, matched case-insensitively and ignoring
   * spaces/underscores, e.g. all of these map to the uploaded script file name:
   *   ${Script file name}, ${script_file_name}, ${ScriptFileName}, ${scriptFile}
   *
   * Example: "${Script file name} script uploaded"
   *        → "successscript.zip script uploaded"
   */
  protected resolveDescriptionTemplate(template: string, vars: {
    scriptFileName: string;
    scriptName: string;
    scriptType: string;
    scriptNode: string;
  }): string {
    // Normalize a key by removing spaces/underscores and lowercasing
    const norm = (s: string) => s.replace(/[\s_]+/g, '').toLowerCase();

    // Map of normalized placeholder names → values
    const lookup: Record<string, string> = {
      [norm('script file name')]: vars.scriptFileName,
      [norm('scriptfile')]: vars.scriptFileName,
      [norm('filename')]: vars.scriptFileName,
      [norm('script name')]: vars.scriptName,
      [norm('scriptname')]: vars.scriptName,
      [norm('script type')]: vars.scriptType,
      [norm('scripttype')]: vars.scriptType,
      [norm('script node')]: vars.scriptNode,
      [norm('scriptnode')]: vars.scriptNode,
      [norm('node')]: vars.scriptNode,
    };

    return template.replace(/\$\{([^}]*)\}/g, (match, inner) => {
      const key = norm(String(inner));
      const value = lookup[key];
      if (value !== undefined && value !== '') return value;
      // Unknown variable — leave the placeholder as-is
      this.log(`⚠ Unknown description variable "${match}" — left unchanged`);
      return match;
    });
  }

  /** Select the script type (e.g. "init") from its dropdown. */
  protected async selectScriptType(scriptType: string): Promise<void> {
    this.log(`Selecting script type "${scriptType}"`);
    // Try an MUI select / native select. Open the type dropdown and pick the option.
    const typeDropdown = this.page.locator(
      'div.MuiSelect-select, [class*="MuiSelect-select"], select'
    ).first();
    if (await typeDropdown.isVisible().catch(() => false)) {
      await typeDropdown.click({ force: true });
      await this.waitDomSettled(200, 500);
      const option = this.page.locator(
        `li[role="option"]:text-is("${scriptType}"), [role="option"]:has-text("${scriptType}"), option:has-text("${scriptType}")`
      ).first();
      if (await option.isVisible().catch(() => false)) {
        await option.click();
        await this.waitDomSettled(200, 500);
        this.log(`✓ Script type "${scriptType}" selected`);
      } else {
        await this.page.keyboard.press('Escape').catch(() => {});
        this.log(`⚠ Script type option "${scriptType}" not found`);
      }
    }
  }

  /**
   * Ensure a node is selected in the script's node dropdown. If the dropdown
   * already has a value, leave it. Otherwise select the provided node (or the
   * first available option).
   */
  protected async ensureScriptNodeSelected(preferredNode: string): Promise<void> {
    this.log('Verifying node selection in script node dropdown');

    // Find a node dropdown (the 2nd MuiSelect, since the 1st is usually type).
    const dropdowns = this.page.locator('div.MuiSelect-select, [class*="MuiSelect-select"]');
    const count = await dropdowns.count().catch(() => 0);
    // Pick the last dropdown as the node selector (type is typically first)
    const nodeDropdown = count > 1 ? dropdowns.nth(count - 1) : dropdowns.first();

    if (!(await nodeDropdown.isVisible().catch(() => false))) {
      this.log('⚠ Node dropdown not visible — skipping node selection');
      return;
    }

    const currentText = ((await nodeDropdown.textContent().catch(() => '')) ?? '').trim();
    const alreadySelected = currentText.length > 0
      && !/select|choose|node/i.test(currentText);

    if (alreadySelected) {
      this.log(`✓ Node already selected: "${currentText}"`);
      return;
    }

    // Open and select the preferred node, or the first real option
    await nodeDropdown.click({ force: true });
    await this.waitDomSettled(200, 500);

    let option = preferredNode
      ? this.page.locator(`li[role="option"]:has-text("${preferredNode}"), [role="option"]:has-text("${preferredNode}")`).first()
      : this.page.locator('li[role="option"], [role="option"]').first();

    if (!(await option.isVisible().catch(() => false))) {
      // Fall back to the first available option
      option = this.page.locator('li[role="option"], [role="option"]').first();
    }

    if (await option.isVisible().catch(() => false)) {
      const picked = ((await option.textContent().catch(() => '')) ?? '').trim();
      await option.click();
      await this.waitDomSettled(200, 500);
      this.log(`✓ Node selected: "${picked}"`);
    } else {
      await this.page.keyboard.press('Escape').catch(() => {});
      this.log('⚠ No node options available');
    }
  }
}
