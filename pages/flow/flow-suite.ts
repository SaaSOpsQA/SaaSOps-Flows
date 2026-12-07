import { Page } from '@playwright/test';
import { FlowStepDef } from './flow.types';
import { FlowPage } from './flow.page';
import { ProfilePage } from './steps/profile.page';
import { CloudAccountPage } from './steps/cloud-account.page';
import { BlueprintPage } from './steps/blueprint.page';
import { SaasOpsSetupPage } from './steps/saasops-setup.page';
import { ScriptsPage } from './steps/scripts.page';
import { LifecyclePluginPage } from './steps/lifecycle-plugin.page';
import { SnapshotPage } from './steps/snapshot.page';
import { SaasBoxPage } from './steps/saasbox.page';
import { StreamUbbPage } from './steps/stream-ubb.page';
import { SubscriptionPlanStepPage } from './steps/subscription-plan-step.page';
import { TenantRegistrationPage } from './steps/tenant-registration.page';

/**
 * FlowSuite — one object that exposes every reusable flow-step page object for
 * a given flow definition.
 *
 *   const flow = new FlowSuite(page, MY_FLOW_STEPS);
 *   await flow.diagram.ensureOnFlowDiagram();
 *   await flow.snapshot.createSnapshot('snap-1');
 *
 * All step pages share the same browser `Page` (and the same node-status
 * cache), so they can be mixed freely in any order. To build a NEW flow, reuse
 * the steps it has in common with existing flows and add new step pages only
 * for what is genuinely new.
 */
export class FlowSuite {
  /** Flow-diagram engine: node status, resume point, open/close sections. */
  readonly diagram: FlowPage;
  readonly profile: ProfilePage;
  readonly cloud: CloudAccountPage;
  readonly blueprint: BlueprintPage;
  readonly saasOps: SaasOpsSetupPage;
  readonly scripts: ScriptsPage;
  readonly lifecycle: LifecyclePluginPage;
  readonly snapshot: SnapshotPage;
  readonly saasBox: SaasBoxPage;
  readonly stream: StreamUbbPage;
  readonly subscriptionPlan: SubscriptionPlanStepPage;
  readonly tenant: TenantRegistrationPage;

  constructor(readonly page: Page, readonly steps: FlowStepDef[]) {
    this.diagram = new FlowPage(page, steps);
    this.profile = new ProfilePage(page, steps);
    this.cloud = new CloudAccountPage(page, steps);
    this.blueprint = new BlueprintPage(page, steps);
    this.saasOps = new SaasOpsSetupPage(page, steps);
    this.scripts = new ScriptsPage(page, steps);
    this.lifecycle = new LifecyclePluginPage(page, steps);
    this.snapshot = new SnapshotPage(page, steps);
    this.saasBox = new SaasBoxPage(page, steps);
    this.stream = new StreamUbbPage(page, steps);
    this.subscriptionPlan = new SubscriptionPlanStepPage(page, steps);
    this.tenant = new TenantRegistrationPage(page, steps);
  }
}
