import * as XLSX from 'xlsx';
import * as path from 'path';
import * as fs from 'fs';

/**
 * Structured subscription plan data parsed from the Excel file.
 */
export interface SubscriptionPlanData {
  // General Information
  flowType: string;
  planName: string;
  description: string;
  marketplace: string;

  // Billing Setup
  billingMethod: string;
  paymentGateway: string;
  currency: string;
  setupFee: string;
  recurringPeriod: string;
  recurringCost: string;

  // Billing Options (toggles)
  billingPeriodEndDate: boolean;
  refundPolicy: boolean;
  subscriptionValidity: boolean;
  autoRenewal: boolean;

  // Trial/Validity sub-options
  trialPeriodDays: string;
  trialCost: string;
  validityPeriodDays: string;
  validityAction: string;

  // Feature Visibility
  visibility: string;
  startDate: string;
  endDate: string;

  // Feature Settings
  billingSummary: boolean;
  invoice: boolean;
  applyCoupon: boolean;
  billingAction: boolean;
  applicationOverview: boolean;
  applicationAccessDetails: boolean;
  allowTenantDeactivation: boolean;
  tenantSelfReactivation: boolean;
  subscriptionOverview: boolean;
  upgrade: boolean;
  unsubscribe: boolean;

  // Custom Metadata
  metadata: { name: string; value: string; requiredInQuery: boolean; showToTenant: boolean; showInEmail: boolean }[];

  // Metering / Pay-and-Use
  meteringType: string;
  payAndUseServices: { service: string; description: string; credits: string; amountPerUnit: string }[];

  // Add-ons
  addons: string;
}

/**
 * SubscriptionDataReader — Parses the "Subscription data.xlsx" Excel file
 * into structured SubscriptionPlanData objects.
 *
 * The Excel file has a complex layout with merged headers.
 * This reader specifically handles the AtlasIQ and MyEKC sheet formats.
 *
 * Usage:
 *   import { SubscriptionDataReader } from '../utils/subscription-data-reader';
 *   const plans = SubscriptionDataReader.readPlans('AtlasIQ');
 */
export class SubscriptionDataReader {
  private static readonly FILE_PATH = path.resolve(process.cwd(), 'test-data', 'Subscription data.xlsx');

  /**
   * Read all subscription plan data from a specific sheet.
   * @param sheetName - Sheet name ('AtlasIQ' or 'MyEKC')
   * @returns Array of parsed SubscriptionPlanData objects
   */
  static readPlans(sheetName: string = 'AtlasIQ'): SubscriptionPlanData[] {
    this.assertFileExists();
    const workbook = XLSX.readFile(this.FILE_PATH);

    if (!workbook.SheetNames.includes(sheetName)) {
      throw new Error(
        `[SubscriptionDataReader] Sheet "${sheetName}" not found. ` +
        `Available: [${workbook.SheetNames.join(', ')}]`
      );
    }

    const worksheet = workbook.Sheets[sheetName];
    const rawData = XLSX.utils.sheet_to_json<Record<string, string>>(worksheet, { defval: '', raw: false });

    // Skip the header row (first data row contains column labels)
    const dataRows = rawData.slice(1);

    return dataRows
      .filter(row => this.hasValidPlanName(row, sheetName))
      .map(row => this.parseRow(row, sheetName));
  }

  /**
   * Read a single plan by index (0-based, skips header).
   */
  static readPlan(index: number = 0, sheetName: string = 'AtlasIQ'): SubscriptionPlanData {
    const plans = this.readPlans(sheetName);
    if (index >= plans.length) {
      throw new Error(
        `[SubscriptionDataReader] Plan index ${index} out of range. ` +
        `Available plans: ${plans.length}`
      );
    }
    return plans[index];
  }

  /**
   * Get the sheet names available in the Excel file.
   */
  static getSheetNames(): string[] {
    this.assertFileExists();
    const workbook = XLSX.readFile(this.FILE_PATH);
    return workbook.SheetNames;
  }

  // ─── Private Helpers ───────────────────────────────────────────────────────

  private static assertFileExists(): void {
    if (!fs.existsSync(this.FILE_PATH)) {
      throw new Error(
        `[SubscriptionDataReader] File not found: ${this.FILE_PATH}\n` +
        `  Ensure "Subscription data.xlsx" exists in the test-data/ directory.`
      );
    }
  }

  private static hasValidPlanName(row: Record<string, string>, sheetName: string): boolean {
    if (sheetName === 'AtlasIQ') {
      const planName = row['__EMPTY_1'] || '';
      return planName.length > 5 && !planName.toLowerCase().includes('plan name');
    }
    // MyEKC sheet
    const planName = row['__EMPTY_1'] || '';
    return planName.length > 5 && !planName.toLowerCase().includes('plan name');
  }

  private static parseRow(row: Record<string, string>, sheetName: string): SubscriptionPlanData {
    if (sheetName === 'AtlasIQ') {
      return this.parseAtlasIQRow(row);
    }
    return this.parseMyEKCRow(row);
  }

  private static parseAtlasIQRow(row: Record<string, string>): SubscriptionPlanData {
    const billingSetup = row['General Information '] || '';
    const billingParts = this.parseBillingSetup(billingSetup);
    const visibility = row['Feature Visibility '] || 'Public';
    const availabilityDate = row['__EMPTY_11'] || '';
    const { startDate, endDate } = this.parseAvailabilityDates(availabilityDate);

    return {
      flowType: row['__EMPTY'] || '',
      planName: (row['__EMPTY_1'] || '').trim(),
      description: (row['__EMPTY_2'] || '').trim(),
      marketplace: (row['__EMPTY_3'] || '').trim(),

      billingMethod: billingParts.billingMethod,
      paymentGateway: billingParts.paymentGateway,
      currency: billingParts.currency,
      setupFee: billingParts.setupFee,
      recurringPeriod: billingParts.recurringPeriod,
      recurringCost: billingParts.recurringCost,

      billingPeriodEndDate: this.parseBool(row['__EMPTY_5']),
      refundPolicy: this.parseBool(row['__EMPTY_7']),
      subscriptionValidity: (row['__EMPTY_9'] || '').toLowerCase().includes('trail') || (row['__EMPTY_9'] || '').toLowerCase().includes('trial'),
      autoRenewal: this.parseBool(row['__EMPTY_10']),

      ...this.parseTrialValidity(row['__EMPTY_9'] || ''),

      visibility: visibility.replace('\n', '').trim(),
      startDate,
      endDate,

      billingSummary: this.checkContains(row['__EMPTY_12'], 'Billing Summary'),
      invoice: this.checkContains(row['__EMPTY_12'], 'Invoice'),
      applyCoupon: this.checkContains(row['__EMPTY_12'], 'Apply Coupon'),
      billingAction: this.checkContains(row['__EMPTY_12'], 'Billing Action'),
      applicationOverview: this.checkContains(row['__EMPTY_13'], 'Application Overview'),
      applicationAccessDetails: this.checkContains(row['__EMPTY_13'], 'Access Details'),
      allowTenantDeactivation: this.checkContains(row['__EMPTY_14'], 'Allow Tenant Deactivation'),
      tenantSelfReactivation: this.checkContains(row['__EMPTY_14'], 'Self-Reactivation'),
      subscriptionOverview: this.checkContains(row['__EMPTY_15'], 'Subscription Overview'),
      upgrade: this.checkContains(row['__EMPTY_15'], 'Upgrade'),
      unsubscribe: this.checkContains(row['__EMPTY_15'], 'Unsubscribe'),

      metadata: this.parseMetadata(row['Custom Metadata'] || '', row['__EMPTY_16'] || '', row['__EMPTY_17'] || '', row['__EMPTY_18'] || '', row['__EMPTY_19'] || ''),

      meteringType: row['Metering '] || '-',
      payAndUseServices: this.parsePayAndUse(row['__EMPTY_20'] || ''),

      addons: row['ADDons'] || '-',
    };
  }

  private static parseMyEKCRow(row: Record<string, string>): SubscriptionPlanData {
    const billingSetup = row['__EMPTY_5'] || '';
    const billingParts = this.parseBillingSetup(billingSetup);
    const visibility = row['__EMPTY_15'] || 'Public';
    const availabilityDate = row['__EMPTY_16'] || '';
    const { startDate, endDate } = this.parseAvailabilityDates(availabilityDate);

    return {
      flowType: row['__EMPTY'] || '',
      planName: (row['__EMPTY_1'] || '').trim(),
      description: (row['__EMPTY_3'] || '').trim(),
      marketplace: (row['__EMPTY_4'] || '').trim(),

      billingMethod: billingParts.billingMethod,
      paymentGateway: billingParts.paymentGateway,
      currency: billingParts.currency,
      setupFee: billingParts.setupFee,
      recurringPeriod: billingParts.recurringPeriod,
      recurringCost: billingParts.recurringCost,

      billingPeriodEndDate: this.parseBool(row['__EMPTY_7']),
      refundPolicy: this.parseBool(row['__EMPTY_9']),
      subscriptionValidity: (row['__EMPTY_11'] || '').toLowerCase().includes('trail') || (row['__EMPTY_11'] || '').toLowerCase().includes('trial') || this.parseBool(row['__EMPTY_11']),
      autoRenewal: this.parseBool(row['__EMPTY_14']),

      ...this.parseTrialValidity(row['__EMPTY_11'] || ''),

      visibility: visibility.trim(),
      startDate,
      endDate,

      billingSummary: this.checkContains(row['__EMPTY_17'], 'Billing Summary'),
      invoice: this.checkContains(row['__EMPTY_17'], 'Invoice'),
      applyCoupon: this.checkContains(row['__EMPTY_17'], 'Apply Coupon'),
      billingAction: this.checkContains(row['__EMPTY_17'], 'Billing Action'),
      applicationOverview: this.checkContains(row['__EMPTY_18'], 'Application Overview'),
      applicationAccessDetails: this.checkContains(row['__EMPTY_18'], 'Access Details'),
      allowTenantDeactivation: this.checkContains(row['__EMPTY_19'], 'Allow Tenant Deactivation'),
      tenantSelfReactivation: this.checkContains(row['__EMPTY_19'], 'Self-Reactivation'),
      subscriptionOverview: this.checkContains(row['__EMPTY_20'], 'Subscription Overview'),
      upgrade: this.checkContains(row['__EMPTY_20'], 'Upgrade'),
      unsubscribe: this.checkContains(row['__EMPTY_20'], 'Unsubscribe'),

      metadata: this.parseMetadata(row['__EMPTY_21'] || '', row['__EMPTY_22'] || '', row['__EMPTY_23'] || '', row['__EMPTY_24'] || '', row['__EMPTY_25'] || ''),

      meteringType: row['Metering'] || '-',
      payAndUseServices: this.parsePayAndUse(row['Pay and use'] || ''),

      addons: row['Addons'] || '-',
    };
  }

  // ─── Parsing Helpers ───────────────────────────────────────────────────────

  private static parseBillingSetup(text: string): {
    billingMethod: string;
    paymentGateway: string;
    currency: string;
    setupFee: string;
    recurringPeriod: string;
    recurringCost: string;
  } {
    const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const result = { billingMethod: '', paymentGateway: '', currency: '', setupFee: '0', recurringPeriod: '', recurringCost: '0' };

    for (const line of lines) {
      const lower = line.toLowerCase();
      if (lower.includes('billing method')) {
        result.billingMethod = line.split(':').pop()?.trim() || '';
      } else if (lower.includes('payment gateway')) {
        result.paymentGateway = line.split(':').pop()?.trim() || '';
      } else if (lower.includes('currency')) {
        result.currency = line.split(':').pop()?.trim() || '';
      } else if (lower.includes('set-up fee') || lower.includes('setup fee')) {
        result.setupFee = line.replace(/[^0-9.]/g, '') || '0';
      } else if (lower.includes('recurring every') || lower.includes('reccurring :') || lower.includes('recurring :')) {
        result.recurringPeriod = line.split(':').pop()?.trim().replace(/[^a-zA-Z]/g, '') || '';
      } else if (lower.includes('recurring cost') || lower.includes('reccurring cost')) {
        result.recurringCost = line.replace(/[^0-9.]/g, '') || '0';
      }
    }

    return result;
  }

  private static parseAvailabilityDates(text: string): { startDate: string; endDate: string } {
    const result = { startDate: '', endDate: '' };
    const lines = text.split('\n').map(l => l.trim());

    for (const line of lines) {
      const lower = line.toLowerCase();
      if (lower.includes('start')) {
        const match = line.match(/(\d{1,2}\/\d{1,2}\/\d{4})/);
        result.startDate = match ? match[1] : '';
      } else if (lower.includes('end')) {
        if (lower.includes('never')) {
          result.endDate = 'Never Ends';
        } else {
          const match = line.match(/(\d{1,2}\/\d{1,2}\/\d{4})/);
          result.endDate = match ? match[1] : '';
        }
      }
    }

    return result;
  }

  private static parseBool(value: string): boolean {
    const lower = (value || '').trim().toLowerCase();
    return lower === 'true' || lower === '1' || lower === 'yes';
  }

  private static parseTrialValidity(text: string): { trialPeriodDays: string; trialCost: string; validityPeriodDays: string; validityAction: string } {
    const result = { trialPeriodDays: '', trialCost: '', validityPeriodDays: '', validityAction: '' };
    if (!text || text === 'FALSE' || text === 'false') return result;

    const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);

    for (const line of lines) {
      const lower = line.toLowerCase();
      if (lower.includes('trail period') || lower.includes('trial period')) {
        const match = line.match(/(\d+)/);
        if (match) result.trialPeriodDays = match[1];
      } else if (lower.includes('trail cost') || lower.includes('trial cost')) {
        const match = line.match(/(\d+)/);
        if (match) result.trialCost = match[1];
      } else if (lower.includes('validity period') || lower.includes('validity :')) {
        const match = line.match(/(\d+)/);
        if (match) result.validityPeriodDays = match[1];
      } else if (lower.includes('action after')) {
        result.validityAction = line.split(':').pop()?.trim() || 'Deactivate';
      }
    }

    return result;
  }

  private static checkContains(text: string, keyword: string): boolean {
    return (text || '').includes('✅') && (text || '').includes(keyword);
  }

  private static parseMetadata(
    names: string, values: string, queryParam: string, showTenant: string, showEmail: string
  ): { name: string; value: string; requiredInQuery: boolean; showToTenant: boolean; showInEmail: boolean }[] {
    const nameList = names.split('\n').map(n => n.trim()).filter(n => n.length > 0);
    const valueList = values.split('\n').map(v => v.trim());
    const queryList = queryParam.split('\n').map(q => q.trim());
    const tenantList = showTenant.split('\n').map(t => t.trim());
    const emailList = showEmail.split('\n').map(e => e.trim());

    return nameList.map((name, i) => ({
      name,
      value: valueList[i] || '',
      requiredInQuery: (queryList[i] || '').includes('✅'),
      showToTenant: (tenantList[i] || '').includes('✅'),
      showInEmail: (emailList[i] || '').includes('✅'),
    }));
  }

  private static parsePayAndUse(text: string): { service: string; description: string; credits: string; amountPerUnit: string }[] {
    if (!text || text === '-') return [];

    const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const services: { service: string; description: string; credits: string; amountPerUnit: string }[] = [];
    let current: { service: string; description: string; credits: string; amountPerUnit: string } | null = null;

    for (const line of lines) {
      const lower = line.toLowerCase();
      if (lower.includes('credits:')) {
        if (current) current.credits = line.split(':').pop()?.trim() || '0';
      } else if (lower.includes('amount per unit') || lower.includes('amount per unite')) {
        if (current) current.amountPerUnit = line.replace(/[^0-9.,]/g, '') || '0';
      } else if (line.includes(':')) {
        // This is a service name:description line
        if (current) services.push(current);
        const parts = line.split(':');
        current = { service: parts[0].trim(), description: parts.slice(1).join(':').trim(), credits: '0', amountPerUnit: '0' };
      }
    }
    if (current) services.push(current);

    return services;
  }
}
