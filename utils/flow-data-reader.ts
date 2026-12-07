import * as XLSX from 'xlsx';
import * as path from 'path';
import * as fs from 'fs';

/**
 * Structured flow data for a single flow column (XMT / VT / ServiceNode).
 */
export interface FlowData {
  // Flow Selection
  flowType: string;
  subFlow: string;

  // Profile Creation
  groupName: string;
  applicationName: string;

  // Register Cloud Account
  cloudProvider: string;
  cloudAccountName: string;
  authenticationMethod: string;
  vmName: string;
  vmInstanceId: string;

  // Setup SaaSOps Service
  activateSaasOpsService: string;

  // Blueprint
  blueprintProceed: string;

  // Add Scripts
  scriptFileName: string;
  scriptName: string;
  scriptType: string;
  scriptNode: string;
  scriptDescription: string;

  // Create Snapshot
  snapshotName: string;

  // SaaSBox
  saasBoxName: string;
  saasBoxVersion: string;
  applicationPort: string;
  applicationContext: string;

  // Stream & UBB
  streamDisplayName: string;
  streamFrequency: string;
  streamType: string;
  // Stream Field
  fieldType: string;
  fieldName: string;
  fieldDisplayName: string;
  // Stream Rule
  ruleName: string;
  ruleFrequency: string;
  ruleAggregation: string;
  ruleUnitField: string;
  ruleUsageReduction: string;
  ruleCumulativeQuantize: string;
  ruleNotifications: string;
  // Stream Notification
  notificationName: string;
  notificationThreshold: string;
  notificationCondition: string;
  notificationUnitField: string;
  // Stream Metering
  meteringName: string;
  meteringType: string;
  meteringChargeModel: string;
  meteringStart: string;
  meteringEnd: string;
  meteringPrice: string;
  invoiceDisplayName: string;
  // Stream Monitoring
  monitoringScript: string;

  // Tenant Lifecycle Plugin (script file per action)
  pluginTenantCreate: string;
  pluginTenantDelete: string;
  pluginTenantActivate: string;
  pluginTenantDeactivate: string;
  pluginSubscriptionUpgrade: string;
  pluginSubscriptionUpdate: string;

  // Subscription Plan
  publishmentName: string;
  subscriptionPlanName: string;
  planDescription: string;
  marketplaceCategory: string;
  billingMethod: string;
  paymentGateway: string;
  currency: string;
  setupFee: string;
  recurringPeriod: string;
  recurringCost: string;
  billingPeriodEndDate: string;
  refundPolicy: string;
  subscriptionValidity: string;
  manageAutoRenewal: string;

  // Create Tenant
  subscriptionUrl: string;
  tenantName: string;
  tenantEmail: string;
  country: string;
  username: string;
  password: string;
  challengeQuestion: string;
  challengeAnswer: string;
}

/**
 * Cloud account (Azure) details from the CloudAccount sheet.
 */
export interface CloudAccountData {
  tenantId: string;
  clientId: string;
  secretKey: string;
  subscriptionId: string;
  objectId: string;
  endpoint: string;
  secretValue: string;
  secretId: string;
}

export type FlowColumn = 'XMT' | 'VT' | 'ServiceNode';

/**
 * FlowDataReader — reads test-data/flow-data.xlsx
 *
 * The FlowData sheet has: Field Name | XMT | VT | ServiceNode columns.
 * The CloudAccount sheet has: Field Name | Value.
 *
 * Usage:
 *   const data = FlowDataReader.readFlow('XMT');
 *   const cloud = FlowDataReader.readCloudAccount();
 */
export class FlowDataReader {
  private static readonly FILE_PATH = path.resolve(process.cwd(), 'test-data', 'flow-data.xlsx');

  /**
   * Read all fields for a specific flow column into a structured FlowData object.
   */
  static readFlow(flow: FlowColumn = 'XMT'): FlowData {
    const map = this.readFieldMap('FlowData', flow);

    return {
      flowType: map['Flow Type'] ?? '',
      subFlow: map['Sub Flow'] ?? '',

      groupName: map['Group Name'] ?? '',
      applicationName: map['Application Name'] ?? '',

      cloudProvider: map['Cloud Provider'] ?? 'Azure',
      cloudAccountName: map['Cloud Account Name'] ?? '',
      authenticationMethod: map['Authentication Method'] ?? 'Conventional',
      vmName: map['VM Name'] ?? '',
      vmInstanceId: map['VM Instance ID'] ?? '',

      activateSaasOpsService: map['Activate SaaSOps Service'] ?? 'true',
      blueprintProceed: map['Blueprint Proceed'] ?? 'true',
      scriptFileName: map['Script File Name'] ?? '',
      scriptName: map['Script Name'] ?? 'init_script',
      scriptType: map['Script Type'] ?? 'init',
      scriptNode: map['Script Node'] ?? '',
      scriptDescription: map['Script Description'] ?? '${Script file name} script uploaded',
      snapshotName: map['Snapshot Name'] ?? '',

      saasBoxName: map['SaaSBox Name'] ?? '',
      saasBoxVersion: map['SaaSBox Version'] ?? 'default',
      applicationPort: map['Application Port'] ?? '',
      applicationContext: map['Application Context'] ?? '',

      // Stream & UBB — read within the "Stream & UBB" section only, because the
      // sheet has multiple "Frequency" rows (Stream's and Metering's). Section
      // reading avoids picking the wrong one.
      streamDisplayName: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['Stream Name', 'Display Name']) || '',
      streamFrequency: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['Frequency']) || '05 Minutes',
      streamType: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['Stream type', 'Stream Type']) || 'KB Stream',

      fieldType: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['field type', 'Field Type']) || 'Integer',
      fieldName: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['field Name', 'Field Name']) || '',
      fieldDisplayName: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['field Display Name', 'Field Display Name']) || '',

      ruleName: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['Rule Name']) || '',
      ruleFrequency: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['Frequency'], 'Rule') || '',
      ruleAggregation: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['Aggregation']) || '',
      ruleUnitField: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['Unit Field']) || '',
      ruleUsageReduction: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['Usage Reduction (%)', 'Usage Reduction']) || '0',
      ruleCumulativeQuantize: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['Cumulative Quantize']) || 'NO',
      ruleNotifications: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['Notifications']) || 'NO',

      notificationName: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['Notification Name']) || '',
      notificationThreshold: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['Threshold Limit']) || '',
      notificationCondition: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['Condition']) || '>=',
      notificationUnitField: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['Unit Field'], 'Notification') || '',

      meteringName: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['metering Name', 'Metering Name']) || '',
      meteringType: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['TYPE', 'Type']) || '',
      meteringChargeModel: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['CHARGE MODEL', 'Charge Model']) || '',
      meteringStart: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['Start']) || '',
      meteringEnd: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['End']) || '',
      meteringPrice: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['Price']) || '',
      invoiceDisplayName: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['Invoice Display Name']) || '',

      monitoringScript: this.readFieldInSection('FlowData', flow, 'Stream & UBB', ['Upload script', 'Monitoring Script']) || '',

      pluginTenantCreate: map['Tenant Create'] ?? '',
      pluginTenantDelete: map['Tenant Delete'] ?? '',
      pluginTenantActivate: map['Tenant Activate'] ?? '',
      pluginTenantDeactivate: map['Tenant Deactivate'] ?? '',
      pluginSubscriptionUpgrade: map['Subscription upgrade'] ?? '',
      pluginSubscriptionUpdate: map['subscription update'] ?? '',

      publishmentName: map['Publishment Name'] ?? '',
      subscriptionPlanName: map['Subscription Plan Name'] ?? '',
      planDescription: map['Plan Description'] ?? '',
      marketplaceCategory: map['Marketplace Category'] ?? '',
      billingMethod: map['Billing Method'] ?? '',
      paymentGateway: map['Payment Gateway'] ?? '',
      currency: map['Currency'] ?? '',
      setupFee: map['Setup Fee'] ?? '0',
      recurringPeriod: map['Recurring Period'] ?? '',
      recurringCost: map['Recurring Cost'] ?? '0',
      billingPeriodEndDate: map['Billing Period End Date'] ?? '',
      refundPolicy: map['Refund Policy'] ?? '',
      subscriptionValidity: map['Subscription Validity'] ?? '',
      manageAutoRenewal: map['Manage Auto-Renewal'] ?? '',

      // Create Tenant — read within the "Create Tenant" section (field names:
      // Account Name, Country, Username/email, Password/confirm password, ...).
      subscriptionUrl: this.readFieldInSection('FlowData', flow, 'Create Tenant', ['Subscription URL']) || '',
      tenantName: this.readFieldInSection('FlowData', flow, 'Create Tenant', ['Account Name', 'Tenant Name']) || '',
      tenantEmail: this.readFieldInSection('FlowData', flow, 'Create Tenant', ['Username/email', 'Tenant Email', 'Email']) || '',
      country: this.readFieldInSection('FlowData', flow, 'Create Tenant', ['Country']) || '',
      username: this.readFieldInSection('FlowData', flow, 'Create Tenant', ['Username/email', 'Username']) || '',
      password: this.readFieldInSection('FlowData', flow, 'Create Tenant', ['Password/confirm password', 'Password']) || '',
      challengeQuestion: this.readFieldInSection('FlowData', flow, 'Create Tenant', ['Challenge Question']) || '',
      challengeAnswer: this.readFieldInSection('FlowData', flow, 'Create Tenant', ['Challenge Answer']) || '',
    };
  }

  /**
   * Read the previously-saved profile name for a flow (from a state file).
   * Returns empty string if not saved yet.
   */
  static readSavedProfileName(flow: FlowColumn = 'XMT'): string {
    const stateFile = path.resolve(process.cwd(), 'test-data', '.profile-state.json');
    if (!fs.existsSync(stateFile)) return '';
    try {
      const state = JSON.parse(fs.readFileSync(stateFile, 'utf-8'));
      return state[flow] ?? '';
    } catch {
      return '';
    }
  }

  /**
   * Save the created/opened profile name for a flow so future runs reuse it.
   */
  static saveProfileName(flow: FlowColumn, profileName: string): void {
    const stateFile = path.resolve(process.cwd(), 'test-data', '.profile-state.json');
    let state: Record<string, string> = {};
    if (fs.existsSync(stateFile)) {
      try {
        state = JSON.parse(fs.readFileSync(stateFile, 'utf-8'));
      } catch {
        state = {};
      }
    }
    state[flow] = profileName;
    fs.writeFileSync(stateFile, JSON.stringify(state, null, 2), 'utf-8');
  }

  /**
   * Read Azure cloud account details from the CloudAccount sheet.
   * Field names in the sheet use colons (e.g. "Tenant ID:").
   */
  static readCloudAccount(): CloudAccountData {
    const map = this.readValueMap('CloudAccount');

    // Normalize keys — strip trailing colons and whitespace
    const norm: Record<string, string> = {};
    for (const [k, v] of Object.entries(map)) {
      norm[k.replace(/:$/, '').trim()] = v;
    }

    return {
      tenantId: norm['Tenant ID'] ?? '',
      clientId: norm['Client ID'] ?? '',
      secretKey: norm['Secret Key'] ?? '',
      subscriptionId: norm['Subscription ID'] ?? '',
      objectId: norm['Object ID'] ?? '',
      endpoint: norm['End Point'] ?? norm['Endpoint'] ?? 'https://management.azure.com',
      secretValue: norm['Secret Value'] ?? '',
      secretId: norm['Secret id'] ?? norm['Secret Id'] ?? '',
    };
  }

  /**
   * Read the ordered list of flow step names to execute, from the sheet.
   *
   * Looks for a "StepOrder" sheet (one column of step names, top to bottom).
   * If that sheet doesn't exist, falls back to a "Step Order" row in the
   * FlowData sheet whose value is a comma/pipe/newline-separated list.
   * If neither is present, returns [] (caller uses its default order).
   *
   * Example StepOrder sheet column:
   *   Register Cloud Account
   *   Setup SaaSOps Service
   *   Generate Blueprint & Config Variant
   *   Add Scripts/Config Files
   *   Create Snapshot
   *   Tenant Lifecycle Plugin
   *   SaaSBox
   *   Stream & UBB
   *   Subscription Plan
   *   Tenants
   */
  static readStepOrder(flow: FlowColumn = 'XMT'): string[] {
    this.assertFileExists();
    const wb = XLSX.readFile(this.FILE_PATH);

    // 1. Dedicated "StepOrder" sheet (first column = ordered step names)
    const orderSheet = wb.Sheets['StepOrder'] ?? wb.Sheets['Step Order'] ?? wb.Sheets['Flow Order'];
    if (orderSheet) {
      const rows = XLSX.utils.sheet_to_json<string[]>(orderSheet, { header: 1, defval: '' }) as (string | number)[][];
      const names: string[] = [];
      // Determine which column holds this flow's order (header match) or col 0.
      let col = 0;
      if (rows.length > 0) {
        const header = rows[0].map(String);
        const idx = header.indexOf(flow);
        if (idx >= 0) col = idx;
      }
      const startRow = col > 0 ? 1 : 0; // skip header if using a flow column
      for (let i = startRow; i < rows.length; i++) {
        const v = String(rows[i][col] ?? '').trim();
        if (v && !/^step\s*order$/i.test(v) && !v.startsWith('▼')) names.push(v);
      }
      if (names.length > 0) return names;
    }

    // 2. "Step Order" field in the FlowData sheet (delimited list)
    const map = this.readFieldMap('FlowData', flow);
    const raw = map['Step Order'] ?? map['Flow Order'] ?? '';
    if (raw) {
      return raw.split(/[,|\n;]+/).map(s => s.trim()).filter(Boolean);
    }

    return [];
  }

  /** Cloud provider (from FlowData sheet) */
  static readCloudProvider(flow: FlowColumn = 'XMT'): string {
    const map = this.readFieldMap('FlowData', flow);
    return map['Cloud Provider'] ?? 'Azure';
  }

  /** Cloud account name (from FlowData sheet) */
  static readCloudAccountName(flow: FlowColumn = 'XMT'): string {
    const map = this.readFieldMap('FlowData', flow);
    return map['Cloud Account Name'] ?? '';
  }

  // ─── Private Helpers ───────────────────────────────────────────────────────

  private static assertFileExists(): void {
    if (!fs.existsSync(this.FILE_PATH)) {
      throw new Error(`[FlowDataReader] File not found: ${this.FILE_PATH}`);
    }
  }

  /**
   * Read a field value WITHIN a named section of the FlowData sheet.
   *
   * Sections are marked by header rows (e.g. "▼ Stream & UBB" or "Stream &
   * UBB"). We scan from the matching section header until the next section
   * header, and return the first row whose field name matches one of
   * `fieldNames` (case/space tolerant). Avoids collisions when the same field
   * name (e.g. "Frequency") appears in multiple sections.
   */
  private static readFieldInSection(
    sheetName: string,
    flow: FlowColumn,
    sectionName: string,
    fieldNames: string[],
    subAnchor?: string
  ): string {
    this.assertFileExists();
    const wb = XLSX.readFile(this.FILE_PATH);
    const ws = wb.Sheets[sheetName];
    if (!ws) return '';

    const rows = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1, defval: '' }) as (string | number)[][];
    if (rows.length === 0) return '';
    const header = rows[0].map(String);
    const col = header.indexOf(flow);
    if (col === -1) return '';

    const norm = (s: string) => s.replace(/^▼/, '').replace(/[\s_]+/g, ' ').trim().toLowerCase();
    const wantSection = norm(sectionName);
    const wantFields = fieldNames.map(norm);

    const isSectionHeader = (name: string, rowValues: (string | number)[]): boolean => {
      // A section header typically has a ▼ marker OR an empty value column.
      const raw = String(rowValues[0] || '');
      const val = String(rowValues[col] ?? '').trim();
      return raw.trim().startsWith('▼') || (val === '' && name.length > 0 && !/:$/.test(name));
    };

    const wantAnchor = subAnchor ? norm(subAnchor) : '';
    let inSection = false;
    let pastAnchor = !wantAnchor; // if no anchor, we're "past" it immediately
    for (let i = 1; i < rows.length; i++) {
      const name = String(rows[i][0] || '').trim();
      if (!name) continue;
      const n = norm(name);

      // Entering the wanted section
      if (n === wantSection || n.includes(wantSection) || wantSection.includes(n)) {
        if (isSectionHeader(name, rows[i]) || n === wantSection) { inSection = true; continue; }
      }

      // If a sub-anchor is specified (e.g. "Rule"), mark we're past it. Check
      // this BEFORE the section-header break so a sub-header row (empty value)
      // like "Rule" doesn't terminate the scan.
      if (inSection && wantAnchor && n === wantAnchor) {
        pastAnchor = true;
        continue;
      }

      // Leaving the section: a NEW main section header (but not our sub-anchor,
      // and not an inner sub-header we want to traverse). To be safe, only stop
      // on a recognized top-level section marker (starts with ▼) OR an empty-
      // value header that is NOT the sub-anchor and we've already matched past.
      if (inSection && isSectionHeader(name, rows[i]) && n !== wantAnchor) {
        const raw = String(rows[i][0] || '').trim();
        if (raw.startsWith('▼')) break; // definite next top-level section
        // Non-▼ empty-value rows are inner sub-headers (Stream/Rule/Notification
        // etc.) — keep scanning within the section rather than breaking.
      }

      if (inSection && pastAnchor && wantFields.includes(n)) {
        return String(rows[i][col] ?? '').trim();
      }
    }
    return '';
  }

  /**
   * Build a { fieldName: value } map from a sheet for a specific flow column.
   * Skips section header rows (starting with ▼).
   */
  private static readFieldMap(sheetName: string, flow: FlowColumn): Record<string, string> {
    this.assertFileExists();
    const wb = XLSX.readFile(this.FILE_PATH);
    const ws = wb.Sheets[sheetName];
    if (!ws) throw new Error(`[FlowDataReader] Sheet "${sheetName}" not found`);

    const rows = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1, defval: '' }) as (string | number)[][];
    const header = rows[0].map(String);
    const colIndex = header.indexOf(flow);
    if (colIndex === -1) throw new Error(`[FlowDataReader] Flow column "${flow}" not found`);

    const map: Record<string, string> = {};
    for (let i = 1; i < rows.length; i++) {
      const fieldName = String(rows[i][0] || '').trim();
      if (!fieldName || fieldName.startsWith('▼')) continue; // skip sections
      const value = rows[i][colIndex];
      map[fieldName] = value === undefined || value === null ? '' : String(value).trim();
    }
    return map;
  }

  /**
   * Build a { fieldName: value } map from a 2-column sheet (Field Name | Value).
   */
  private static readValueMap(sheetName: string): Record<string, string> {
    this.assertFileExists();
    const wb = XLSX.readFile(this.FILE_PATH);
    const ws = wb.Sheets[sheetName];
    if (!ws) throw new Error(`[FlowDataReader] Sheet "${sheetName}" not found`);

    const rows = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1, defval: '' }) as (string | number)[][];
    const map: Record<string, string> = {};
    for (let i = 1; i < rows.length; i++) {
      const fieldName = String(rows[i][0] || '').trim();
      if (!fieldName || fieldName.startsWith('▼')) continue;
      const value = rows[i][1];
      map[fieldName] = value === undefined || value === null ? '' : String(value).trim();
    }
    return map;
  }
}
