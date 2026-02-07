import { describe, it, expect } from 'vitest';
import {
  createInitialState,
  applyEvent,
  applyEvents,
  getActiveNotes,
  getNoteById,
} from './reducer';
import type { ServerEvent } from './protocol';

function createTestEvent(
  overrides: Partial<ServerEvent> & { serverSeq: number }
): ServerEvent {
  return {
    eventId: `event-${overrides.serverSeq}`,
    actorId: 'actor-1',
    entityId: 'note-1',
    type: 'CREATE',
    timestamp: Date.now(),
    payload: { title: 'Test', content: 'Content' },
    ...overrides,
  };
}

describe('createInitialState', () => {
  it('creates empty state with lastAppliedSeq 0', () => {
    const state = createInitialState();
    expect(state.notes.size).toBe(0);
    expect(state.lastAppliedSeq).toBe(0);
  });
});

describe('applyEvent', () => {
  describe('CREATE event', () => {
    it('creates a new note', () => {
      const state = createInitialState();
      const event = createTestEvent({
        serverSeq: 1,
        type: 'CREATE',
        entityId: 'note-1',
        payload: { title: 'My Note', content: 'Content here' },
      });

      const newState = applyEvent(state, event);

      expect(newState.notes.size).toBe(1);
      expect(newState.lastAppliedSeq).toBe(1);
      const note = newState.notes.get('note-1');
      expect(note).toBeDefined();
      expect(note?.title).toBe('My Note');
      expect(note?.content).toBe('Content here');
      expect(note?.deleted).toBe(false);
    });
  });

  describe('UPDATE event', () => {
    it('updates an existing note', () => {
      let state = createInitialState();
      state = applyEvent(
        state,
        createTestEvent({
          serverSeq: 1,
          type: 'CREATE',
          entityId: 'note-1',
          payload: { title: 'Original', content: 'Original content' },
        })
      );

      const updateEvent = createTestEvent({
        serverSeq: 2,
        type: 'UPDATE',
        entityId: 'note-1',
        payload: { title: 'Updated', content: 'Updated content' },
      });

      const newState = applyEvent(state, updateEvent);

      expect(newState.lastAppliedSeq).toBe(2);
      const note = newState.notes.get('note-1');
      expect(note?.title).toBe('Updated');
      expect(note?.content).toBe('Updated content');
    });

    it('ignores update for non-existent note', () => {
      const state = createInitialState();
      const event = createTestEvent({
        serverSeq: 1,
        type: 'UPDATE',
        entityId: 'non-existent',
        payload: { title: 'Test', content: 'Test' },
      });

      const newState = applyEvent(state, event);

      expect(newState.notes.size).toBe(0);
      expect(newState.lastAppliedSeq).toBe(1);
    });

    it('ignores update for deleted note', () => {
      let state = createInitialState();
      state = applyEvent(
        state,
        createTestEvent({
          serverSeq: 1,
          type: 'CREATE',
          entityId: 'note-1',
          payload: { title: 'Test', content: 'Test' },
        })
      );
      state = applyEvent(
        state,
        createTestEvent({
          serverSeq: 2,
          type: 'DELETE',
          entityId: 'note-1',
        })
      );

      const updateEvent = createTestEvent({
        serverSeq: 3,
        type: 'UPDATE',
        entityId: 'note-1',
        payload: { title: 'Should not apply', content: 'Nope' },
      });

      const newState = applyEvent(state, updateEvent);

      const note = newState.notes.get('note-1');
      expect(note?.deleted).toBe(true);
      expect(note?.title).toBe('Test'); // Original title unchanged
    });
  });

  describe('DELETE event', () => {
    it('marks a note as deleted', () => {
      let state = createInitialState();
      state = applyEvent(
        state,
        createTestEvent({
          serverSeq: 1,
          type: 'CREATE',
          entityId: 'note-1',
          payload: { title: 'Test', content: 'Test' },
        })
      );

      const deleteEvent = createTestEvent({
        serverSeq: 2,
        type: 'DELETE',
        entityId: 'note-1',
      });

      const newState = applyEvent(state, deleteEvent);

      const note = newState.notes.get('note-1');
      expect(note?.deleted).toBe(true);
      expect(newState.lastAppliedSeq).toBe(2);
    });

    it('ignores delete for non-existent note', () => {
      const state = createInitialState();
      const event = createTestEvent({
        serverSeq: 1,
        type: 'DELETE',
        entityId: 'non-existent',
      });

      const newState = applyEvent(state, event);

      expect(newState.notes.size).toBe(0);
      expect(newState.lastAppliedSeq).toBe(1);
    });
  });

  describe('ordering and deduplication', () => {
    it('skips already applied events (idempotency)', () => {
      let state = createInitialState();
      const event = createTestEvent({
        serverSeq: 1,
        type: 'CREATE',
        entityId: 'note-1',
        payload: { title: 'Test', content: 'Test' },
      });

      state = applyEvent(state, event);
      const stateAfterDuplicate = applyEvent(state, event);

      // State should be unchanged (same reference since we returned early)
      expect(stateAfterDuplicate).toBe(state);
      expect(stateAfterDuplicate.notes.size).toBe(1);
    });

    it('rejects out-of-order events', () => {
      let state = createInitialState();
      state = applyEvent(
        state,
        createTestEvent({
          serverSeq: 1,
          type: 'CREATE',
          entityId: 'note-1',
          payload: { title: 'First', content: 'First' },
        })
      );

      // Try to apply seq 3 before seq 2
      const outOfOrderEvent = createTestEvent({
        serverSeq: 3,
        type: 'CREATE',
        entityId: 'note-2',
        payload: { title: 'Third', content: 'Third' },
      });

      const newState = applyEvent(state, outOfOrderEvent);

      // Should be unchanged
      expect(newState).toBe(state);
      expect(newState.notes.size).toBe(1);
      expect(newState.lastAppliedSeq).toBe(1);
    });

    it('applies events strictly in sequence order', () => {
      let state = createInitialState();

      // Apply events 1, 2, 3 in order
      state = applyEvent(
        state,
        createTestEvent({
          serverSeq: 1,
          type: 'CREATE',
          entityId: 'note-1',
          payload: { title: 'First', content: 'First' },
        })
      );
      state = applyEvent(
        state,
        createTestEvent({
          serverSeq: 2,
          type: 'CREATE',
          entityId: 'note-2',
          payload: { title: 'Second', content: 'Second' },
        })
      );
      state = applyEvent(
        state,
        createTestEvent({
          serverSeq: 3,
          type: 'CREATE',
          entityId: 'note-3',
          payload: { title: 'Third', content: 'Third' },
        })
      );

      expect(state.notes.size).toBe(3);
      expect(state.lastAppliedSeq).toBe(3);
    });
  });
});

describe('applyEvents', () => {
  it('applies multiple events in order', () => {
    const state = createInitialState();
    const events: ServerEvent[] = [
      createTestEvent({
        serverSeq: 1,
        type: 'CREATE',
        entityId: 'note-1',
        payload: { title: 'Note 1', content: 'Content 1' },
      }),
      createTestEvent({
        serverSeq: 2,
        type: 'CREATE',
        entityId: 'note-2',
        payload: { title: 'Note 2', content: 'Content 2' },
      }),
      createTestEvent({
        serverSeq: 3,
        type: 'UPDATE',
        entityId: 'note-1',
        payload: { title: 'Note 1 Updated', content: 'Content 1 Updated' },
      }),
    ];

    const newState = applyEvents(state, events);

    expect(newState.notes.size).toBe(2);
    expect(newState.lastAppliedSeq).toBe(3);
    expect(newState.notes.get('note-1')?.title).toBe('Note 1 Updated');
  });
});

describe('getActiveNotes', () => {
  it('returns only non-deleted notes', () => {
    let state = createInitialState();
    state = applyEvents(state, [
      createTestEvent({
        serverSeq: 1,
        type: 'CREATE',
        entityId: 'note-1',
        payload: { title: 'Active', content: 'Active' },
      }),
      createTestEvent({
        serverSeq: 2,
        type: 'CREATE',
        entityId: 'note-2',
        payload: { title: 'To Delete', content: 'To Delete' },
      }),
      createTestEvent({
        serverSeq: 3,
        type: 'DELETE',
        entityId: 'note-2',
      }),
    ]);

    const activeNotes = getActiveNotes(state);

    expect(activeNotes.length).toBe(1);
    expect(activeNotes[0].id).toBe('note-1');
  });
});

describe('getNoteById', () => {
  it('returns note if it exists and is not deleted', () => {
    let state = createInitialState();
    state = applyEvent(
      state,
      createTestEvent({
        serverSeq: 1,
        type: 'CREATE',
        entityId: 'note-1',
        payload: { title: 'Test', content: 'Test' },
      })
    );

    const note = getNoteById(state, 'note-1');
    expect(note).toBeDefined();
    expect(note?.title).toBe('Test');
  });

  it('returns undefined for non-existent note', () => {
    const state = createInitialState();
    const note = getNoteById(state, 'non-existent');
    expect(note).toBeUndefined();
  });

  it('returns undefined for deleted note', () => {
    let state = createInitialState();
    state = applyEvents(state, [
      createTestEvent({
        serverSeq: 1,
        type: 'CREATE',
        entityId: 'note-1',
        payload: { title: 'Test', content: 'Test' },
      }),
      createTestEvent({
        serverSeq: 2,
        type: 'DELETE',
        entityId: 'note-1',
      }),
    ]);

    const note = getNoteById(state, 'note-1');
    expect(note).toBeUndefined();
  });
});

describe('consistency guarantees', () => {
  it('multiple clients converge on same state with same events', () => {
    // Simulate two clients receiving the same events
    const events: ServerEvent[] = [
      createTestEvent({
        serverSeq: 1,
        type: 'CREATE',
        entityId: 'note-1',
        actorId: 'client-1',
        payload: { title: 'Note from client 1', content: 'Content 1' },
      }),
      createTestEvent({
        serverSeq: 2,
        type: 'CREATE',
        entityId: 'note-2',
        actorId: 'client-2',
        payload: { title: 'Note from client 2', content: 'Content 2' },
      }),
      createTestEvent({
        serverSeq: 3,
        type: 'UPDATE',
        entityId: 'note-1',
        actorId: 'client-2',
        payload: { title: 'Updated by client 2', content: 'New content' },
      }),
    ];

    // Client 1 receives events in order
    const client1State = applyEvents(createInitialState(), events);

    // Client 2 receives same events
    const client2State = applyEvents(createInitialState(), events);

    // Both clients should have identical state
    expect(client1State.lastAppliedSeq).toBe(client2State.lastAppliedSeq);
    expect(client1State.notes.size).toBe(client2State.notes.size);

    const note1FromClient1 = client1State.notes.get('note-1');
    const note1FromClient2 = client2State.notes.get('note-1');
    expect(note1FromClient1?.title).toBe(note1FromClient2?.title);
    expect(note1FromClient1?.content).toBe(note1FromClient2?.content);
  });
});
