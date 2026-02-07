import { useState } from 'react';
import type { Note, NotePayload } from '@p2p-sync/shared';

interface Props {
  note: Note;
  isOwner: boolean;
  onUpdate: (payload: NotePayload) => void;
  onDelete: () => void;
}

export function NoteCard({ note, isOwner, onUpdate, onDelete }: Props) {
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(note.title);
  const [editContent, setEditContent] = useState(note.content);

  const handleSave = () => {
    if (editTitle.trim()) {
      onUpdate({ title: editTitle.trim(), content: editContent });
      setIsEditing(false);
    }
  };

  const handleCancel = () => {
    setEditTitle(note.title);
    setEditContent(note.content);
    setIsEditing(false);
  };

  const formatTime = (timestamp: number) => {
    return new Date(timestamp).toLocaleTimeString();
  };

  // Sanitize content for display (basic XSS prevention)
  const sanitizeText = (text: string) => {
    return text
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  };

  if (isEditing) {
    return (
      <div
        style={{
          padding: '16px',
          backgroundColor: '#1e293b',
          borderRadius: '8px',
          border: '2px solid #3b82f6',
        }}
      >
        <input
          type="text"
          value={editTitle}
          onChange={(e) => setEditTitle(e.target.value)}
          style={{
            width: '100%',
            padding: '8px 12px',
            marginBottom: '12px',
            backgroundColor: '#0f172a',
            border: '1px solid #334155',
            borderRadius: '4px',
            color: '#e2e8f0',
            fontSize: '16px',
          }}
          placeholder="Note title"
          autoFocus
        />
        <textarea
          value={editContent}
          onChange={(e) => setEditContent(e.target.value)}
          style={{
            width: '100%',
            padding: '8px 12px',
            marginBottom: '12px',
            backgroundColor: '#0f172a',
            border: '1px solid #334155',
            borderRadius: '4px',
            color: '#e2e8f0',
            fontSize: '14px',
            minHeight: '100px',
            resize: 'vertical',
          }}
          placeholder="Note content..."
        />
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
          <button
            onClick={handleCancel}
            style={{
              padding: '8px 16px',
              backgroundColor: '#475569',
              border: 'none',
              borderRadius: '4px',
              color: '#e2e8f0',
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            style={{
              padding: '8px 16px',
              backgroundColor: '#3b82f6',
              border: 'none',
              borderRadius: '4px',
              color: 'white',
              cursor: 'pointer',
            }}
          >
            Save
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        padding: '16px',
        backgroundColor: '#1e293b',
        borderRadius: '8px',
        border: isOwner ? '2px solid #3b82f6' : '1px solid #334155',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <h3
          style={{ margin: 0, color: '#f1f5f9', fontSize: '18px' }}
          dangerouslySetInnerHTML={{ __html: sanitizeText(note.title) }}
        />
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            onClick={() => setIsEditing(true)}
            style={{
              padding: '4px 12px',
              backgroundColor: '#334155',
              border: 'none',
              borderRadius: '4px',
              color: '#94a3b8',
              cursor: 'pointer',
              fontSize: '12px',
            }}
          >
            Edit
          </button>
          <button
            onClick={onDelete}
            style={{
              padding: '4px 12px',
              backgroundColor: '#7f1d1d',
              border: 'none',
              borderRadius: '4px',
              color: '#fca5a5',
              cursor: 'pointer',
              fontSize: '12px',
            }}
          >
            Delete
          </button>
        </div>
      </div>
      <p
        style={{
          margin: '12px 0',
          color: '#cbd5e1',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
        }}
        dangerouslySetInnerHTML={{ __html: sanitizeText(note.content) }}
      />
      <div
        style={{
          display: 'flex',
          gap: '16px',
          fontSize: '11px',
          color: '#64748b',
          fontFamily: 'monospace',
        }}
      >
        <span>Created: {formatTime(note.createdAt)}</span>
        {note.updatedAt !== note.createdAt && <span>Updated: {formatTime(note.updatedAt)}</span>}
        <span>By: {note.updatedBy.slice(0, 8)}...</span>
        {isOwner && <span style={{ color: '#3b82f6' }}>You</span>}
      </div>
    </div>
  );
}
