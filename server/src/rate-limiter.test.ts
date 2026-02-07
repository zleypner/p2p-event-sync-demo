import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { RateLimiter } from './rate-limiter';

describe('RateLimiter', () => {
  let limiter: RateLimiter;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    limiter?.destroy();
    vi.useRealTimers();
  });

  describe('checkLimit', () => {
    it('allows requests within limit', () => {
      limiter = new RateLimiter(60000, 5);

      for (let i = 0; i < 5; i++) {
        expect(limiter.checkLimit('client-1')).toBe(true);
      }
    });

    it('blocks requests exceeding limit', () => {
      limiter = new RateLimiter(60000, 3);

      expect(limiter.checkLimit('client-1')).toBe(true);
      expect(limiter.checkLimit('client-1')).toBe(true);
      expect(limiter.checkLimit('client-1')).toBe(true);
      expect(limiter.checkLimit('client-1')).toBe(false);
    });

    it('tracks limits per client independently', () => {
      limiter = new RateLimiter(60000, 2);

      expect(limiter.checkLimit('client-1')).toBe(true);
      expect(limiter.checkLimit('client-1')).toBe(true);
      expect(limiter.checkLimit('client-1')).toBe(false);

      // Different client should still have allowance
      expect(limiter.checkLimit('client-2')).toBe(true);
      expect(limiter.checkLimit('client-2')).toBe(true);
    });

    it('resets limit after window expires', () => {
      limiter = new RateLimiter(1000, 2); // 1 second window

      expect(limiter.checkLimit('client-1')).toBe(true);
      expect(limiter.checkLimit('client-1')).toBe(true);
      expect(limiter.checkLimit('client-1')).toBe(false);

      // Advance time past the window
      vi.advanceTimersByTime(1001);

      // Should be allowed again
      expect(limiter.checkLimit('client-1')).toBe(true);
    });
  });

  describe('getRemainingRequests', () => {
    it('returns max for unknown client', () => {
      limiter = new RateLimiter(60000, 10);
      expect(limiter.getRemainingRequests('unknown')).toBe(10);
    });

    it('decrements with each request', () => {
      limiter = new RateLimiter(60000, 5);

      expect(limiter.getRemainingRequests('client-1')).toBe(5);
      limiter.checkLimit('client-1');
      expect(limiter.getRemainingRequests('client-1')).toBe(4);
      limiter.checkLimit('client-1');
      expect(limiter.getRemainingRequests('client-1')).toBe(3);
    });

    it('never goes below 0', () => {
      limiter = new RateLimiter(60000, 2);

      limiter.checkLimit('client-1');
      limiter.checkLimit('client-1');
      limiter.checkLimit('client-1'); // Over limit

      expect(limiter.getRemainingRequests('client-1')).toBe(0);
    });
  });

  describe('removeClient', () => {
    it('removes client from tracking', () => {
      limiter = new RateLimiter(60000, 2);

      limiter.checkLimit('client-1');
      limiter.checkLimit('client-1');
      expect(limiter.getRemainingRequests('client-1')).toBe(0);

      limiter.removeClient('client-1');

      // After removal, should have full allowance
      expect(limiter.getRemainingRequests('client-1')).toBe(2);
    });
  });

  describe('cleanup', () => {
    it('cleans up expired entries', () => {
      limiter = new RateLimiter(1000, 5);

      limiter.checkLimit('client-1');

      // Advance past window + cleanup interval
      vi.advanceTimersByTime(2000);

      // After cleanup, should show full allowance
      expect(limiter.getRemainingRequests('client-1')).toBe(5);
    });
  });
});
