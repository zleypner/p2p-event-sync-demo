import { useState } from 'react';
import type { NotePayload } from '@p2p-sync/shared';

interface Props {
  onCreate: (payload: NotePayload) => void;
  disabled?: boolean;
}

export function CreateNote({ onCreate, disabled }: Props) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [isExpanded, setIsExpanded] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (title.trim()) {
      onCreate({ title: title.trim(), content: content.trim() });
      setTitle('');
      setContent('');
      setIsExpanded(false);
    }
  };

  if (!isExpanded) {
    return (
      <button
        onClick={() => setIsExpanded(true)}
        disabled={disabled}
        style={{
          width: '100%',
          padding: '16px',
          backgroundColor: '#1e293b',
          border: '2px dashed #334155',
          borderRadius: '8px',
          color: '#94a3b8',
          fontSize: '16px',
          cursor: disabled ? 'not-allowed' : 'pointer',
          opacity: disabled ? 0.5 : 1,
        }}
      >
        + Create New Note
      </button>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      style={{
        padding: '16px',
        backgroundColor: '#1e293b',
        borderRadius: '8px',
        border: '2px solid #22c55e',
      }}
    >
      <input
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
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
        maxLength={200}
      />
      <textarea
        value={content}
        onChange={(e) => setContent(e.target.value)}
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
        maxLength={10000}
      />
      <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
        <button
          type="button"
          onClick={() => {
            setTitle('');
            setContent('');
            setIsExpanded(false);
          }}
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
          type="submit"
          disabled={!title.trim()}
          style={{
            padding: '8px 16px',
            backgroundColor: title.trim() ? '#22c55e' : '#334155',
            border: 'none',
            borderRadius: '4px',
            color: 'white',
            cursor: title.trim() ? 'pointer' : 'not-allowed',
          }}
        >
          Create Note
        </button>
      </div>
    </form>
  );
}
