import express, { Router, type NextFunction, type Response } from 'express';
import { and, count, eq, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  accounts,
  attachmentBlobs,
  attachments,
  budgets,
  categories,
  deliveries,
  loanRepayments,
  loans,
  transactions,
  transfers,
  upcomingExpenses,
  users,
} from '../db/schema.ts';
import {
  detectMimeFromMagicBytes,
  isSafeHexColor,
  isValidUuid,
  sanitizeFileName,
  sha256Buffer,
} from '../lib/security.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { formatCurrency, isValidIsoDate } from '../shared/finance.ts';
import {
  ALLOWED_ATTACHMENT_MIMES,
  MAX_ATTACHMENT_BYTES,
  type CurrencyCode,
} from '../shared/types.ts';
import {
  AppHttpError,
  assertAccountOwned,
  assertAttachmentOwned,
  assertCategoryOwned,
  bumpSyncAndAudit,
  computeSingleAccountBalanceDb,
  getAttachmentMapForIds,
  getBootstrapForUser,
  notifySync,
  runWithIdempotency,
  serializeAccount,
  serializeAttachment,
  serializeBudget,
  serializeCategory,
  serializeDelivery,
  serializeLoan,
  serializeRepayment,
  serializeTransaction,
  serializeTransfer,
  serializeUpcoming,
} from './queries.ts';
import { subscribeUserSync } from './sync-hub.ts';

const isoDateSchema = z.string().refine(isValidIsoDate, 'Use a valid YYYY-MM-DD date.');
const hexColorSchema = z.string().refine(isSafeHexColor, 'Use a 6-digit hex color.');
const uuidSchema = z.string().refine(isValidUuid, 'Invalid identifier.');
const positiveCentavos = z.number().int().positive('Amount must be greater than zero.').max(900_000_000_000);
const nonNegCentavos = z.number().int().min(0).max(900_000_000_000);
const signedCentavos = z.number().int().min(-900_000_000_000).max(900_000_000_000);

const accountCreateSchema = z.object({
  name: z.string().trim().min(1, 'Account name is required.').max(80),
  accountType: z.enum(['bank', 'ewallet', 'cash', 'credit', 'savings', 'other']),
  institution: z.string().trim().min(1).max(80),
  openingBalanceCentavos: signedCentavos.default(0),
  color: hexColorSchema.default('#0F6A4B'),
  notes: z.string().trim().max(400).default(''),
});

const accountUpdateSchema = accountCreateSchema.partial().extend({
  isArchived: z.boolean().optional(),
  expectedVersion: z.number().int().positive().optional(),
});

const categoryCreateSchema = z.object({
  name: z.string().trim().min(1, 'Category name is required.').max(60),
  kind: z.enum(['income', 'expense']),
  color: hexColorSchema.default('#0F6A4B'),
  icon: z.string().trim().min(1).max(40).default('tag'),
});

const categoryUpdateSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  color: hexColorSchema.optional(),
  icon: z.string().trim().min(1).max(40).optional(),
  isArchived: z.boolean().optional(),
  expectedVersion: z.number().int().positive().optional(),
});

const txCreateSchema = z.object({
  kind: z.enum(['income', 'expense']),
  amountCentavos: positiveCentavos,
  title: z.string().trim().min(1, 'Description is required.').max(140),
  categoryId: uuidSchema.nullable().optional(),
  accountId: uuidSchema.nullable().optional(),
  transactionDate: isoDateSchema,
  paymentStatus: z.enum(['paid', 'unpaid']).default('paid'),
  notes: z.string().trim().max(1000).default(''),
  attachmentId: uuidSchema.nullable().optional(),
});

const txUpdateSchema = txCreateSchema.partial().extend({
  expectedVersion: z.number().int().positive().optional(),
});

const transferCreateSchema = z.object({
  fromAccountId: uuidSchema,
  toAccountId: uuidSchema,
  amountCentavos: positiveCentavos,
  transferDate: isoDateSchema,
  notes: z.string().trim().max(400).default(''),
});

const transferUpdateSchema = transferCreateSchema.partial().extend({
  expectedVersion: z.number().int().positive().optional(),
});

const upcomingCreateSchema = z.object({
  description: z.string().trim().min(1, 'Description is required.').max(140),
  amountCentavos: positiveCentavos,
  categoryId: uuidSchema.nullable().optional(),
  accountId: uuidSchema.nullable().optional(),
  dueDate: isoDateSchema,
  notes: z.string().trim().max(600).default(''),
});

const upcomingUpdateSchema = upcomingCreateSchema.partial().extend({
  expectedVersion: z.number().int().positive().optional(),
});

const upcomingPaySchema = z.object({
  accountId: uuidSchema,
  paidDate: isoDateSchema,
  amountCentavos: positiveCentavos.optional(),
  notes: z.string().trim().max(600).optional(),
  expectedVersion: z.number().int().positive().optional(),
});

const budgetCreateSchema = z.object({
  categoryId: uuidSchema,
  amountCentavos: positiveCentavos,
  period: z.enum(['weekly', 'monthly', 'yearly']).default('monthly'),
  notes: z.string().trim().max(300).default(''),
});

const budgetUpdateSchema = budgetCreateSchema.partial().extend({
  expectedVersion: z.number().int().positive().optional(),
});

const loanCreateSchema = z.object({
  direction: z.enum(['borrowed', 'lent']),
  counterparty: z.string().trim().min(1, 'Lender or borrower name is required.').max(100),
  principalCentavos: positiveCentavos,
  startDate: isoDateSchema,
  dueDate: isoDateSchema.nullable().optional(),
  notes: z.string().trim().max(600).default(''),
});

const loanUpdateSchema = loanCreateSchema.partial().extend({
  status: z.enum(['active', 'settled']).optional(),
  expectedVersion: z.number().int().positive().optional(),
});

const repaymentCreateSchema = z.object({
  amountCentavos: positiveCentavos,
  repaymentDate: isoDateSchema,
  status: z.enum(['completed', 'scheduled']).default('completed'),
  accountId: uuidSchema.nullable().optional(),
  notes: z.string().trim().max(400).default(''),
});

const repaymentUpdateSchema = z.object({
  status: z.enum(['completed', 'scheduled']),
  repaymentDate: isoDateSchema.optional(),
  notes: z.string().trim().max(400).optional(),
});

const deliveryStatusEnum = z.enum([
  'ordered',
  'to_ship',
  'shipped',
  'out_for_delivery',
  'delivered',
  'cancelled',
  'returned',
]);

const deliveryCreateSchema = z.object({
  platform: z.enum(['Shopee', 'TikTok Shop']),
  productName: z.string().trim().min(1, 'Product or order name is required.').max(160),
  orderRef: z.string().trim().max(80).default(''),
  orderDate: isoDateSchema,
  expectedArrivalDate: isoDateSchema.nullable().optional(),
  actualArrivalDate: isoDateSchema.nullable().optional(),
  amountCentavos: nonNegCentavos.default(0),
  status: deliveryStatusEnum.default('ordered'),
  notes: z.string().trim().max(600).default(''),
  attachmentId: uuidSchema.nullable().optional(),
});

const deliveryUpdateSchema = deliveryCreateSchema.partial().extend({
  expectedVersion: z.number().int().positive().optional(),
});

function asyncRoute(fn: (req: AuthRequest, res: Response) => Promise<void>) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    void fn(req, res).catch((err) => {
      if (err instanceof AppHttpError) {
        res.status(err.status).json({ error: err.message, code: err.code, ...(err.details ? { details: err.details } : {}) });
        return;
      }
      const pgCode = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (pgCode === '23505') {
        res.status(409).json({ error: 'A duplicate record conflict occurred.', code: 'DUPLICATE' });
        return;
      }
      if (pgCode === '23503') {
        res.status(409).json({ error: 'This record is still referenced by existing entries.', code: 'IN_USE' });
        return;
      }
      next(err);
    });
  };
}

function getIdempotencyKey(req: AuthRequest): string | undefined {
  const raw = req.headers['x-idempotency-key'];
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

function requireParamUuid(req: AuthRequest, key = 'id'): string {
  const val = String(req.params[key] ?? '');
  if (!isValidUuid(val)) {
    throw new AppHttpError(400, 'Invalid record identifier.', 'INVALID_ID');
  }
  return val;
}

async function syncLoanStatus(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], userId: string, loanId: string) {
  const [loan] = await tx
    .select()
    .from(loans)
    .where(and(eq(loans.id, loanId), eq(loans.userId, userId)))
    .limit(1);
  if (!loan) return null;

  const [sumRow] = await tx
    .select({
      total: sql<string>`COALESCE(SUM(${loanRepayments.amountCentavos}), 0)`,
    })
    .from(loanRepayments)
    .where(
      and(
        eq(loanRepayments.loanId, loanId),
        eq(loanRepayments.userId, userId),
        eq(loanRepayments.status, 'completed'),
      ),
    );
  const completed = Number(sumRow?.total ?? 0);
  const nextStatus = completed >= Number(loan.principalCentavos) ? 'settled' : 'active';
  if (loan.status !== nextStatus) {
    const [updated] = await tx
      .update(loans)
      .set({ status: nextStatus, version: loan.version + 1, updatedAt: new Date() })
      .where(and(eq(loans.id, loanId), eq(loans.userId, userId)))
      .returning();
    return updated ?? loan;
  }
  return loan;
}

export function createFinanceRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  // --- Bootstrap & Sync ---
  router.get(
    '/bootstrap',
    asyncRoute(async (req, res) => {
      const data = await getBootstrapForUser(req.authUser!.id);
      res.json(data);
    }),
  );

  router.get(
    '/sync/status',
    asyncRoute(async (req, res) => {
      const [row] = await db
        .select({ syncVersion: users.syncVersion })
        .from(users)
        .where(eq(users.id, req.authUser!.id))
        .limit(1);
      res.json({ syncVersion: Number(row?.syncVersion ?? 1), serverTime: new Date().toISOString() });
    }),
  );

  router.get('/sync/events', (req: AuthRequest, res) => {
    const userId = req.authUser!.id;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'private, no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: ${JSON.stringify({ syncVersion: Number(req.authUser!.syncVersion ?? 1) })}\n\n`);

    const unsubscribe = subscribeUserSync(userId, res);
    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
  });

  // --- Accounts ---
  router.post(
    '/accounts',
    asyncRoute(async (req, res) => {
      const parsed = accountCreateSchema.safeParse(req.body);
      if (!parsed.success) throw new AppHttpError(400, parsed.error.issues[0]?.message ?? 'Invalid account.');
      const userId = req.authUser!.id;

      const out = await runWithIdempotency(userId, getIdempotencyKey(req), 'POST /api/accounts', async () => {
        const result = await db.transaction(async (tx) => {
          const [created] = await tx
            .insert(accounts)
            .values({ userId, ...parsed.data })
            .returning();
          const syncVersion = await bumpSyncAndAudit(tx, userId, 'create_account', 'account', created.id);
          return { account: serializeAccount(created), syncVersion };
        });
        notifySync(userId, result.syncVersion);
        return { status: 201, body: result };
      });
      res.status(out.status).json(out.body);
    }),
  );

  router.patch(
    '/accounts/:id',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const parsed = accountUpdateSchema.safeParse(req.body);
      if (!parsed.success) throw new AppHttpError(400, parsed.error.issues[0]?.message ?? 'Invalid account update.');
      const userId = req.authUser!.id;
      const { expectedVersion, ...fields } = parsed.data;

      const result = await db.transaction(async (tx) => {
        const existing = await assertAccountOwned(tx, userId, id);
        if (expectedVersion !== undefined && existing.version !== expectedVersion) {
          throw new AppHttpError(409, 'This account was changed elsewhere. Refreshing latest data.', 'CONFLICT', {
            latest: serializeAccount(existing),
          });
        }
        const [updated] = await tx
          .update(accounts)
          .set({
            ...fields,
            version: existing.version + 1,
            updatedAt: new Date(),
          })
          .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
          .returning();
        const syncVersion = await bumpSyncAndAudit(tx, userId, 'update_account', 'account', id);
        return { account: serializeAccount(updated), syncVersion };
      });
      notifySync(userId, result.syncVersion);
      res.json(result);
    }),
  );

  router.delete(
    '/accounts/:id',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const userId = req.authUser!.id;
      const archiveOnly = req.query['archive'] === 'true';

      const result = await db.transaction(async (tx) => {
        const existing = await assertAccountOwned(tx, userId, id);
        const [[txRef], [trRef], [upRef], [repRef]] = await Promise.all([
          tx.select({ c: count() }).from(transactions).where(and(eq(transactions.userId, userId), eq(transactions.accountId, id))),
          tx.select({ c: count() }).from(transfers).where(and(eq(transfers.userId, userId), or(eq(transfers.fromAccountId, id), eq(transfers.toAccountId, id)))),
          tx.select({ c: count() }).from(upcomingExpenses).where(and(eq(upcomingExpenses.userId, userId), eq(upcomingExpenses.accountId, id))),
          tx.select({ c: count() }).from(loanRepayments).where(and(eq(loanRepayments.userId, userId), eq(loanRepayments.accountId, id))),
        ]);
        const refs = Number(txRef.c) + Number(trRef.c) + Number(upRef.c) + Number(repRef.c);

        if (refs > 0 || archiveOnly) {
          if (!archiveOnly && refs > 0) {
            throw new AppHttpError(
              409,
              `This account is linked to ${refs} existing record${refs === 1 ? '' : 's'}. Archive it instead to preserve history.`,
              'IN_USE',
              { referenceCount: refs },
            );
          }
          const [archived] = await tx
            .update(accounts)
            .set({ isArchived: true, version: existing.version + 1, updatedAt: new Date() })
            .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
            .returning();
          const syncVersion = await bumpSyncAndAudit(tx, userId, 'archive_account', 'account', id);
          return { archived: true, account: serializeAccount(archived), syncVersion };
        }

        await tx.delete(accounts).where(and(eq(accounts.id, id), eq(accounts.userId, userId)));
        const syncVersion = await bumpSyncAndAudit(tx, userId, 'delete_account', 'account', id);
        return { deleted: true, id, syncVersion };
      });
      notifySync(userId, result.syncVersion);
      res.json(result);
    }),
  );

  // --- Categories ---
  router.post(
    '/categories',
    asyncRoute(async (req, res) => {
      const parsed = categoryCreateSchema.safeParse(req.body);
      if (!parsed.success) throw new AppHttpError(400, parsed.error.issues[0]?.message ?? 'Invalid category.');
      const userId = req.authUser!.id;

      const out = await runWithIdempotency(userId, getIdempotencyKey(req), 'POST /api/categories', async () => {
        const result = await db.transaction(async (tx) => {
          const [created] = await tx
            .insert(categories)
            .values({ userId, ...parsed.data, isDefault: false, isArchived: false })
            .returning();
          const syncVersion = await bumpSyncAndAudit(tx, userId, 'create_category', 'category', created.id);
          return { category: serializeCategory(created), syncVersion };
        });
        notifySync(userId, result.syncVersion);
        return { status: 201, body: result };
      });
      res.status(out.status).json(out.body);
    }),
  );

  router.patch(
    '/categories/:id',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const parsed = categoryUpdateSchema.safeParse(req.body);
      if (!parsed.success) throw new AppHttpError(400, parsed.error.issues[0]?.message ?? 'Invalid category update.');
      const userId = req.authUser!.id;
      const { expectedVersion, ...fields } = parsed.data;

      const result = await db.transaction(async (tx) => {
        const existing = await assertCategoryOwned(tx, userId, id);
        if (expectedVersion !== undefined && existing.version !== expectedVersion) {
          throw new AppHttpError(409, 'This category was updated elsewhere.', 'CONFLICT', {
            latest: serializeCategory(existing),
          });
        }
        const [updated] = await tx
          .update(categories)
          .set({ ...fields, version: existing.version + 1, updatedAt: new Date() })
          .where(and(eq(categories.id, id), eq(categories.userId, userId)))
          .returning();
        const syncVersion = await bumpSyncAndAudit(tx, userId, 'update_category', 'category', id);
        return { category: serializeCategory(updated), syncVersion };
      });
      notifySync(userId, result.syncVersion);
      res.json(result);
    }),
  );

  router.delete(
    '/categories/:id',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const userId = req.authUser!.id;
      const reassignTo = typeof req.query['reassignTo'] === 'string' ? req.query['reassignTo'] : undefined;
      const archiveOnly = req.query['archive'] === 'true';

      const result = await db.transaction(async (tx) => {
        const existing = await assertCategoryOwned(tx, userId, id);
        if (reassignTo) {
          if (!isValidUuid(reassignTo) || reassignTo === id) {
            throw new AppHttpError(400, 'Choose a different category for reassignment.');
          }
          const target = await assertCategoryOwned(tx, userId, reassignTo);
          if (target.kind !== existing.kind) {
            throw new AppHttpError(400, 'Replacement category must have the same type (income or expense).');
          }
          await tx
            .update(transactions)
            .set({ categoryId: target.id })
            .where(and(eq(transactions.userId, userId), eq(transactions.categoryId, id)));
          await tx
            .update(upcomingExpenses)
            .set({ categoryId: target.id })
            .where(and(eq(upcomingExpenses.userId, userId), eq(upcomingExpenses.categoryId, id)));
          await tx
            .update(budgets)
            .set({ categoryId: target.id })
            .where(and(eq(budgets.userId, userId), eq(budgets.categoryId, id)));
        }

        const [[txRef], [upRef], [bRef]] = await Promise.all([
          tx.select({ c: count() }).from(transactions).where(and(eq(transactions.userId, userId), eq(transactions.categoryId, id))),
          tx.select({ c: count() }).from(upcomingExpenses).where(and(eq(upcomingExpenses.userId, userId), eq(upcomingExpenses.categoryId, id))),
          tx.select({ c: count() }).from(budgets).where(and(eq(budgets.userId, userId), eq(budgets.categoryId, id))),
        ]);
        const refs = Number(txRef.c) + Number(upRef.c) + Number(bRef.c);

        if (archiveOnly || refs > 0) {
          if (!archiveOnly && refs > 0) {
            throw new AppHttpError(
              409,
              `This category is used by ${refs} record${refs === 1 ? '' : 's'}. Reassign them or archive the category to keep history intact.`,
              'IN_USE',
              { referenceCount: refs },
            );
          }
          const [archived] = await tx
            .update(categories)
            .set({ isArchived: true, version: existing.version + 1, updatedAt: new Date() })
            .where(and(eq(categories.id, id), eq(categories.userId, userId)))
            .returning();
          const syncVersion = await bumpSyncAndAudit(tx, userId, 'archive_category', 'category', id);
          return { archived: true, category: serializeCategory(archived), syncVersion };
        }

        await tx.delete(categories).where(and(eq(categories.id, id), eq(categories.userId, userId)));
        const syncVersion = await bumpSyncAndAudit(tx, userId, 'delete_category', 'category', id);
        return { deleted: true, id, syncVersion };
      });
      notifySync(userId, result.syncVersion);
      res.json(result);
    }),
  );

  // --- Transactions (Income & Expenses) ---
  router.post(
    '/transactions',
    asyncRoute(async (req, res) => {
      const parsed = txCreateSchema.safeParse(req.body);
      if (!parsed.success) throw new AppHttpError(400, parsed.error.issues[0]?.message ?? 'Invalid transaction.');
      const userId = req.authUser!.id;
      const data = parsed.data;
      const paymentStatus = data.kind === 'income' ? 'paid' : data.paymentStatus;

      if (paymentStatus === 'paid' && !data.accountId) {
        throw new AppHttpError(400, 'Select an account for a paid transaction.');
      }

      const out = await runWithIdempotency(userId, getIdempotencyKey(req), 'POST /api/transactions', async () => {
        const result = await db.transaction(async (tx) => {
          if (data.accountId) await assertAccountOwned(tx, userId, data.accountId);
          if (data.categoryId) {
            const cat = await assertCategoryOwned(tx, userId, data.categoryId);
            if (cat.kind !== data.kind) {
              throw new AppHttpError(400, 'Selected category does not match the transaction type.');
            }
          }
          if (data.attachmentId) await assertAttachmentOwned(tx, userId, data.attachmentId);

          const [created] = await tx
            .insert(transactions)
            .values({
              userId,
              kind: data.kind,
              amountCentavos: data.amountCentavos,
              title: data.title,
              categoryId: data.categoryId ?? null,
              accountId: data.accountId ?? null,
              transactionDate: data.transactionDate,
              paymentStatus,
              notes: data.notes,
              attachmentId: data.attachmentId ?? null,
            })
            .returning();
          const syncVersion = await bumpSyncAndAudit(tx, userId, 'create_transaction', 'transaction', created.id);
          return { created, syncVersion };
        });

        const attMap = await getAttachmentMapForIds(userId, [result.created.attachmentId]);
        notifySync(userId, result.syncVersion);
        return {
          status: 201,
          body: { transaction: serializeTransaction(result.created, attMap), syncVersion: result.syncVersion },
        };
      });
      res.status(out.status).json(out.body);
    }),
  );

  router.patch(
    '/transactions/:id',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const parsed = txUpdateSchema.safeParse(req.body);
      if (!parsed.success) throw new AppHttpError(400, parsed.error.issues[0]?.message ?? 'Invalid transaction update.');
      const userId = req.authUser!.id;
      const { expectedVersion, ...fields } = parsed.data;

      const result = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(transactions)
          .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
          .limit(1);
        if (!existing) throw new AppHttpError(404, 'Transaction not found.');

        if (expectedVersion !== undefined && existing.version !== expectedVersion) {
          const attMap = await getAttachmentMapForIds(userId, [existing.attachmentId]);
          throw new AppHttpError(409, 'This transaction was updated elsewhere. Refreshing latest data.', 'CONFLICT', {
            latest: serializeTransaction(existing, attMap),
          });
        }

        const nextKind = fields.kind ?? (existing.kind as 'income' | 'expense');
        const nextStatus = nextKind === 'income' ? 'paid' : (fields.paymentStatus ?? (existing.paymentStatus as 'paid' | 'unpaid'));
        const nextAccountId = fields.accountId !== undefined ? fields.accountId : existing.accountId;
        const nextCategoryId = fields.categoryId !== undefined ? fields.categoryId : existing.categoryId;
        const nextAttachmentId = fields.attachmentId !== undefined ? fields.attachmentId : existing.attachmentId;

        if (nextStatus === 'paid' && !nextAccountId) {
          throw new AppHttpError(400, 'Select an account for a paid transaction.');
        }
        if (nextAccountId) await assertAccountOwned(tx, userId, nextAccountId);
        if (nextCategoryId) {
          const cat = await assertCategoryOwned(tx, userId, nextCategoryId);
          if (cat.kind !== nextKind) {
            throw new AppHttpError(400, 'Selected category does not match the transaction type.');
          }
        }
        if (nextAttachmentId) await assertAttachmentOwned(tx, userId, nextAttachmentId);

        const [updated] = await tx
          .update(transactions)
          .set({
            kind: nextKind,
            amountCentavos: fields.amountCentavos ?? existing.amountCentavos,
            title: fields.title ?? existing.title,
            categoryId: nextCategoryId,
            accountId: nextAccountId,
            transactionDate: fields.transactionDate ?? existing.transactionDate,
            paymentStatus: nextStatus,
            notes: fields.notes ?? existing.notes,
            attachmentId: nextAttachmentId,
            version: existing.version + 1,
            updatedAt: new Date(),
          })
          .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
          .returning();

        const syncVersion = await bumpSyncAndAudit(tx, userId, 'update_transaction', 'transaction', id);
        return { updated, syncVersion };
      });

      const attMap = await getAttachmentMapForIds(userId, [result.updated.attachmentId]);
      notifySync(userId, result.syncVersion);
      res.json({ transaction: serializeTransaction(result.updated, attMap), syncVersion: result.syncVersion });
    }),
  );

  router.delete(
    '/transactions/:id',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const userId = req.authUser!.id;

      const result = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(transactions)
          .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
          .limit(1);
        if (!existing) throw new AppHttpError(404, 'Transaction not found.');

        // If this paid expense came from an upcoming expense, reopen the upcoming expense cleanly.
        if (existing.upcomingExpenseId) {
          await tx
            .update(upcomingExpenses)
            .set({ status: 'upcoming', paidTransactionId: null, paidAt: null, updatedAt: new Date() })
            .where(and(eq(upcomingExpenses.id, existing.upcomingExpenseId), eq(upcomingExpenses.userId, userId)));
        }

        await tx.delete(transactions).where(and(eq(transactions.id, id), eq(transactions.userId, userId)));
        const syncVersion = await bumpSyncAndAudit(tx, userId, 'delete_transaction', 'transaction', id);
        return { deleted: true, id, reopenedUpcomingId: existing.upcomingExpenseId, syncVersion };
      });
      notifySync(userId, result.syncVersion);
      res.json(result);
    }),
  );

  // --- Transfers ---
  router.post(
    '/transfers',
    asyncRoute(async (req, res) => {
      const parsed = transferCreateSchema.safeParse(req.body);
      if (!parsed.success) throw new AppHttpError(400, parsed.error.issues[0]?.message ?? 'Invalid transfer.');
      const userId = req.authUser!.id;
      const currency = (req.authUser!.currencyCode as CurrencyCode) || 'PHP';
      const data = parsed.data;

      if (data.fromAccountId === data.toAccountId) {
        throw new AppHttpError(400, 'Source and destination accounts must be different.');
      }

      const out = await runWithIdempotency(userId, getIdempotencyKey(req), 'POST /api/transfers', async () => {
        const result = await db.transaction(async (tx) => {
          const fromAcc = await assertAccountOwned(tx, userId, data.fromAccountId);
          await assertAccountOwned(tx, userId, data.toAccountId);

          if (fromAcc.accountType !== 'credit') {
            const available = await computeSingleAccountBalanceDb(tx, userId, fromAcc.id);
            if (data.amountCentavos > available) {
              throw new AppHttpError(
                400,
                `Insufficient funds in ${fromAcc.name}. Available balance: ${formatCurrency(available, currency)}.`,
                'INSUFFICIENT_FUNDS',
              );
            }
          }

          const [created] = await tx
            .insert(transfers)
            .values({ userId, ...data })
            .returning();
          const syncVersion = await bumpSyncAndAudit(tx, userId, 'create_transfer', 'transfer', created.id);
          return { transfer: serializeTransfer(created), syncVersion };
        });
        notifySync(userId, result.syncVersion);
        return { status: 201, body: result };
      });
      res.status(out.status).json(out.body);
    }),
  );

  router.patch(
    '/transfers/:id',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const parsed = transferUpdateSchema.safeParse(req.body);
      if (!parsed.success) throw new AppHttpError(400, parsed.error.issues[0]?.message ?? 'Invalid transfer update.');
      const userId = req.authUser!.id;
      const currency = (req.authUser!.currencyCode as CurrencyCode) || 'PHP';
      const { expectedVersion, ...fields } = parsed.data;

      const result = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(transfers)
          .where(and(eq(transfers.id, id), eq(transfers.userId, userId)))
          .limit(1);
        if (!existing) throw new AppHttpError(404, 'Transfer not found.');

        if (expectedVersion !== undefined && existing.version !== expectedVersion) {
          throw new AppHttpError(409, 'This transfer was updated elsewhere.', 'CONFLICT', {
            latest: serializeTransfer(existing),
          });
        }

        const nextFrom = fields.fromAccountId ?? existing.fromAccountId;
        const nextTo = fields.toAccountId ?? existing.toAccountId;
        const nextAmount = fields.amountCentavos ?? Number(existing.amountCentavos);

        if (nextFrom === nextTo) {
          throw new AppHttpError(400, 'Source and destination accounts must be different.');
        }
        const fromAcc = await assertAccountOwned(tx, userId, nextFrom);
        await assertAccountOwned(tx, userId, nextTo);

        if (fromAcc.accountType !== 'credit') {
          const available = await computeSingleAccountBalanceDb(tx, userId, fromAcc.id, id);
          if (nextAmount > available) {
            throw new AppHttpError(
              400,
              `Insufficient funds in ${fromAcc.name}. Available balance: ${formatCurrency(available, currency)}.`,
              'INSUFFICIENT_FUNDS',
            );
          }
        }

        const [updated] = await tx
          .update(transfers)
          .set({
            fromAccountId: nextFrom,
            toAccountId: nextTo,
            amountCentavos: nextAmount,
            transferDate: fields.transferDate ?? existing.transferDate,
            notes: fields.notes ?? existing.notes,
            version: existing.version + 1,
            updatedAt: new Date(),
          })
          .where(and(eq(transfers.id, id), eq(transfers.userId, userId)))
          .returning();

        const syncVersion = await bumpSyncAndAudit(tx, userId, 'update_transfer', 'transfer', id);
        return { transfer: serializeTransfer(updated), syncVersion };
      });
      notifySync(userId, result.syncVersion);
      res.json(result);
    }),
  );

  router.delete(
    '/transfers/:id',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const userId = req.authUser!.id;
      const result = await db.transaction(async (tx) => {
        const [deleted] = await tx
          .delete(transfers)
          .where(and(eq(transfers.id, id), eq(transfers.userId, userId)))
          .returning({ id: transfers.id });
        if (!deleted) throw new AppHttpError(404, 'Transfer not found.');
        const syncVersion = await bumpSyncAndAudit(tx, userId, 'delete_transfer', 'transfer', id);
        return { deleted: true, id, syncVersion };
      });
      notifySync(userId, result.syncVersion);
      res.json(result);
    }),
  );

  // --- Upcoming Expenses ---
  router.post(
    '/upcoming',
    asyncRoute(async (req, res) => {
      const parsed = upcomingCreateSchema.safeParse(req.body);
      if (!parsed.success) throw new AppHttpError(400, parsed.error.issues[0]?.message ?? 'Invalid upcoming expense.');
      const userId = req.authUser!.id;

      const out = await runWithIdempotency(userId, getIdempotencyKey(req), 'POST /api/upcoming', async () => {
        const result = await db.transaction(async (tx) => {
          if (parsed.data.accountId) await assertAccountOwned(tx, userId, parsed.data.accountId);
          if (parsed.data.categoryId) await assertCategoryOwned(tx, userId, parsed.data.categoryId);
          const [created] = await tx
            .insert(upcomingExpenses)
            .values({
              userId,
              description: parsed.data.description,
              amountCentavos: parsed.data.amountCentavos,
              categoryId: parsed.data.categoryId ?? null,
              accountId: parsed.data.accountId ?? null,
              dueDate: parsed.data.dueDate,
              notes: parsed.data.notes,
              status: 'upcoming',
            })
            .returning();
          const syncVersion = await bumpSyncAndAudit(tx, userId, 'create_upcoming', 'upcoming_expense', created.id);
          return { upcomingExpense: serializeUpcoming(created), syncVersion };
        });
        notifySync(userId, result.syncVersion);
        return { status: 201, body: result };
      });
      res.status(out.status).json(out.body);
    }),
  );

  router.patch(
    '/upcoming/:id',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const parsed = upcomingUpdateSchema.safeParse(req.body);
      if (!parsed.success) throw new AppHttpError(400, parsed.error.issues[0]?.message ?? 'Invalid update.');
      const userId = req.authUser!.id;
      const { expectedVersion, ...fields } = parsed.data;

      const result = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(upcomingExpenses)
          .where(and(eq(upcomingExpenses.id, id), eq(upcomingExpenses.userId, userId)))
          .limit(1);
        if (!existing) throw new AppHttpError(404, 'Upcoming expense not found.');
        if (expectedVersion !== undefined && existing.version !== expectedVersion) {
          throw new AppHttpError(409, 'This upcoming expense was updated elsewhere.', 'CONFLICT', {
            latest: serializeUpcoming(existing),
          });
        }
        if (fields.accountId) await assertAccountOwned(tx, userId, fields.accountId);
        if (fields.categoryId) await assertCategoryOwned(tx, userId, fields.categoryId);

        const [updated] = await tx
          .update(upcomingExpenses)
          .set({
            description: fields.description ?? existing.description,
            amountCentavos: fields.amountCentavos ?? existing.amountCentavos,
            categoryId: fields.categoryId !== undefined ? fields.categoryId : existing.categoryId,
            accountId: fields.accountId !== undefined ? fields.accountId : existing.accountId,
            dueDate: fields.dueDate ?? existing.dueDate,
            notes: fields.notes ?? existing.notes,
            version: existing.version + 1,
            updatedAt: new Date(),
          })
          .where(and(eq(upcomingExpenses.id, id), eq(upcomingExpenses.userId, userId)))
          .returning();

        const syncVersion = await bumpSyncAndAudit(tx, userId, 'update_upcoming', 'upcoming_expense', id);
        return { upcomingExpense: serializeUpcoming(updated), syncVersion };
      });
      notifySync(userId, result.syncVersion);
      res.json(result);
    }),
  );

  router.post(
    '/upcoming/:id/pay',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const parsed = upcomingPaySchema.safeParse(req.body);
      if (!parsed.success) throw new AppHttpError(400, parsed.error.issues[0]?.message ?? 'Invalid payment details.');
      const userId = req.authUser!.id;

      const result = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(upcomingExpenses)
          .where(and(eq(upcomingExpenses.id, id), eq(upcomingExpenses.userId, userId)))
          .limit(1);
        if (!existing) throw new AppHttpError(404, 'Upcoming expense not found.');
        if (existing.status === 'paid' || existing.paidTransactionId) {
          throw new AppHttpError(409, 'This expense has already been marked as paid.', 'ALREADY_PAID');
        }
        if (parsed.data.expectedVersion !== undefined && existing.version !== parsed.data.expectedVersion) {
          throw new AppHttpError(409, 'This upcoming expense was updated elsewhere.', 'CONFLICT', {
            latest: serializeUpcoming(existing),
          });
        }

        await assertAccountOwned(tx, userId, parsed.data.accountId);
        const amountCentavos = parsed.data.amountCentavos ?? Number(existing.amountCentavos);
        const notes = parsed.data.notes !== undefined ? parsed.data.notes : existing.notes;

        const [createdTx] = await tx
          .insert(transactions)
          .values({
            userId,
            kind: 'expense',
            amountCentavos,
            title: existing.description,
            categoryId: existing.categoryId,
            accountId: parsed.data.accountId,
            transactionDate: parsed.data.paidDate,
            paymentStatus: 'paid',
            notes,
            upcomingExpenseId: existing.id,
          })
          .returning();

        const [updatedUpcoming] = await tx
          .update(upcomingExpenses)
          .set({
            status: 'paid',
            accountId: parsed.data.accountId,
            amountCentavos,
            paidTransactionId: createdTx.id,
            paidAt: new Date(),
            version: existing.version + 1,
            updatedAt: new Date(),
          })
          .where(and(eq(upcomingExpenses.id, id), eq(upcomingExpenses.userId, userId), eq(upcomingExpenses.status, 'upcoming')))
          .returning();

        if (!updatedUpcoming) {
          throw new AppHttpError(409, 'This expense has already been marked as paid.', 'ALREADY_PAID');
        }

        const syncVersion = await bumpSyncAndAudit(tx, userId, 'mark_upcoming_paid', 'upcoming_expense', id);
        return {
          upcomingExpense: serializeUpcoming(updatedUpcoming),
          transaction: serializeTransaction(createdTx, new Map()),
          syncVersion,
        };
      });
      notifySync(userId, result.syncVersion);
      res.json(result);
    }),
  );

  router.delete(
    '/upcoming/:id',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const userId = req.authUser!.id;
      const result = await db.transaction(async (tx) => {
        const [deleted] = await tx
          .delete(upcomingExpenses)
          .where(and(eq(upcomingExpenses.id, id), eq(upcomingExpenses.userId, userId)))
          .returning({ id: upcomingExpenses.id });
        if (!deleted) throw new AppHttpError(404, 'Upcoming expense not found.');
        const syncVersion = await bumpSyncAndAudit(tx, userId, 'delete_upcoming', 'upcoming_expense', id);
        return { deleted: true, id, syncVersion };
      });
      notifySync(userId, result.syncVersion);
      res.json(result);
    }),
  );

  // --- Budgets ---
  router.post(
    '/budgets',
    asyncRoute(async (req, res) => {
      const parsed = budgetCreateSchema.safeParse(req.body);
      if (!parsed.success) throw new AppHttpError(400, parsed.error.issues[0]?.message ?? 'Invalid budget.');
      const userId = req.authUser!.id;

      const out = await runWithIdempotency(userId, getIdempotencyKey(req), 'POST /api/budgets', async () => {
        const result = await db.transaction(async (tx) => {
          const cat = await assertCategoryOwned(tx, userId, parsed.data.categoryId);
          if (cat.kind !== 'expense') {
            throw new AppHttpError(400, 'Budgets can only be created for expense categories.');
          }
          const [created] = await tx
            .insert(budgets)
            .values({ userId, ...parsed.data })
            .returning();
          const syncVersion = await bumpSyncAndAudit(tx, userId, 'create_budget', 'budget', created.id);
          return { budget: serializeBudget(created), syncVersion };
        });
        notifySync(userId, result.syncVersion);
        return { status: 201, body: result };
      });
      res.status(out.status).json(out.body);
    }),
  );

  router.patch(
    '/budgets/:id',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const parsed = budgetUpdateSchema.safeParse(req.body);
      if (!parsed.success) throw new AppHttpError(400, parsed.error.issues[0]?.message ?? 'Invalid budget update.');
      const userId = req.authUser!.id;
      const { expectedVersion, ...fields } = parsed.data;

      const result = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(budgets)
          .where(and(eq(budgets.id, id), eq(budgets.userId, userId)))
          .limit(1);
        if (!existing) throw new AppHttpError(404, 'Budget not found.');
        if (expectedVersion !== undefined && existing.version !== expectedVersion) {
          throw new AppHttpError(409, 'This budget was updated elsewhere.', 'CONFLICT', {
            latest: serializeBudget(existing),
          });
        }
        if (fields.categoryId) {
          const cat = await assertCategoryOwned(tx, userId, fields.categoryId);
          if (cat.kind !== 'expense') {
            throw new AppHttpError(400, 'Budgets can only be assigned to expense categories.');
          }
        }
        const [updated] = await tx
          .update(budgets)
          .set({
            ...fields,
            version: existing.version + 1,
            updatedAt: new Date(),
          })
          .where(and(eq(budgets.id, id), eq(budgets.userId, userId)))
          .returning();
        const syncVersion = await bumpSyncAndAudit(tx, userId, 'update_budget', 'budget', id);
        return { budget: serializeBudget(updated), syncVersion };
      });
      notifySync(userId, result.syncVersion);
      res.json(result);
    }),
  );

  router.delete(
    '/budgets/:id',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const userId = req.authUser!.id;
      const result = await db.transaction(async (tx) => {
        const [deleted] = await tx
          .delete(budgets)
          .where(and(eq(budgets.id, id), eq(budgets.userId, userId)))
          .returning({ id: budgets.id });
        if (!deleted) throw new AppHttpError(404, 'Budget not found.');
        const syncVersion = await bumpSyncAndAudit(tx, userId, 'delete_budget', 'budget', id);
        return { deleted: true, id, syncVersion };
      });
      notifySync(userId, result.syncVersion);
      res.json(result);
    }),
  );

  // --- Loans & Repayments ---
  router.post(
    '/loans',
    asyncRoute(async (req, res) => {
      const parsed = loanCreateSchema.safeParse(req.body);
      if (!parsed.success) throw new AppHttpError(400, parsed.error.issues[0]?.message ?? 'Invalid loan.');
      const userId = req.authUser!.id;

      const out = await runWithIdempotency(userId, getIdempotencyKey(req), 'POST /api/loans', async () => {
        const result = await db.transaction(async (tx) => {
          const [created] = await tx
            .insert(loans)
            .values({
              userId,
              direction: parsed.data.direction,
              counterparty: parsed.data.counterparty,
              principalCentavos: parsed.data.principalCentavos,
              startDate: parsed.data.startDate,
              dueDate: parsed.data.dueDate ?? null,
              notes: parsed.data.notes,
              status: 'active',
            })
            .returning();
          const syncVersion = await bumpSyncAndAudit(tx, userId, 'create_loan', 'loan', created.id);
          return { loan: serializeLoan(created), syncVersion };
        });
        notifySync(userId, result.syncVersion);
        return { status: 201, body: result };
      });
      res.status(out.status).json(out.body);
    }),
  );

  router.patch(
    '/loans/:id',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const parsed = loanUpdateSchema.safeParse(req.body);
      if (!parsed.success) throw new AppHttpError(400, parsed.error.issues[0]?.message ?? 'Invalid loan update.');
      const userId = req.authUser!.id;
      const { expectedVersion, ...fields } = parsed.data;

      const result = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(loans)
          .where(and(eq(loans.id, id), eq(loans.userId, userId)))
          .limit(1);
        if (!existing) throw new AppHttpError(404, 'Loan not found.');
        if (expectedVersion !== undefined && existing.version !== expectedVersion) {
          throw new AppHttpError(409, 'This loan was updated elsewhere.', 'CONFLICT', {
            latest: serializeLoan(existing),
          });
        }
        const [updated] = await tx
          .update(loans)
          .set({
            direction: fields.direction ?? existing.direction,
            counterparty: fields.counterparty ?? existing.counterparty,
            principalCentavos: fields.principalCentavos ?? existing.principalCentavos,
            startDate: fields.startDate ?? existing.startDate,
            dueDate: fields.dueDate !== undefined ? fields.dueDate : existing.dueDate,
            status: fields.status ?? existing.status,
            notes: fields.notes ?? existing.notes,
            version: existing.version + 1,
            updatedAt: new Date(),
          })
          .where(and(eq(loans.id, id), eq(loans.userId, userId)))
          .returning();
        const syncVersion = await bumpSyncAndAudit(tx, userId, 'update_loan', 'loan', id);
        return { loan: serializeLoan(updated), syncVersion };
      });
      notifySync(userId, result.syncVersion);
      res.json(result);
    }),
  );

  router.delete(
    '/loans/:id',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const userId = req.authUser!.id;
      const result = await db.transaction(async (tx) => {
        const [deleted] = await tx
          .delete(loans)
          .where(and(eq(loans.id, id), eq(loans.userId, userId)))
          .returning({ id: loans.id });
        if (!deleted) throw new AppHttpError(404, 'Loan not found.');
        const syncVersion = await bumpSyncAndAudit(tx, userId, 'delete_loan', 'loan', id);
        return { deleted: true, id, syncVersion };
      });
      notifySync(userId, result.syncVersion);
      res.json(result);
    }),
  );

  router.post(
    '/loans/:id/repayments',
    asyncRoute(async (req, res) => {
      const loanId = requireParamUuid(req);
      const parsed = repaymentCreateSchema.safeParse(req.body);
      if (!parsed.success) throw new AppHttpError(400, parsed.error.issues[0]?.message ?? 'Invalid repayment.');
      const userId = req.authUser!.id;

      const result = await db.transaction(async (tx) => {
        const [loan] = await tx
          .select()
          .from(loans)
          .where(and(eq(loans.id, loanId), eq(loans.userId, userId)))
          .limit(1);
        if (!loan) throw new AppHttpError(404, 'Loan not found.');
        if (parsed.data.accountId) await assertAccountOwned(tx, userId, parsed.data.accountId);

        const [created] = await tx
          .insert(loanRepayments)
          .values({
            userId,
            loanId,
            amountCentavos: parsed.data.amountCentavos,
            repaymentDate: parsed.data.repaymentDate,
            status: parsed.data.status,
            accountId: parsed.data.accountId ?? null,
            notes: parsed.data.notes,
          })
          .returning();

        const updatedLoan = await syncLoanStatus(tx, userId, loanId);
        const syncVersion = await bumpSyncAndAudit(tx, userId, 'create_repayment', 'loan_repayment', created.id);
        return {
          repayment: serializeRepayment(created),
          loan: serializeLoan(updatedLoan ?? loan),
          syncVersion,
        };
      });
      notifySync(userId, result.syncVersion);
      res.status(201).json(result);
    }),
  );

  router.patch(
    '/repayments/:id',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const parsed = repaymentUpdateSchema.safeParse(req.body);
      if (!parsed.success) throw new AppHttpError(400, parsed.error.issues[0]?.message ?? 'Invalid repayment update.');
      const userId = req.authUser!.id;

      const result = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(loanRepayments)
          .where(and(eq(loanRepayments.id, id), eq(loanRepayments.userId, userId)))
          .limit(1);
        if (!existing) throw new AppHttpError(404, 'Repayment not found.');

        const [updated] = await tx
          .update(loanRepayments)
          .set({
            status: parsed.data.status,
            repaymentDate: parsed.data.repaymentDate ?? existing.repaymentDate,
            notes: parsed.data.notes ?? existing.notes,
          })
          .where(and(eq(loanRepayments.id, id), eq(loanRepayments.userId, userId)))
          .returning();

        const updatedLoan = await syncLoanStatus(tx, userId, existing.loanId);
        const syncVersion = await bumpSyncAndAudit(tx, userId, 'update_repayment', 'loan_repayment', id);
        return {
          repayment: serializeRepayment(updated),
          loan: updatedLoan ? serializeLoan(updatedLoan) : null,
          syncVersion,
        };
      });
      notifySync(userId, result.syncVersion);
      res.json(result);
    }),
  );

  router.delete(
    '/repayments/:id',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const userId = req.authUser!.id;
      const result = await db.transaction(async (tx) => {
        const [deleted] = await tx
          .delete(loanRepayments)
          .where(and(eq(loanRepayments.id, id), eq(loanRepayments.userId, userId)))
          .returning();
        if (!deleted) throw new AppHttpError(404, 'Repayment not found.');
        const updatedLoan = await syncLoanStatus(tx, userId, deleted.loanId);
        const syncVersion = await bumpSyncAndAudit(tx, userId, 'delete_repayment', 'loan_repayment', id);
        return {
          deleted: true,
          id,
          loan: updatedLoan ? serializeLoan(updatedLoan) : null,
          syncVersion,
        };
      });
      notifySync(userId, result.syncVersion);
      res.json(result);
    }),
  );

  // --- Deliveries (Shopee & TikTok Shop) ---
  router.post(
    '/deliveries',
    asyncRoute(async (req, res) => {
      const parsed = deliveryCreateSchema.safeParse(req.body);
      if (!parsed.success) throw new AppHttpError(400, parsed.error.issues[0]?.message ?? 'Invalid delivery.');
      const userId = req.authUser!.id;

      const out = await runWithIdempotency(userId, getIdempotencyKey(req), 'POST /api/deliveries', async () => {
        const result = await db.transaction(async (tx) => {
          if (parsed.data.attachmentId) await assertAttachmentOwned(tx, userId, parsed.data.attachmentId);
          const [created] = await tx
            .insert(deliveries)
            .values({
              userId,
              platform: parsed.data.platform,
              productName: parsed.data.productName,
              orderRef: parsed.data.orderRef,
              orderDate: parsed.data.orderDate,
              expectedArrivalDate: parsed.data.expectedArrivalDate ?? null,
              actualArrivalDate: parsed.data.actualArrivalDate ?? null,
              amountCentavos: parsed.data.amountCentavos,
              status: parsed.data.status,
              notes: parsed.data.notes,
              attachmentId: parsed.data.attachmentId ?? null,
            })
            .returning();
          const syncVersion = await bumpSyncAndAudit(tx, userId, 'create_delivery', 'delivery', created.id);
          return { created, syncVersion };
        });
        const attMap = await getAttachmentMapForIds(userId, [result.created.attachmentId]);
        notifySync(userId, result.syncVersion);
        return {
          status: 201,
          body: { delivery: serializeDelivery(result.created, attMap), syncVersion: result.syncVersion },
        };
      });
      res.status(out.status).json(out.body);
    }),
  );

  router.patch(
    '/deliveries/:id',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const parsed = deliveryUpdateSchema.safeParse(req.body);
      if (!parsed.success) throw new AppHttpError(400, parsed.error.issues[0]?.message ?? 'Invalid delivery update.');
      const userId = req.authUser!.id;
      const { expectedVersion, ...fields } = parsed.data;

      const result = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(deliveries)
          .where(and(eq(deliveries.id, id), eq(deliveries.userId, userId)))
          .limit(1);
        if (!existing) throw new AppHttpError(404, 'Delivery record not found.');
        if (expectedVersion !== undefined && existing.version !== expectedVersion) {
          const attMap = await getAttachmentMapForIds(userId, [existing.attachmentId]);
          throw new AppHttpError(409, 'This delivery was updated elsewhere.', 'CONFLICT', {
            latest: serializeDelivery(existing, attMap),
          });
        }
        if (fields.attachmentId) await assertAttachmentOwned(tx, userId, fields.attachmentId);

        const [updated] = await tx
          .update(deliveries)
          .set({
            platform: fields.platform ?? existing.platform,
            productName: fields.productName ?? existing.productName,
            orderRef: fields.orderRef ?? existing.orderRef,
            orderDate: fields.orderDate ?? existing.orderDate,
            expectedArrivalDate:
              fields.expectedArrivalDate !== undefined ? fields.expectedArrivalDate : existing.expectedArrivalDate,
            actualArrivalDate:
              fields.actualArrivalDate !== undefined ? fields.actualArrivalDate : existing.actualArrivalDate,
            amountCentavos: fields.amountCentavos ?? existing.amountCentavos,
            status: fields.status ?? existing.status,
            notes: fields.notes ?? existing.notes,
            attachmentId: fields.attachmentId !== undefined ? fields.attachmentId : existing.attachmentId,
            version: existing.version + 1,
            updatedAt: new Date(),
          })
          .where(and(eq(deliveries.id, id), eq(deliveries.userId, userId)))
          .returning();

        const syncVersion = await bumpSyncAndAudit(tx, userId, 'update_delivery', 'delivery', id);
        return { updated, syncVersion };
      });
      const attMap = await getAttachmentMapForIds(userId, [result.updated.attachmentId]);
      notifySync(userId, result.syncVersion);
      res.json({ delivery: serializeDelivery(result.updated, attMap), syncVersion: result.syncVersion });
    }),
  );

  router.delete(
    '/deliveries/:id',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const userId = req.authUser!.id;
      const result = await db.transaction(async (tx) => {
        const [deleted] = await tx
          .delete(deliveries)
          .where(and(eq(deliveries.id, id), eq(deliveries.userId, userId)))
          .returning({ id: deliveries.id });
        if (!deleted) throw new AppHttpError(404, 'Delivery record not found.');
        const syncVersion = await bumpSyncAndAudit(tx, userId, 'delete_delivery', 'delivery', id);
        return { deleted: true, id, syncVersion };
      });
      notifySync(userId, result.syncVersion);
      res.json(result);
    }),
  );

  // --- Private Attachments (Receipts & Documents) ---
  // Binary payload stored in isolated attachment_blobs table; never served on public URLs.
  router.post(
    '/attachments',
    express.raw({
      limit: MAX_ATTACHMENT_BYTES + 1024,
      type: () => true,
    }),
    asyncRoute(async (req, res) => {
      const userId = req.authUser!.id;
      const body = req.body;
      if (!Buffer.isBuffer(body) || body.length === 0) {
        throw new AppHttpError(400, 'Select a file to upload.');
      }
      if (body.length > MAX_ATTACHMENT_BYTES) {
        throw new AppHttpError(413, 'File exceeds the 5 MB maximum upload size.');
      }

      const detectedMime = detectMimeFromMagicBytes(body);
      if (
        !detectedMime ||
        !(ALLOWED_ATTACHMENT_MIMES as readonly string[]).includes(detectedMime)
      ) {
        throw new AppHttpError(400, 'Only PNG, JPEG, WebP images and PDF documents are supported.');
      }

      const rawHeaderName = typeof req.headers['x-file-name'] === 'string' ? req.headers['x-file-name'] : 'receipt';
      let decodedName = rawHeaderName;
      try {
        decodedName = decodeURIComponent(rawHeaderName);
      } catch {
        // Keep raw header name before sanitizing.
      }
      const fileName = sanitizeFileName(decodedName);
      const sha256 = sha256Buffer(body);

      const result = await db.transaction(async (tx) => {
        const [meta] = await tx
          .insert(attachments)
          .values({
            userId,
            fileName,
            mimeType: detectedMime,
            sizeBytes: body.length,
            sha256,
          })
          .returning();

        await tx.insert(attachmentBlobs).values({
          attachmentId: meta.id,
          userId,
          data: body,
        });

        const syncVersion = await bumpSyncAndAudit(tx, userId, 'upload_attachment', 'attachment', meta.id);
        return { attachment: serializeAttachment(meta), syncVersion };
      });

      notifySync(userId, result.syncVersion);
      res.status(201).json(result);
    }),
  );

  router.get(
    '/attachments/:id/content',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const userId = req.authUser!.id;
      const download = req.query['download'] === '1';

      const rows = await db
        .select({
          meta: attachments,
          data: attachmentBlobs.data,
        })
        .from(attachments)
        .innerJoin(attachmentBlobs, eq(attachments.id, attachmentBlobs.attachmentId))
        .where(and(eq(attachments.id, id), eq(attachments.userId, userId)))
        .limit(1);

      const match = rows[0];
      if (!match) {
        res.status(404).json({ error: 'Attachment not found.' });
        return;
      }

      const safeName = sanitizeFileName(match.meta.fileName).replace(/"/g, '');
      const isInlineImage = match.meta.mimeType.startsWith('image/');
      const disposition = download || !isInlineImage ? 'attachment' : 'inline';

      res.setHeader('Content-Type', match.meta.mimeType);
      res.setHeader('Content-Length', String(match.data.length));
      res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.send(match.data);
    }),
  );

  router.delete(
    '/attachments/:id',
    asyncRoute(async (req, res) => {
      const id = requireParamUuid(req);
      const userId = req.authUser!.id;
      const result = await db.transaction(async (tx) => {
        const [deleted] = await tx
          .delete(attachments)
          .where(and(eq(attachments.id, id), eq(attachments.userId, userId)))
          .returning({ id: attachments.id });
        if (!deleted) throw new AppHttpError(404, 'Attachment not found.');
        const syncVersion = await bumpSyncAndAudit(tx, userId, 'delete_attachment', 'attachment', id);
        return { deleted: true, id, syncVersion };
      });
      notifySync(userId, result.syncVersion);
      res.json(result);
    }),
  );

  return router;
}
