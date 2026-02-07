import type { AppState, NotePayload } from '@p2p-sync/shared';
import { getActiveNotes } from '@p2p-sync/shared';
import { NoteCard } from './NoteCard';

interface Props {
  state: AppState;
  actorId: string;
  onUpdate: (entityId: string, payload: NotePayload) => void;
  onDelete: (entityId: string) => void;
}

export function NoteList({ state, actorId, onUpdate, onDelete }: Props) {
  const notes = getActiveNotes(state).sort((a, b) => b.updatedAt - a.updatedAt);

  if (notes.length === 0) {
    return (
      <div
        style={{
          textAlign: 'center',
          padding: '48px',
          color: '#64748b',
        }}
      >
        <p style={{ fontSize: '18px', margin: 0 }}>No notes yet</p>
        <p style={{ fontSize: '14px', marginTop: '8px' }}>Create a note to get started!</p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {notes.map((note) => (
        <NoteCard
          key={note.id}
          note={note}
          isOwner={note.createdBy === actorId}
          onUpdate={(payload) => onUpdate(note.id, payload)}
          onDelete={() => onDelete(note.id)}
        />
      ))}
    </div>
  );
}
