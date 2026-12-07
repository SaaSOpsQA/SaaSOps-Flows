import * as fs from 'fs';
import * as path from 'path';

/**
 * Interface representing the structure of each environment JSON config.
 */
export interface EnvironmentConfig {
  baseUrl: string;
  browserType: 'chromium' | 'firefox' | 'webkit';
  pageLoadTimeout: number;
  elementTimeout: number;
  retryCount: number;
  workers: number;
  credentials: {
    username: string;
    password: string;
  };
}

/**
 * Environment Manager (Singleton)
 *
 * Reads `process.env.TEST_ENV` (defaults to 'dev') and loads the corresponding
 * JSON configuration from `config/environments/{env}.json`.
 *
 * Usage:
 *   import { EnvConfig } from '../config/env.config';
 *   const config = EnvConfig.getInstance();
 *   console.log(config.baseUrl);
 */
export class EnvConfig {
  private static instance: EnvConfig;
  private readonly envName: string;
  private readonly config: EnvironmentConfig;

  private constructor() {
    this.envName = this.resolveEnvironment();
    this.config = this.loadEnvironmentConfig();
    console.log(`[EnvConfig] Loaded environment: "${this.envName}"`);
  }

  /**
   * Returns the singleton instance of EnvConfig.
   * Creates the instance on first call.
   */
  static getInstance(): EnvConfig {
    if (!EnvConfig.instance) {
      EnvConfig.instance = new EnvConfig();
    }
    return EnvConfig.instance;
  }

  /**
   * Resets the singleton (useful for testing the config manager itself).
   */
  static resetInstance(): void {
    EnvConfig.instance = undefined as unknown as EnvConfig;
  }

  // ─── Public Getters ──────────────────────────────────────────────────────────

  /** Active environment name (e.g., 'dev', 'staging', 'production') */
  get environment(): string {
    return this.envName;
  }

  /** Base URL for the application under test */
  get baseUrl(): string {
    return this.config.baseUrl;
  }

  /** Browser type for test execution */
  get browserType(): 'chromium' | 'firefox' | 'webkit' {
    return this.config.browserType;
  }

  /** Timeout for page loads and navigation (ms) */
  get pageLoadTimeout(): number {
    return this.config.pageLoadTimeout;
  }

  /** Timeout for element interactions like click, fill (ms) */
  get elementTimeout(): number {
    return this.config.elementTimeout;
  }

  /** Number of retries on test failure */
  get retryCount(): number {
    return this.config.retryCount;
  }

  /** Number of parallel workers */
  get workers(): number {
    return this.config.workers;
  }

  /** Authentication credentials for the active environment */
  get credentials(): { username: string; password: string } {
    return { ...this.config.credentials };
  }

  /** Returns the full config object (read-only copy) */
  getFullConfig(): Readonly<EnvironmentConfig> {
    return Object.freeze({ ...this.config });
  }

  // ─── Private Methods ─────────────────────────────────────────────────────────

  /**
   * Resolves the environment name from process.env.TEST_ENV.
   * Defaults to 'dev' if the variable is not set or is an empty string.
   */
  private resolveEnvironment(): string {
    const testEnv = process.env.TEST_ENV?.trim();

    if (!testEnv) {
      console.log('[EnvConfig] TEST_ENV not set — defaulting to "dev"');
      return 'dev';
    }

    return testEnv.toLowerCase();
  }

  /**
   * Loads and parses the environment JSON file.
   * Throws descriptive errors if the file is missing or contains invalid JSON.
   */
  private loadEnvironmentConfig(): EnvironmentConfig {
    const environmentsDir = path.resolve(__dirname, 'environments');
    const configFilePath = path.join(environmentsDir, `${this.envName}.json`);

    // Validate environments directory exists
    if (!fs.existsSync(environmentsDir)) {
      throw new Error(
        `[EnvConfig] Environments directory not found at: ${environmentsDir}. ` +
        `Create the directory and add environment JSON files (dev.json, staging.json, production.json).`
      );
    }

    // Validate config file exists
    if (!fs.existsSync(configFilePath)) {
      const availableFiles = fs.readdirSync(environmentsDir)
        .filter((file) => file.endsWith('.json'))
        .map((file) => file.replace('.json', ''));

      throw new Error(
        `[EnvConfig] Configuration file not found for environment "${this.envName}". ` +
        `Expected file: ${configFilePath}. ` +
        `Available environments: [${availableFiles.join(', ')}].`
      );
    }

    // Read and parse JSON
    let fileContent: string;
    try {
      fileContent = fs.readFileSync(configFilePath, 'utf-8');
    } catch (readError) {
      throw new Error(
        `[EnvConfig] Unable to read configuration file: ${configFilePath}. ` +
        `Error: ${(readError as Error).message}`
      );
    }

    let parsedConfig: EnvironmentConfig;
    try {
      parsedConfig = JSON.parse(fileContent) as EnvironmentConfig;
    } catch (parseError) {
      throw new Error(
        `[EnvConfig] Invalid JSON in configuration file: ${configFilePath}. ` +
        `Error: ${(parseError as Error).message}`
      );
    }

    // Validate required fields
    this.validateConfig(parsedConfig, configFilePath);

    return parsedConfig;
  }

  /**
   * Validates that all required fields are present in the loaded config.
   */
  private validateConfig(config: EnvironmentConfig, filePath: string): void {
    const requiredFields: (keyof EnvironmentConfig)[] = [
      'baseUrl',
      'browserType',
      'pageLoadTimeout',
      'elementTimeout',
      'retryCount',
      'workers',
      'credentials',
    ];

    const missingFields = requiredFields.filter(
      (field) => config[field] === undefined || config[field] === null
    );

    if (missingFields.length > 0) {
      throw new Error(
        `[EnvConfig] Missing required fields in ${filePath}: [${missingFields.join(', ')}]. ` +
        `Ensure all fields are defined in the environment JSON.`
      );
    }

    // Validate timeout ranges
    if (config.pageLoadTimeout < 1000 || config.pageLoadTimeout > 120000) {
      throw new Error(
        `[EnvConfig] pageLoadTimeout must be between 1000 and 120000 ms. Got: ${config.pageLoadTimeout}`
      );
    }

    if (config.elementTimeout < 1000 || config.elementTimeout > 60000) {
      throw new Error(
        `[EnvConfig] elementTimeout must be between 1000 and 60000 ms. Got: ${config.elementTimeout}`
      );
    }

    if (config.retryCount < 0 || config.retryCount > 10) {
      throw new Error(
        `[EnvConfig] retryCount must be between 0 and 10. Got: ${config.retryCount}`
      );
    }
  }
}
