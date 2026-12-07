# Playwright Automation Framework

A production-grade Playwright test automation framework with **Page Object Model**, **data-driven testing (Excel)**, and **multi-environment configuration**.

## Project Structure

```
playwright-automation-framework/
├── config/                         # Environment configurations
│   ├── configuration-manager.ts    # Singleton config loader
│   ├── dev.json                    # Development environment settings
│   ├── staging.json                # Staging environment settings
│   └── production.json             # Production environment settings
├── fixtures/                       # Custom Playwright fixtures
│   ├── .auth/                      # Stored authentication state
│   ├── auth.setup.ts               # Authentication setup (runs once)
│   └── custom-fixtures.ts          # Extended test object with fixtures
├── pages/                          # Page Object Model classes
│   ├── base-page.ts                # Base class with shared methods
│   ├── login-page.ts               # Login page interactions
│   └── dashboard-page.ts           # Dashboard page interactions
├── test-data/                      # Excel test data files (.xlsx)
├── tests/                          # Test specifications
│   ├── login/
│   │   └── login.spec.ts           # Login feature tests
│   └── dashboard/
│       └── dashboard.spec.ts       # Dashboard feature tests
├── utils/                          # Shared utility modules
│   ├── index.ts                    # Barrel file (central exports)
│   ├── excel-reader.util.ts        # Excel data reader
│   ├── wait.util.ts                # Wait helper methods
│   ├── string.util.ts              # Random data generators
│   └── date.util.ts                # Date formatting/calculation
├── reports/                        # Test execution output
├── playwright.config.ts            # Playwright configuration
├── package.json                    # Dependencies and scripts
└── tsconfig.json                   # TypeScript configuration
```

## Setup

```bash
# Install dependencies
npm install

# Install Playwright browsers
npx playwright install
```

## Running Tests

```bash
# Run all tests (defaults to dev environment)
npm test

# Run against specific environment
npm run test:dev
npm run test:staging
npm run test:production

# Run in headed mode (visible browser)
npm run test:headed

# Run with Playwright UI mode
npm run test:ui

# Debug tests
npm run test:debug

# View HTML report
npm run report
```

## Environment Configuration

Set `TEST_ENV` to switch environments:

| Variable    | Values                          | Default |
|-------------|---------------------------------|---------|
| `TEST_ENV`  | `dev`, `staging`, `production`  | `dev`   |

Each environment config (`config/{env}.json`) includes:
- `baseUrl` - Application base URL
- `browserType` - Browser to test against
- `pageLoadTimeout` - Navigation timeout (ms)
- `elementTimeout` - Element interaction timeout (ms)
- `retryCount` - Number of test retries on failure
- `workers` - Parallel worker count
- `credentials` - Login credentials for auth setup

## Adding a New Page Object

1. Create `pages/{page-name}-page.ts`
2. Extend `BasePage`
3. Define private locators and public interaction methods:

```typescript
import { Page, Locator } from '@playwright/test';
import { BasePage } from './base-page';

export class ProductPage extends BasePage {
  private readonly productTitle: Locator;
  private readonly addToCartButton: Locator;

  constructor(page: Page) {
    super(page);
    this.productTitle = page.locator('[data-testid="product-title"]');
    this.addToCartButton = page.locator('[data-testid="add-to-cart"]');
  }

  async getProductTitle(): Promise<string> {
    return await this.getElementText(this.productTitle);
  }

  async clickAddToCart(): Promise<void> {
    await this.clickElement(this.addToCartButton);
  }
}
```

## Adding Test Data (Data-Driven)

1. Place `.xlsx` files in `test-data/` directory
2. Use `ExcelReader` in tests:

```typescript
import { ExcelReader } from '../../utils';

const testData = ExcelReader.readTestData('login-data', { sheetName: 'ValidCredentials' });

for (const data of testData) {
  test(`should login with ${data['username']}`, async ({ loginPage }) => {
    await loginPage.performLogin(data['username'] as string, data['password'] as string);
  });
}
```

## Naming Conventions

| Item             | Convention    | Example                              |
|------------------|---------------|--------------------------------------|
| Files            | kebab-case    | `login-page.ts`, `login.spec.ts`     |
| Classes          | PascalCase    | `LoginPage`, `DashboardPage`         |
| Methods          | camelCase     | `enterUsername`, `clickLoginButton`   |
| Test describes   | Title Case    | `Feature: Login`                     |
| Test cases       | lowercase     | `should display error message`       |
| Test data files  | kebab-case    | `login-data.xlsx`                    |
| Utility files    | kebab-case    | `excel-reader.util.ts`               |
