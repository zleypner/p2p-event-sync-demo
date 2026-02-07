import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { EventStore } from './database';
import type { ClientEvent } from '@p2p-sync/shared';
import fs from 'fs';
import path from 'path';

const TEST_DB_PATH = './data/test-events.db';

function createTestEvent(overrides: Partial<ClientEvent> = {}): ClientEvent {
  return {
    eventId: `event-${Date.now()}-${Math.random()}`,
    actorId: 'test-actor',
    entityId: 'test-entity',
    type: 'CREATE',
    timestamp: Date.now(),
    payload: { title: 'Test', content: 'Test content' },
    ...overrides,
  };
}

describe('EventStore', () => {
  let store: EventStore;

  beforeEach(() => {
    // Clean up any existing test database
    try {
      fs.unlinkSync(TEST_DB_PATH);
    } catch {
      // File doesn't exist, that's fine
    }
    store = new EventStore(TEST_DB_PATH);
  });

  afterEach(() => {
    store.close();
    try {
      fs.unlinkSync(TEST_DB_PATH);
    } catch {
      // Ignore cleanup errors
    }
  });

  describe('storeEvent', () => {
    it('stores an event and assigns serverSeq', () => {
      const event = createTestEvent();
      const stored = store.storeEvent(event);

      expect(stored).not.toBeNull();
      expect(stored?.serverSeq).toBe(1);
      expect(stored?.eventId).toBe(event.eventId);
    });

    it('assigns monotonically increasing serverSeq', () => {
      const event1 = createTestEvent({ eventId: 'event-1' });
      const event2 = createTestEvent({ eventId: 'event-2' });
      const event3 = createTestEvent({ eventId: 'event-3' });

      const stored1 = store.storeEvent(event1);
      const stored2 = store.storeEvent(event2);
      const stored3 = store.storeEvent(event3);

      expect(stored1?.serverSeq).toBe(1);
      expect(stored2?.serverSeq).toBe(2);
      expect(stored3?.serverSeq).toBe(3);
    });

    it('returns null for duplicate events (deduplication)', () => {
      const event = createTestEvent({ eventId: 'duplicate-id' });

      const stored1 = store.storeEvent(event);
      const stored2 = store.storeEvent(event);

      expect(stored1).not.toBeNull();
      expect(stored2).toBeNull();
    });
  });

  describe('hasEvent', () => {
    it('returns true for existing events', () => {
      const event = createTestEvent({ eventId: 'existing-event' });
      store.storeEvent(event);

      expect(store.hasEvent('existing-event')).toBe(true);
    });

    it('returns false for non-existing events', () => {
      expect(store.hasEvent('non-existing')).toBe(false);
    });
  });

  describe('getEventsAfter', () => {
    it('returns events after given sequence', () => {
      store.storeEvent(createTestEvent({ eventId: 'event-1' }));
      store.storeEvent(createTestEvent({ eventId: 'event-2' }));
      store.storeEvent(createTestEvent({ eventId: 'event-3' }));

      const events = store.getEventsAfter(1, 100);

      expect(events.length).toBe(2);
      expect(events[0].serverSeq).toBe(2);
      expect(events[1].serverSeq).toBe(3);
    });

    it('returns all events when afterSeq is 0', () => {
      store.storeEvent(createTestEvent({ eventId: 'event-1' }));
      store.storeEvent(createTestEvent({ eventId: 'event-2' }));

      const events = store.getEventsAfter(0, 100);

      expect(events.length).toBe(2);
    });

    it('respects limit parameter', () => {
      for (let i = 0; i < 10; i++) {
        store.storeEvent(createTestEvent({ eventId: `event-${i}` }));
      }

      const events = store.getEventsAfter(0, 5);

      expect(events.length).toBe(5);
      expect(events[0].serverSeq).toBe(1);
      expect(events[4].serverSeq).toBe(5);
    });

    it('returns events in serverSeq order', () => {
      store.storeEvent(createTestEvent({ eventId: 'event-1' }));
      store.storeEvent(createTestEvent({ eventId: 'event-2' }));
      store.storeEvent(createTestEvent({ eventId: 'event-3' }));

      const events = store.getEventsAfter(0, 100);

      expect(events[0].serverSeq).toBeLessThan(events[1].serverSeq);
      expect(events[1].serverSeq).toBeLessThan(events[2].serverSeq);
    });
  });

  describe('getCurrentSeq', () => {
    it('returns 0 for empty store', () => {
      expect(store.getCurrentSeq()).toBe(0);
    });

    it('returns latest sequence after storing events', () => {
      store.storeEvent(createTestEvent({ eventId: 'event-1' }));
      store.storeEvent(createTestEvent({ eventId: 'event-2' }));

      expect(store.getCurrentSeq()).toBe(2);
    });
  });

  describe('hasMoreEventsAfter', () => {
    it('returns true when more events exist', () => {
      for (let i = 0; i < 10; i++) {
        store.storeEvent(createTestEvent({ eventId: `event-${i}` }));
      }

      expect(store.hasMoreEventsAfter(0, 5)).toBe(true);
    });

    it('returns false when no more events exist', () => {
      for (let i = 0; i < 5; i++) {
        store.storeEvent(createTestEvent({ eventId: `event-${i}` }));
      }

      expect(store.hasMoreEventsAfter(0, 10)).toBe(false);
    });
  });

  describe('persistence', () => {
    it('persists events across store instances', () => {
      const event = createTestEvent({ eventId: 'persisted-event' });
      store.storeEvent(event);
      store.close();

      // Create new store instance
      const newStore = new EventStore(TEST_DB_PATH);

      expect(newStore.hasEvent('persisted-event')).toBe(true);
      expect(newStore.getCurrentSeq()).toBe(1);

      newStore.close();
    });
  });
});
