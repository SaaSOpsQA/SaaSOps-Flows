import { Page } from '@playwright/test';
import { FlowPage } from '../flow.page';
import { FlowStepDef } from '../flow.types';

/**
 * SaasBoxPage — SaaSBox step.
 */
export class SaasBoxPage extends FlowPage {
  // ─── Step 12: SaaSBox ─────────────────────────────────────────────────────────

  /**
   * Configure the SaaSBox: name, version, application port, application context,
   * then deploy. Deploy is an async operation, so we wait for it to complete.
   */
  /**
   * Ensure the SaaSBox configuration FORM is open (not the flow diagram).
   * Detects the form by its field labels / headings. If still on the diagram,
   * reopens node-7 up to `maxReopens` times. Returns true when the form is open.
   */
  protected async ensureSaasBoxFormOpen(maxReopens: number = 3): Promise<boolean> {
    for (let attempt = 0; attempt <= maxReopens; attempt++) {
      await this.waitDomSettled(200, 500);
      const open = await this.page.evaluate(() => {
        const body = document.body.innerText;
        // React Flow keeps the diagram mounted, so DON'T use "!onDiagram".
        // The SaaSBox form is identified by its own field labels/headings.
        return /saasbox name/i.test(body)
          || /application port/i.test(body)
          || /application context/i.test(body)
          || (/saasbox/i.test(body) && (/deploy/i.test(body) || /version/i.test(body)));
      }).catch(() => false);

      if (open) {
        if (attempt > 0) this.log('✓ SaaSBox form open after reopen');
        return true;
      }

      this.log(`SaaSBox form not open (attempt ${attempt + 1}/${maxReopens + 1})`);
      if (attempt < maxReopens) {
        await this.returnToFlowDiagram(30000);
        await this.waitDomSettled(200, 500);
        await this.clickFlowNodeSetup('node-7', 'SaaSBox');
        await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
        await this.waitDomSettled(300, 800);
      }
    }
    return false;
  }

  async configureSaasBox(cfg: {
    name: string;
    version: string;
    port: string;
    context: string;
  }): Promise<void> {
    this.log(`Configuring SaaSBox — name:"${cfg.name}" version:"${cfg.version}" port:"${cfg.port}" context:"${cfg.context}"`);
    await this.waitDomSettled(300, 800);

    // GUARD: make sure the SaaSBox FORM is actually open before filling anything.
    // If we're still on the flow diagram (node didn't open), do NOT fill — that
    // would type into the global search box. Retry opening node-7 up to 3 times.
    const formReady = await this.ensureSaasBoxFormOpen(3);
    if (!formReady) {
      throw new Error('[XmtFlowPage] SaaSBox form did not open — aborting to avoid typing into the global search box');
    }

    // SaaSBox name
    if (cfg.name) {
      const nameFilled = await this.tryFillByPlaceholderOrLabel(
        ['input[placeholder*="SaaSBox"], input[placeholder*="Box Name"]'],
        'SaaSBox Name',
        cfg.name
      );
      if (!nameFilled) this.log('⚠ SaaSBox name field not found');
    }

    // Version (often a dropdown defaulting to "default")
    if (cfg.version && cfg.version.toLowerCase() !== 'default') {
      await this.selectDropdownByValue(cfg.version).catch(() => {});
    }

    // Application Port
    if (cfg.port) {
      await this.tryFillByPlaceholderOrLabel(
        ['input[placeholder*="Port"], input[placeholder*="port"]'],
        'Application Port',
        cfg.port
      );
    }

    // Application Context
    if (cfg.context) {
      await this.tryFillByPlaceholderOrLabel(
        ['input[placeholder*="Context"], input[placeholder*="context"]'],
        'Application Context',
        cfg.context
      );
    }

    // Deploy / Proceed
    const deployBtn = this.page.locator(
      'button:has-text("Deploy"), button:has-text("Create SaaSBox"), button:has-text("Proceed"), button:has-text("Next")'
    ).last();
    const start = Date.now();
    while (Date.now() - start < 120000) {
      const visible = await deployBtn.isVisible().catch(() => false);
      const enabled = visible ? await deployBtn.isEnabled().catch(() => false) : false;
      if (visible && enabled) {
        await deployBtn.scrollIntoViewIfNeeded().catch(() => {});
        await deployBtn.click({ force: true });
        this.log('✓ SaaSBox deploy/proceed clicked');
        break;
      }
      await this.waitDomSettled(400, 3000);
    }
    await this.page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    await this.waitDomSettled(300, 800);

    // Deploy runs async — wait for completion. Keep browser alive.
    await this.waitForNodeCompletedOrDiagram('node-7', 15 * 60 * 1000);
  }
}
