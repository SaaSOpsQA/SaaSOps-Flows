/**
 * DateHelper — Date Formatting & Calculation Utilities
 *
 * Provides static methods for:
 * - Formatting dates to ISO-8601 and locale strings
 * - Adding/subtracting days
 * - Comparing and validating dates
 *
 * Usage:
 *   import { DateHelper } from '../utils';
 *   const futureDate = DateHelper.addDays(7);
 *   const isoString = DateHelper.toIsoDate(futureDate);
 */
export class DateHelper {
  // ─── Formatting ────────────────────────────────────────────────────────────

  /**
   * Format a date as ISO-8601 date string (YYYY-MM-DD).
   * @param date - Date to format (defaults to now)
   */
  static toIsoDate(date: Date = new Date()): string {
    return date.toISOString().split('T')[0];
  }

  /**
   * Format a date as full ISO-8601 datetime string.
   * @param date - Date to format (defaults to now)
   */
  static toIsoDateTime(date: Date = new Date()): string {
    return date.toISOString();
  }

  /**
   * Format a date using locale-specific representation.
   * @param date    - Date to format (defaults to now)
   * @param locale  - BCP 47 locale tag (default: 'en-US')
   * @param options - Intl.DateTimeFormat options
   */
  static toLocaleFormat(
    date: Date = new Date(),
    locale: string = 'en-US',
    options?: Intl.DateTimeFormatOptions
  ): string {
    const defaults: Intl.DateTimeFormatOptions = {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      ...options,
    };
    return date.toLocaleDateString(locale, defaults);
  }

  /**
   * Format date as human-readable string (e.g., "August 7, 2026").
   * @param date - Date to format (defaults to now)
   */
  static toReadableDate(date: Date = new Date()): string {
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  }

  /**
   * Format date as a short string (e.g., "08/07/2026").
   * @param date - Date to format (defaults to now)
   */
  static toShortDate(date: Date = new Date()): string {
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  }

  // ─── Calculations ──────────────────────────────────────────────────────────

  /**
   * Add days to a date and return a new Date.
   * @param days     - Number of days to add (use negative to subtract)
   * @param fromDate - Starting date (defaults to now)
   */
  static addDays(days: number, fromDate: Date = new Date()): Date {
    const result = new Date(fromDate);
    result.setDate(result.getDate() + days);
    return result;
  }

  /**
   * Subtract days from a date and return a new Date.
   * @param days     - Number of days to subtract
   * @param fromDate - Starting date (defaults to now)
   */
  static subtractDays(days: number, fromDate: Date = new Date()): Date {
    return this.addDays(-days, fromDate);
  }

  /**
   * Calculate the absolute difference in days between two dates.
   * @param dateA - First date
   * @param dateB - Second date
   */
  static differenceInDays(dateA: Date, dateB: Date): number {
    const msPerDay = 86_400_000; // 1000 * 60 * 60 * 24
    return Math.round(Math.abs(dateA.getTime() - dateB.getTime()) / msPerDay);
  }

  // ─── Comparisons ───────────────────────────────────────────────────────────

  /**
   * Check if a date is in the past (before current moment).
   */
  static isPast(date: Date): boolean {
    return date.getTime() < Date.now();
  }

  /**
   * Check if a date is in the future (after current moment).
   */
  static isFuture(date: Date): boolean {
    return date.getTime() > Date.now();
  }

  /**
   * Check if two dates fall on the same calendar day.
   */
  static isSameDay(dateA: Date, dateB: Date): boolean {
    return (
      dateA.getFullYear() === dateB.getFullYear() &&
      dateA.getMonth() === dateB.getMonth() &&
      dateA.getDate() === dateB.getDate()
    );
  }

  // ─── Helpers ───────────────────────────────────────────────────────────────

  /**
   * Get today's date with time normalized to midnight (00:00:00.000).
   */
  static today(): Date {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return now;
  }

  /**
   * Get the start of a given date (midnight).
   */
  static startOfDay(date: Date): Date {
    const result = new Date(date);
    result.setHours(0, 0, 0, 0);
    return result;
  }

  /**
   * Get the end of a given date (23:59:59.999).
   */
  static endOfDay(date: Date): Date {
    const result = new Date(date);
    result.setHours(23, 59, 59, 999);
    return result;
  }
}
