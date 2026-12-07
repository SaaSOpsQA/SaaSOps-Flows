import * as crypto from 'crypto';

/**
 * StringHelper — Random Test Data Generators
 *
 * Provides static methods for generating unique random values
 * suitable for parallel test execution (no collisions).
 *
 * Constraints per requirement:
 *  - Emails: max 50 characters
 *  - Names: max 30 characters
 *  - Identifiers: max 36 characters (UUID format)
 *
 * Usage:
 *   import { StringHelper } from '../utils';
 *   const email = StringHelper.generateEmail();
 *   const id = StringHelper.generateId();
 */
export class StringHelper {
  // ─── Email Generation ──────────────────────────────────────────────────────

  /**
   * Generate a unique random email address (max 50 characters).
   * Format: `test.{hex12}@{domain}`
   *
   * @param domain - Email domain (default: 'example.com')
   * @returns Valid-format email string
   */
  static generateEmail(domain: string = 'example.com'): string {
    const randomHex = crypto.randomBytes(6).toString('hex'); // 12 chars
    const email = `test.${randomHex}@${domain}`;
    return email.substring(0, 50);
  }

  // ─── Name Generation ───────────────────────────────────────────────────────

  /**
   * Generate a random alphabetic name (max 30 characters).
   * Format: `{prefix}{RandomAlpha}`
   *
   * @param prefix - Name prefix (default: 'User')
   * @returns Alphabetic name string
   */
  static generateName(prefix: string = 'User'): string {
    const alpha = this.randomAlpha(8);
    const name = `${prefix}${alpha}`;
    return name.substring(0, 30);
  }

  /**
   * Generate a random first name and last name pair.
   * @returns Object with firstName and lastName
   */
  static generateFullName(): { firstName: string; lastName: string } {
    return {
      firstName: `First${this.randomAlpha(5)}`,
      lastName: `Last${this.randomAlpha(5)}`,
    };
  }

  // ─── Identifier Generation ─────────────────────────────────────────────────

  /**
   * Generate a UUID v4 identifier (36 characters including hyphens).
   * Guaranteed unique across parallel test runs.
   */
  static generateId(): string {
    return crypto.randomUUID();
  }

  /**
   * Generate a short alphanumeric identifier.
   * @param length - Desired length (default: 12, max: 36)
   */
  static generateShortId(length: number = 12): string {
    const capped = Math.min(Math.max(length, 1), 36);
    return crypto.randomBytes(Math.ceil(capped / 2))
      .toString('hex')
      .substring(0, capped);
  }

  // ─── Custom String Generation ──────────────────────────────────────────────

  /**
   * Generate a random string of specified length and charset.
   * @param length  - Desired length (capped at 100)
   * @param charset - Character pool: 'alpha', 'numeric', 'alphanumeric', 'hex'
   */
  static generateRandom(
    length: number = 10,
    charset: 'alpha' | 'numeric' | 'alphanumeric' | 'hex' = 'alphanumeric'
  ): string {
    const pools: Record<string, string> = {
      alpha: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ',
      numeric: '0123456789',
      alphanumeric: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
      hex: '0123456789abcdef',
    };

    const pool = pools[charset];
    const capped = Math.min(Math.max(length, 1), 100);
    let result = '';

    for (let i = 0; i < capped; i++) {
      const randomIndex = crypto.randomInt(0, pool.length);
      result += pool[randomIndex];
    }

    return result;
  }

  // ─── Phone Number Generation ───────────────────────────────────────────────

  /**
   * Generate a random US phone number.
   * Format: +1-XXX-XXX-XXXX
   */
  static generatePhone(): string {
    const area = crypto.randomInt(100, 999);
    const prefix = crypto.randomInt(100, 999);
    const line = crypto.randomInt(1000, 9999);
    return `+1-${area}-${prefix}-${line}`;
  }

  // ─── Address Generation ────────────────────────────────────────────────────

  /**
   * Generate a random street address for testing.
   */
  static generateAddress(): string {
    const number = crypto.randomInt(1, 9999);
    const street = `${this.randomAlpha(6)} Street`;
    return `${number} ${street}`;
  }

  // ─── Private Helpers ───────────────────────────────────────────────────────

  /**
   * Generate a random alphabetic string (lowercase only).
   */
  private static randomAlpha(length: number): string {
    const chars = 'abcdefghijklmnopqrstuvwxyz';
    let result = '';
    for (let i = 0; i < length; i++) {
      result += chars[crypto.randomInt(0, chars.length)];
    }
    return result;
  }
}
