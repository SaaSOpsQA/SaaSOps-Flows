import { FlowStepDef } from '../flow/flow.types';

/**
 * XMT (Multi-Tenant) flow definition — canonical step ORDER with label + diagram data-id.
 * To add a new flow, create a sibling file exporting its own FlowStepDef[].
 */
export const XMT_FLOW_STEPS: FlowStepDef[] = [
    { dataId: 'node-1', label: 'Register Cloud Account', keywords: ['register cloud'] },
    { dataId: 'node-2', label: 'Setup SaaSOps Service', keywords: ['setup saasops', 'saasops service'] },
    { dataId: 'node-3', label: 'Generate Blueprint & Config Variant', keywords: ['blueprint', 'config variant'] },
    { dataId: 'node-4', label: 'Add Scripts/Config Files', keywords: ['add scripts', 'config files', 'scripts/config'] },
    { dataId: 'node-5', label: 'Create Snapshot', keywords: ['create snapshot', 'snapshot'] },
    { dataId: 'node-6', label: 'Tenant Lifecycle Plugin', keywords: ['lifecycle plugin', 'tenant lifecycle'] },
    { dataId: 'node-7', label: 'SaaSBox', keywords: ['saasbox'] },
    // Stream & UBB runs BEFORE Subscription Plan in the actual flow, so it is
    // listed here (ahead of Subscription Plan) even though its data-id is node-12.
    { dataId: 'node-12', label: 'Stream & UBB', keywords: ['stream & ubb', 'stream and ubb', 'stream ubb'] },
    { dataId: 'node-8', label: 'Subscription Plan', keywords: ['subscription plan'] },
    { dataId: 'node-9', label: 'Tenants', keywords: ['tenants'] },
    { dataId: 'node-10', label: 'Reports', keywords: ['reports'] },
    { dataId: 'node-11', label: 'Invoice', keywords: ['invoice'] },
    { dataId: 'node-13', label: 'Observability', keywords: ['observability'] },
    { dataId: 'node-14', label: 'Reseller Setup', keywords: ['reseller setup', 'reseller'] },
    { dataId: 'node-15', label: 'AIFY', keywords: ['aify'] },
  ];
