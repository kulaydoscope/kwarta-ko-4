import type { NextFunction, Request, Response } from 'express';
import { and, eq, gt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { userSessions, users } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  clearSessionCookie,
  hashToken,
  isSafeHttpUrl,
  parseCookies,
  SESSION_COOKIE_NAME,
  verifyCsrfForCookieMutation,
} from '../lib/security.ts';

export type DbUser = typeof users.$inferSelect;

export interface AuthRequest extends Request {
  authUser?: DbUser;
  authMethod?: 'firebase' | 'session';
  sessionId?: string;
}

async function resolveOrCreateFirebaseUser(
  uid: string,
  email: string | undefined,
  emailVerified: boolean | undefined,
  name: string | undefined,
  picture: string | undefined,
): Promise<DbUser | { conflict: string }> {
  const [byUid] = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
  const safePhoto = picture && isSafeHttpUrl(picture) ? picture : null;
  const normalizedEmail = (email ?? `${uid}@google-user.local`).trim().toLowerCase();

  if (byUid) {
    const [updated] = await db
      .update(users)
      .set({
        email: normalizedEmail,
        photoUrl: safePhoto ?? byUid.photoUrl,
        updatedAt: new Date(),
      })
      .where(eq(users.id, byUid.id))
      .returning();
    return updated ?? byUid;
  }

  // Guard against pre-account-takeover when a password account already holds this email.
  if (email) {
    const [byEmail] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
    if (byEmail) {
      if (byEmail.authProvider === 'password') {
        return {
          conflict:
            'An account with this email already uses email and password. Please sign in with your password instead.',
        };
      }
      if (emailVerified) {
        const [updated] = await db
          .update(users)
          .set({ uid, photoUrl: safePhoto ?? byEmail.photoUrl, updatedAt: new Date() })
          .where(eq(users.id, byEmail.id))
          .returning();
        return updated ?? byEmail;
      }
    }
  }

  const displayName = (name ?? '').trim().slice(0, 80) || normalizedEmail.split('@')[0] || 'User';
  const [created] = await db
    .insert(users)
    .values({
      uid,
      email: normalizedEmail,
      authProvider: 'google',
      displayName,
      photoUrl: safePhoto,
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: {
        email: normalizedEmail,
        updatedAt: new Date(),
      },
    })
    .returning();

  return created;
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;

  // 1. Firebase Auth ID Token (Google Sign-In / Firebase Console providers)
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    try {
      const decoded = await adminAuth.verifyIdToken(token);
      const userOrConflict = await resolveOrCreateFirebaseUser(
        decoded.uid,
        decoded.email,
        decoded.email_verified,
        typeof decoded.name === 'string' ? decoded.name : undefined,
        typeof decoded.picture === 'string' ? decoded.picture : undefined,
      );
      if ('conflict' in userOrConflict) {
        res.status(409).json({ error: userOrConflict.conflict, code: 'ACCOUNT_PROVIDER_CONFLICT' });
        return;
      }
      req.authUser = userOrConflict;
      req.authMethod = 'firebase';
      next();
      return;
    } catch (error) {
      console.error('Firebase token verification failed:', error instanceof Error ? error.message : 'unknown');
      res.status(401).json({ error: 'Your session expired or is invalid. Please sign in again.' });
      return;
    }
  }

  // 2. Opaque HttpOnly database-backed session cookie (Email & Password accounts)
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  if (!verifyCsrfForCookieMutation(req)) {
    res.status(403).json({ error: 'Request origin check failed.' });
    return;
  }

  try {
    const tokenHash = hashToken(rawToken);
    const now = new Date();
    const rows = await db
      .select({
        session: userSessions,
        user: users,
      })
      .from(userSessions)
      .innerJoin(users, eq(userSessions.userId, users.id))
      .where(and(eq(userSessions.tokenHash, tokenHash), gt(userSessions.expiresAt, now)))
      .limit(1);

    const match = rows[0];
    if (!match) {
      clearSessionCookie(res);
      res.status(401).json({ error: 'Your session expired. Please sign in again.' });
      return;
    }

    req.authUser = match.user;
    req.authMethod = 'session';
    req.sessionId = match.session.id;

    // Best-effort refresh of lastSeenAt without blocking response (at most once per 10 min)
    if (now.getTime() - match.session.lastSeenAt.getTime() > 10 * 60 * 1000) {
      void db
        .update(userSessions)
        .set({ lastSeenAt: now })
        .where(eq(userSessions.id, match.session.id))
        .catch(() => {});
    }

    next();
  } catch (error) {
    console.error('Session lookup failed:', error instanceof Error ? error.message : 'unknown');
    res.status(500).json({ error: 'Unable to verify your session right now.' });
  }
}
