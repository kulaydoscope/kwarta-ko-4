import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import { auditLogs, userSessions, users } from '../db/schema.ts';
import {
  checkRateLimit,
  clearSessionCookie,
  generateOpaqueToken,
  hashPassword,
  hashToken,
  parseCookies,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  setSessionCookie,
  verifyCsrfForCookieMutation,
  verifyPassword,
} from '../lib/security.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  bumpSyncAndAudit,
  notifySync,
  seedDefaultCategoriesIfNeeded,
  serializeUser,
  toIso,
} from './queries.ts';

const registerSchema = z.object({
  displayName: z.string().trim().min(1, 'Name is required.').max(80),
  email: z.string().trim().email('Enter a valid email address.').max(160),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(128, 'Password is too long.'),
});

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(160),
  password: z.string().min(1, 'Password is required.').max(128),
});

const updateProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  currencyCode: z.enum(['PHP', 'USD', 'EUR', 'SGD', 'JPY', 'GBP']).optional(),
  dateFormat: z.enum(['MMM d, yyyy', 'yyyy-MM-dd', 'dd/MM/yyyy', 'MM/dd/yyyy']).optional(),
  theme: z.enum(['light', 'dark', 'system']).optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8, 'New password must be at least 8 characters.').max(128),
});

async function issueSession(userId: string, userAgent: string | undefined, res: Response) {
  const token = generateOpaqueToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(userSessions).values({
    userId,
    tokenHash,
    userAgent: (userAgent ?? '').slice(0, 200),
    expiresAt,
  });
  setSessionCookie(res, token);
}

export function createAuthRouter(): Router {
  const router = Router();

  router.post('/register', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`register:${ip}`, 20, 10 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many registration attempts. Please try again later.' });
      return;
    }

    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid registration data.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const { displayName, password } = parsed.data;

    try {
      const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const passwordHash = await hashPassword(password);
      const uid = `pw:${crypto.randomUUID()}`;
      const [created] = await db
        .insert(users)
        .values({
          uid,
          email,
          passwordHash,
          authProvider: 'password',
          displayName,
        })
        .returning();

      await seedDefaultCategoriesIfNeeded(created.id);
      await db.insert(auditLogs).values({
        userId: created.id,
        action: 'register',
        entityType: 'user',
        entityId: created.id,
      });
      await issueSession(created.id, req.headers['user-agent'], res);

      res.status(201).json({ user: serializeUser(created) });
    } catch (error: unknown) {
      const pgCode = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code?: unknown }).code) : '';
      if (pgCode === '23505') {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }
      console.error('Register error:', error instanceof Error ? error.message : 'unknown');
      res.status(500).json({ error: 'Unable to create your account right now.' });
    }
  });

  router.post('/login', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`login:${ip}`, 30, 10 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait a few minutes.' });
      return;
    }

    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid credentials.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const { password } = parsed.data;

    try {
      const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (!user) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }
      if (user.authProvider === 'google' || !user.passwordHash) {
        res.status(400).json({ error: 'This account uses Google Sign-In. Continue with Google instead.' });
        return;
      }

      const valid = await verifyPassword(password, user.passwordHash);
      if (!valid) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      await issueSession(user.id, req.headers['user-agent'], res);
      await db.insert(auditLogs).values({
        userId: user.id,
        action: 'login',
        entityType: 'user',
        entityId: user.id,
      });

      res.json({ user: serializeUser(user) });
    } catch (error) {
      console.error('Login error:', error instanceof Error ? error.message : 'unknown');
      res.status(500).json({ error: 'Unable to sign in right now.' });
    }
  });

  router.post('/logout', async (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    const rawToken = cookies[SESSION_COOKIE_NAME];
    if (rawToken && !verifyCsrfForCookieMutation(req)) {
      res.status(403).json({ error: 'Request origin check failed.' });
      return;
    }
    try {
      if (rawToken) {
        await db.delete(userSessions).where(eq(userSessions.tokenHash, hashToken(rawToken)));
      }
    } catch (error) {
      console.error('Logout cleanup warning:', error instanceof Error ? error.message : 'unknown');
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  router.post('/logout-all', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      await db.delete(userSessions).where(eq(userSessions.userId, userId));
      clearSessionCookie(res);
      res.json({ ok: true });
    } catch (error) {
      console.error('Logout-all error:', error instanceof Error ? error.message : 'unknown');
      res.status(500).json({ error: 'Unable to revoke sessions right now.' });
    }
  });

  router.get('/me', requireAuth, async (req: AuthRequest, res) => {
    res.json({ user: serializeUser(req.authUser!) });
  });

  router.patch('/profile', requireAuth, async (req: AuthRequest, res) => {
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid profile update.' });
      return;
    }
    const user = req.authUser!;
    try {
      const result = await db.transaction(async (tx) => {
        const [updated] = await tx
          .update(users)
          .set({
            displayName: parsed.data.displayName ?? user.displayName,
            currencyCode: parsed.data.currencyCode ?? user.currencyCode,
            dateFormat: parsed.data.dateFormat ?? user.dateFormat,
            theme: parsed.data.theme ?? user.theme,
            updatedAt: new Date(),
          })
          .where(eq(users.id, user.id))
          .returning();

        const syncVersion = await bumpSyncAndAudit(tx, user.id, 'update_profile', 'user', user.id);
        return { user: serializeUser({ ...updated, syncVersion }), syncVersion };
      });
      notifySync(user.id, result.syncVersion);
      res.json(result);
    } catch (error) {
      console.error('Profile update failed:', error instanceof Error ? error.message : 'unknown');
      res.status(500).json({ error: 'Unable to save preferences right now.' });
    }
  });

  router.post('/change-password', requireAuth, async (req: AuthRequest, res) => {
    const user = req.authUser!;
    if (user.authProvider !== 'password' || !user.passwordHash) {
      res.status(400).json({ error: 'Password changes are managed through your Google account.' });
      return;
    }

    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid password input.' });
      return;
    }

    try {
      const valid = await verifyPassword(parsed.data.currentPassword, user.passwordHash);
      if (!valid) {
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }
      const nextHash = await hashPassword(parsed.data.newPassword);
      await db.transaction(async (tx) => {
        await tx
          .update(users)
          .set({ passwordHash: nextHash, updatedAt: new Date() })
          .where(eq(users.id, user.id));
        // Revoke other existing sessions for security, then reissue current session
        await tx.delete(userSessions).where(eq(userSessions.userId, user.id));
        await tx.insert(auditLogs).values({
          userId: user.id,
          action: 'change_password',
          entityType: 'user',
          entityId: user.id,
        });
      });
      await issueSession(user.id, req.headers['user-agent'], res);
      res.json({ ok: true });
    } catch (error) {
      console.error('Change password error:', error instanceof Error ? error.message : 'unknown');
      res.status(500).json({ error: 'Unable to update your password right now.' });
    }
  });

  router.get('/audit-logs', requireAuth, async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.userId, req.authUser!.id))
        .orderBy(desc(auditLogs.createdAt))
        .limit(30);
      res.json({
        logs: rows.map((r) => ({
          id: r.id,
          action: r.action,
          entityType: r.entityType,
          createdAt: toIso(r.createdAt),
        })),
      });
    } catch (error) {
      console.error('Audit log fetch failed:', error instanceof Error ? error.message : 'unknown');
      res.status(500).json({ error: 'Unable to load recent activity.' });
    }
  });

  return router;
}
