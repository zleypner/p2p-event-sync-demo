import type { AppState, Note, ServerEvent, NotePayload } from './protocol.js';

/**
 * Creates an initial empty application state
 */
export function createInitialState(): AppState {
  return {
    notes: new Map(),
    lastAppliedSeq: 0,
  };
}

/**
 * Deterministic reducer that applies a single event to the state.
 * Events must be applied in serverSeq order for consistency.
 *
 * @param state - Current application state
 * @param event - Server event to apply
 * @returns New state (or same state if event is duplicate/out-of-order)
 */
export function applyEvent(state: AppState, event: ServerEvent): AppState {
  // Skip if we've already applied this sequence or higher
  // This ensures idempotency and proper ordering
  if (event.serverSeq <= state.lastAppliedSeq) {
    return state;
  }

  // Events must be applied in order - reject out-of-order events
  if (event.serverSeq !== state.lastAppliedSeq + 1) {
    console.warn(
      `Out-of-order event: expected seq ${state.lastAppliedSeq + 1}, got ${event.serverSeq}`
    );
    return state;
  }

  const newNotes = new Map(state.notes);

  switch (event.type) {
    case 'CREATE': {
      const payload = event.payload as NotePayload;
      const newNote: Note = {
        id: event.entityId,
        title: payload.title,
        content: payload.content,
        createdAt: event.timestamp,
        updatedAt: event.timestamp,
        createdBy: event.actorId,
        updatedBy: event.actorId,
        deleted: false,
      };
      newNotes.set(event.entityId, newNote);
      break;
    }

    case 'UPDATE': {
      const existing = newNotes.get(event.entityId);
      if (existing && !existing.deleted) {
        const payload = event.payload as NotePayload;
        newNotes.set(event.entityId, {
          ...existing,
          title: payload.title,
          content: payload.content,
          updatedAt: event.timestamp,
          updatedBy: event.actorId,
        });
      }
      // Silently ignore updates to non-existent or deleted notes
      break;
    }

    case 'DELETE': {
      const existing = newNotes.get(event.entityId);
      if (existing && !existing.deleted) {
        newNotes.set(event.entityId, {
          ...existing,
          deleted: true,
          updatedAt: event.timestamp,
          updatedBy: event.actorId,
        });
      }
      // Silently ignore deletes of non-existent or already deleted notes
      break;
    }
  }

  return {
    notes: newNotes,
    lastAppliedSeq: event.serverSeq,
  };
}

/**
 * Applies multiple events to the state in order.
 * Events are assumed to be sorted by serverSeq.
 *
 * @param state - Current application state
 * @param events - Array of server events to apply
 * @returns New state after applying all events
 */
export function applyEvents(state: AppState, events: ServerEvent[]): AppState {
  return events.reduce((currentState, event) => applyEvent(currentState, event), state);
}

/**
 * Gets all active (non-deleted) notes from state
 */
export function getActiveNotes(state: AppState): Note[] {
  return Array.from(state.notes.values()).filter((note) => !note.deleted);
}

/**
 * Gets a specific note by ID
 */
export function getNoteById(state: AppState, id: string): Note | undefined {
  const note = state.notes.get(id);
  return note && !note.deleted ? note : undefined;
}
