import type { Response } from 'express';

const clientsByUser = new Map<string, Set<Response>>();

export function subscribeUserSync(userId: string, res: Response): () => void {
  let set = clientsByUser.get(userId);
  if (!set) {
    set = new Set();
    clientsByUser.set(userId, set);
  }
  set.add(res);
  return () => {
    const existing = clientsByUser.get(userId);
    if (!existing) return;
    existing.delete(res);
    if (existing.size === 0) {
      clientsByUser.delete(userId);
    }
  };
}

export function publishUserSync(userId: string, syncVersion: number): void {
  const set = clientsByUser.get(userId);
  if (!set || set.size === 0) return;
  const payload = `event: sync\ndata: ${JSON.stringify({ syncVersion })}\n\n`;
  for (const res of set) {
    try {
      res.write(payload);
    } catch {
      // Ignore broken pipes; close handler cleans up.
    }
  }
}
