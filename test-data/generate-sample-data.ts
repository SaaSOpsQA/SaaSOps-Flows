/**
 * Script to generate sample Excel test data files.
 * Run with: npx ts-node test-data/generate-sample-data.ts
 *
 * Creates:
 *   - test-data/login-data.xlsx (login credentials & scenarios)
 *   - test-data/dashboard-data.xlsx (dashboard test scenarios)
 */
import * as XLSX from 'xlsx';
import * as path from 'path';

// ─── Login Test Data ─────────────────────────────────────────────────────────

function createLoginData(): XLSX.WorkBook {
  const workbook = XLSX.utils.book_new();

  // Sheet 1: Valid Credentials
  const validCredentials = [
    { username: 'admin@example.com', password: 'Admin@123', role: 'admin', expectedRedirect: '/dashboard' },
    { username: 'user@example.com', password: 'User@456', role: 'standard', expectedRedirect: '/dashboard' },
    { username: 'manager@example.com', password: 'Mgr@789', role: 'manager', expectedRedirect: '/dashboard' },
  ];
  const validSheet = XLSX.utils.json_to_sheet(validCredentials);
  XLSX.utils.book_append_sheet(workbook, validSheet, 'ValidCredentials');

  // Sheet 2: Invalid Credentials
  const invalidCredentials = [
    { username: 'admin@example.com', password: 'wrongpassword', expectedError: 'Invalid credentials', scenario: 'wrong password' },
    { username: 'nonexistent@example.com', password: 'Any@123', expectedError: 'Invalid credentials', scenario: 'non-existent user' },
    { username: '', password: 'Admin@123', expectedError: 'Username is required', scenario: 'empty username' },
    { username: 'admin@example.com', password: '', expectedError: 'Password is required', scenario: 'empty password' },
    { username: '', password: '', expectedError: 'Username is required', scenario: 'both fields empty' },
  ];
  const invalidSheet = XLSX.utils.json_to_sheet(invalidCredentials);
  XLSX.utils.book_append_sheet(workbook, invalidSheet, 'InvalidCredentials');

  // Sheet 3: Locked Accounts
  const lockedAccounts = [
    { username: 'locked@example.com', password: 'Locked@123', expectedError: 'Account is locked', attemptCount: 5 },
    { username: 'suspended@example.com', password: 'Susp@123', expectedError: 'Account is suspended', attemptCount: 0 },
  ];
  const lockedSheet = XLSX.utils.json_to_sheet(lockedAccounts);
  XLSX.utils.book_append_sheet(workbook, lockedSheet, 'LockedAccounts');

  // Sheet 4: SQL Injection & XSS Scenarios (Security)
  const securityScenarios = [
    { username: "admin' OR '1'='1", password: 'test', expectedError: 'Invalid credentials', scenario: 'SQL injection in username' },
    { username: '<script>alert("xss")</script>', password: 'test', expectedError: 'Invalid credentials', scenario: 'XSS in username' },
    { username: 'admin@example.com', password: "' OR '1'='1", expectedError: 'Invalid credentials', scenario: 'SQL injection in password' },
  ];
  const securitySheet = XLSX.utils.json_to_sheet(securityScenarios);
  XLSX.utils.book_append_sheet(workbook, securitySheet, 'SecurityScenarios');

  return workbook;
}

// ─── Dashboard Test Data ─────────────────────────────────────────────────────

function createDashboardData(): XLSX.WorkBook {
  const workbook = XLSX.utils.book_new();

  // Sheet 1: Navigation Items
  const navigationItems = [
    { sectionName: 'Dashboard', expectedUrl: '/dashboard', iconTestId: 'nav-dashboard-icon', isDefault: true },
    { sectionName: 'Settings', expectedUrl: '/settings', iconTestId: 'nav-settings-icon', isDefault: false },
    { sectionName: 'Reports', expectedUrl: '/reports', iconTestId: 'nav-reports-icon', isDefault: false },
    { sectionName: 'Users', expectedUrl: '/users', iconTestId: 'nav-users-icon', isDefault: false },
    { sectionName: 'Profile', expectedUrl: '/profile', iconTestId: 'nav-profile-icon', isDefault: false },
  ];
  const navSheet = XLSX.utils.json_to_sheet(navigationItems);
  XLSX.utils.book_append_sheet(workbook, navSheet, 'NavigationItems');

  // Sheet 2: Search Scenarios
  const searchScenarios = [
    { query: 'reports', expectedResultCount: 3, shouldShowNoResults: false },
    { query: 'nonexistentterm123', expectedResultCount: 0, shouldShowNoResults: true },
    { query: 'user management', expectedResultCount: 2, shouldShowNoResults: false },
    { query: '', expectedResultCount: 0, shouldShowNoResults: false },
  ];
  const searchSheet = XLSX.utils.json_to_sheet(searchScenarios);
  XLSX.utils.book_append_sheet(workbook, searchSheet, 'SearchScenarios');

  // Sheet 3: User Roles & Permissions
  const rolePermissions = [
    { role: 'admin', canViewUsers: true, canEditSettings: true, canViewReports: true, canDeleteData: true },
    { role: 'manager', canViewUsers: true, canEditSettings: false, canViewReports: true, canDeleteData: false },
    { role: 'standard', canViewUsers: false, canEditSettings: false, canViewReports: true, canDeleteData: false },
  ];
  const rolesSheet = XLSX.utils.json_to_sheet(rolePermissions);
  XLSX.utils.book_append_sheet(workbook, rolesSheet, 'RolePermissions');

  return workbook;
}

// ─── Generate Files ──────────────────────────────────────────────────────────

const outputDir = path.resolve(__dirname);

const loginWorkbook = createLoginData();
XLSX.writeFile(loginWorkbook, path.join(outputDir, 'login-data.xlsx'));
console.log('✓ Created: test-data/login-data.xlsx');

const dashboardWorkbook = createDashboardData();
XLSX.writeFile(dashboardWorkbook, path.join(outputDir, 'dashboard-data.xlsx'));
console.log('✓ Created: test-data/dashboard-data.xlsx');

console.log('\nSample data generation complete.');
