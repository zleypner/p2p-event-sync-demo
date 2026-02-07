import { useState, useEffect } from 'react';
import { v4 as uuidv4 } from 'uuid';

const ACTOR_ID_KEY = 'p2p-sync-actor-id';

/**
 * Hook to manage persistent actor ID in localStorage
 */
export function useActorId(): string {
  const [actorId] = useState<string>(() => {
    const stored = localStorage.getItem(ACTOR_ID_KEY);
    if (stored) {
      return stored;
    }
    const newId = uuidv4();
    localStorage.setItem(ACTOR_ID_KEY, newId);
    return newId;
  });

  useEffect(() => {
    // Ensure actorId is persisted
    localStorage.setItem(ACTOR_ID_KEY, actorId);
  }, [actorId]);

  return actorId;
}
