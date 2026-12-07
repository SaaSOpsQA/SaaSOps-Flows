import { test, expect } from '../../fixtures/base.fixture';

/**
 * Feature: Dashboard
 * Tests for the main dashboard page after successful login.
 * Uses the authenticated session fixture — no manual login required.
 */
test.describe('Feature: Dashboard', () => {
  test.beforeEach(async ({ dashboardPage, authenticatedPage }) => {
    await authenticatedPage.goto('/dashboard');
    await dashboardPage.waitForDashboardReady();
  });

  test('should display welcome message after login', async ({ dashboardPage }) => {
    const message = await dashboardPage.getWelcomeMessage();
    expect(message).toBeTruthy();
  });

  test('should verify user is logged in', async ({ dashboardPage }) => {
    const isLoggedIn = await dashboardPage.isUserLoggedIn();
    expect(isLoggedIn).toBe(true);
  });

  test('should show sidebar navigation', async ({ dashboardPage }) => {
    const isVisible = await dashboardPage.isSidebarNavigationVisible();
    expect(isVisible).toBe(true);
  });

  test('should display correct dashboard URL', async ({ dashboardPage }) => {
    expect(dashboardPage.isDashboardUrl()).toBe(true);
  });

  test('should allow user to search', async ({ dashboardPage }) => {
    await dashboardPage.enterSearchQuery('test query');
    // Assert search results appear
  });

  test('should navigate to a section via sidebar', async ({ dashboardPage }) => {
    await dashboardPage.navigateToSection('Settings');
    // Assert Settings page loads
  });

  test('should logout successfully', async ({ dashboardPage, authenticatedPage }) => {
    await dashboardPage.performLogout();
    await authenticatedPage.waitForURL('**/login');
    expect(authenticatedPage.url()).toContain('/login');
  });
});
