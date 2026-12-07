import { Page } from '@playwright/test';
import { FlowPage } from '../flow.page';
import { FlowStepDef } from '../flow.types';

/**
 * BlueprintPage — Blueprint / Proceed handling between steps.
 */
export class BlueprintPage extends FlowPage {
  /**
   * On the Blueprint section: WAIT for the "Proceed" button to become ENABLED
   * (blueprint generation finished) — but do NOT click it. Returns true once
   * Proceed is enabled. Used before clicking the Add Scripts node.
   */
  async waitForBlueprintProceedEnabled(timeoutMs: number = 600000): Promise<boolean> {
    this.log('Blueprint — waiting for Proceed button to become ENABLED (will NOT click it)');
    const proceedBtn = this.page.locator('button:has-text("Proceed"), button:has-text("Next")').last();
    const ready = await this.waitUntil(async () => {
      const visible = await proceedBtn.isVisible().catch(() => false);
      if (!visible) return false;
      // Enabled = not disabled attr/class and not low-opacity/pointer-none.
      return await proceedBtn.evaluate((el) => {
        const b = el as HTMLButtonElement;
        if (b.disabled) return false;
        if (b.getAttribute('aria-disabled') === 'true') return false;
        const cls = (b.className || '').toString().toLowerCase();
        if (/disabled|mui-disabled/.test(cls)) return false;
        const st = getComputedStyle(b);
        if (st.pointerEvents === 'none') return false;
        if (parseFloat(st.opacity || '1') < 0.6) return false;
        return true;
      }).catch(() => false);
    }, timeoutMs, 1000);
    this.log(ready ? '✓ Blueprint Proceed is enabled' : '⚠ Blueprint Proceed never enabled within timeout');
    return ready;
  }

  /**
   * After the agent-install Proceed, the app navigates DIRECTLY to the Blueprint
   * page ("Generate Blueprint & Config Variant"). Wait for the Blueprint page OR
   * the flow diagram — whichever appears first. Returns 'blueprint', 'diagram',
   * or 'unknown'. Condition-based (no fixed sleep); resolves immediately on the
   * first signal so there's no delay waiting for the wrong screen.
   */
  async waitForBlueprintOrDiagram(timeoutMs: number = 120000): Promise<string> {
    let result = 'unknown';
    await this.waitUntil(async () => {
      // IMPORTANT: React Flow keeps the diagram MOUNTED even when the Blueprint
      // DETAIL PANEL is open (the panel is a sibling of the diagram, not a
      // full-page replacement). So "nodes present" does NOT mean we're on the
      // bare diagram. Decide using the PANEL text (which excludes node cards):
      //   - Blueprint panel open  → 'blueprint'
      //   - No detail panel open  → 'diagram' (only if nodes are present)
      const panelBody = (await this.panelBodyText()).toLowerCase();
      const hasBlueprintPanel =
        /available config variant|config variant name|saas\/marketplace blueprint name|generate the blueprint and configuration variant/.test(panelBody) ||
        (/generate blueprint & config variant/.test(panelBody) &&
          await this.page.locator('button:has-text("Proceed"), button:has-text("Next")').last().isVisible().catch(() => false));
      if (hasBlueprintPanel) {
        result = 'blueprint';
        return true;
      }
      const hasNodes = await this.page.locator('[data-id^="node-"]').first().isVisible().catch(() => false);
      const anyPanel = await this.isAnySectionPanelOpen();
      if (hasNodes && !anyPanel) {
        result = 'diagram';
        return true;
      }
      result = '';
      return false;
    }, timeoutMs, 400);
    return result || 'unknown';
  }
}
