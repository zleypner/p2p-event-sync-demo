import { RATE_LIMIT_WINDOW_MS, RATE_LIMIT_MAX_REQUESTS } from '@p2p-sync/shared';

interface RateLimitEntry {
  count: number;
  windowStart: number;
}

/**
 * Simple sliding window rate limiter per client
 */
export class RateLimiter {
  private limits: Map<string, RateLimitEntry> = new Map();
  private windowMs: number;
  private maxRequests: number;
  private cleanupInterval: NodeJS.Timeout;

  constructor(
    windowMs: number = RATE_LIMIT_WINDOW_MS,
    maxRequests: number = RATE_LIMIT_MAX_REQUESTS
  ) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;

    // Periodically cleanup old entries
    this.cleanupInterval = setInterval(() => this.cleanup(), windowMs);
  }

  /**
   * Check if a client is rate limited.
   * Returns true if the request should be allowed, false if rate limited.
   */
  checkLimit(clientId: string): boolean {
    const now = Date.now();
    const entry = this.limits.get(clientId);

    if (!entry || now - entry.windowStart >= this.windowMs) {
      // New window
      this.limits.set(clientId, { count: 1, windowStart: now });
      return true;
    }

    if (entry.count >= this.maxRequests) {
      return false;
    }

    entry.count++;
    return true;
  }

  /**
   * Get remaining requests for a client in the current window
   */
  getRemainingRequests(clientId: string): number {
    const entry = this.limits.get(clientId);
    if (!entry) return this.maxRequests;

    const now = Date.now();
    if (now - entry.windowStart >= this.windowMs) {
      return this.maxRequests;
    }

    return Math.max(0, this.maxRequests - entry.count);
  }

  /**
   * Remove a client from the rate limiter (on disconnect)
   */
  removeClient(clientId: string): void {
    this.limits.delete(clientId);
  }

  /**
   * Clean up expired entries
   */
  private cleanup(): void {
    const now = Date.now();
    for (const [clientId, entry] of this.limits.entries()) {
      if (now - entry.windowStart >= this.windowMs) {
        this.limits.delete(clientId);
      }
    }
  }

  /**
   * Stop the cleanup interval
   */
  destroy(): void {
    clearInterval(this.cleanupInterval);
    this.limits.clear();
  }
}
