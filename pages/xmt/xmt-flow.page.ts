import { Page } from '@playwright/test';
import { FlowSuite } from '../flow/flow-suite';
import { XMT_FLOW_STEPS } from './xmt-flow.steps';

/**
 * XmtFlowPage — the XMT (Onboard Existing Multi-Tenant SaaS Application &
 * Operations) flow. It is just the generic FlowSuite bound to the XMT step list.
 *
 * Step pages (see pages/flow/steps):
 *   profile · cloud · blueprint · saasOps · scripts · lifecycle · snapshot ·
 *   saasBox · stream · subscriptionPlan · tenant        (+ diagram engine)
 */
export class XmtFlowPage extends FlowSuite {
  constructor(page: Page) {
    super(page, XMT_FLOW_STEPS);
  }
}
