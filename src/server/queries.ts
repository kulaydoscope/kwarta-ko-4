import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  accounts,
  attachments,
  auditLogs,
  budgets,
  categories,
  deliveries,
  idempotencyKeys,
  loanRepayments,
  loans,
  transactions,
  transfers,
  upcomingExpenses,
  users,
} from '../db/schema.ts';
import {
  DEFAULT_CATEGORIES,
  type Account,
  type AttachmentMeta,
  type BootstrapData,
  type Budget,
  type Category,
  type CurrencyCode,
  type DateFormatPattern,
  type Delivery,
  type Loan,
  type LoanRepayment,
  type ThemePreference,
  type Transaction,
  type Transfer,
  type UpcomingExpense,
  type UserProfile,
} from '../shared/types.ts';
import { publishUserSync } from './sync-hub.ts';

export class AppHttpError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, message: string, code = 'ERROR', details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function toIso(value: Date | string | null | undefined): string {
  if (!value) return new Date().toISOString();
  return value instanceof Date ? value.toISOString() : value;
}

export function serializeUser(row: typeof users.$inferSelect): UserProfile {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName || row.email.split('@')[0] || 'User',
    photoUrl: row.photoUrl ?? null,
    authProvider: row.authProvider === 'password' ? 'password' : 'google',
    currencyCode: (row.currencyCode as CurrencyCode) || 'PHP',
    dateFormat: (row.dateFormat as DateFormatPattern) || 'MMM d, yyyy',
    theme: (row.theme as ThemePreference) || 'system',
    syncVersion: Number(row.syncVersion ?? 1),
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

export function serializeAttachment(row: typeof attachments.$inferSelect): AttachmentMeta {
  return {
    id: row.id,
    fileName: row.fileName,
    mimeType: row.mimeType,
    sizeBytes: Number(row.sizeBytes),
    createdAt: toIso(row.createdAt),
  };
}

export function serializeAccount(row: typeof accounts.$inferSelect): Account {
  return {
    id: row.id,
    name: row.name,
    accountType: row.accountType as Account['accountType'],
    institution: row.institution,
    openingBalanceCentavos: Number(row.openingBalanceCentavos),
    color: row.color,
    notes: row.notes,
    isArchived: row.isArchived,
    version: row.version,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

export function serializeCategory(row: typeof categories.$inferSelect): Category {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as Category['kind'],
    color: row.color,
    icon: row.icon,
    isDefault: row.isDefault,
    isArchived: row.isArchived,
    version: row.version,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

export function serializeTransaction(
  row: typeof transactions.$inferSelect,
  attMap: Map<string, AttachmentMeta>,
): Transaction {
  return {
    id: row.id,
    kind: row.kind as Transaction['kind'],
    amountCentavos: Number(row.amountCentavos),
    title: row.title,
    categoryId: row.categoryId ?? null,
    accountId: row.accountId ?? null,
    transactionDate: row.transactionDate,
    paymentStatus: row.paymentStatus as Transaction['paymentStatus'],
    notes: row.notes,
    attachmentId: row.attachmentId ?? null,
    attachment: row.attachmentId ? attMap.get(row.attachmentId) ?? null : null,
    upcomingExpenseId: row.upcomingExpenseId ?? null,
    version: row.version,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

export function serializeTransfer(row: typeof transfers.$inferSelect): Transfer {
  return {
    id: row.id,
    fromAccountId: row.fromAccountId,
    toAccountId: row.toAccountId,
    amountCentavos: Number(row.amountCentavos),
    transferDate: row.transferDate,
    notes: row.notes,
    version: row.version,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

export function serializeUpcoming(row: typeof upcomingExpenses.$inferSelect): UpcomingExpense {
  return {
    id: row.id,
    description: row.description,
    amountCentavos: Number(row.amountCentavos),
    categoryId: row.categoryId ?? null,
    accountId: row.accountId ?? null,
    dueDate: row.dueDate,
    status: row.status as UpcomingExpense['status'],
    paidTransactionId: row.paidTransactionId ?? null,
    paidAt: row.paidAt ? toIso(row.paidAt) : null,
    notes: row.notes,
    version: row.version,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

export function serializeBudget(row: typeof budgets.$inferSelect): Budget {
  return {
    id: row.id,
    categoryId: row.categoryId,
    amountCentavos: Number(row.amountCentavos),
    period: row.period as Budget['period'],
    notes: row.notes,
    version: row.version,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

export function serializeLoan(row: typeof loans.$inferSelect): Loan {
  return {
    id: row.id,
    direction: row.direction as Loan['direction'],
    counterparty: row.counterparty,
    principalCentavos: Number(row.principalCentavos),
    startDate: row.startDate,
    dueDate: row.dueDate ?? null,
    status: row.status as Loan['status'],
    notes: row.notes,
    version: row.version,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

export function serializeRepayment(row: typeof loanRepayments.$inferSelect): LoanRepayment {
  return {
    id: row.id,
    loanId: row.loanId,
    amountCentavos: Number(row.amountCentavos),
    repaymentDate: row.repaymentDate,
    status: row.status as LoanRepayment['status'],
    accountId: row.accountId ?? null,
    notes: row.notes,
    createdAt: toIso(row.createdAt),
  };
}

export function serializeDelivery(
  row: typeof deliveries.$inferSelect,
  attMap: Map<string, AttachmentMeta>,
): Delivery {
  return {
    id: row.id,
    platform: row.platform as Delivery['platform'],
    productName: row.productName,
    orderRef: row.orderRef,
    orderDate: row.orderDate,
    expectedArrivalDate: row.expectedArrivalDate ?? null,
    actualArrivalDate: row.actualArrivalDate ?? null,
    amountCentavos: Number(row.amountCentavos),
    status: row.status as Delivery['status'],
    notes: row.notes,
    attachmentId: row.attachmentId ?? null,
    attachment: row.attachmentId ? attMap.get(row.attachmentId) ?? null : null,
    version: row.version,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

type DbExecutor = Pick<typeof db, 'select' | 'insert' | 'update' | 'delete'>;

export async function seedDefaultCategoriesIfNeeded(userId: string): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      // Atomic conditional claim so concurrent logins never duplicate default categories.
      const claimed = await tx
        .update(users)
        .set({ categoriesSeeded: true })
        .where(and(eq(users.id, userId), eq(users.categoriesSeeded, false)))
        .returning({ id: users.id });
      if (claimed.length === 0) return;

      await tx.insert(categories).values(
        DEFAULT_CATEGORIES.map((c) => ({
          userId,
          name: c.name,
          kind: c.kind,
          color: c.color,
          icon: c.icon,
          isDefault: true,
          isArchived: false,
        })),
      );
    });
  } catch (error) {
    console.error('Failed to seed default categories:', error);
    throw new AppHttpError(500, 'Could not initialize default categories.', 'DB_ERROR');
  }
}

export async function bumpSyncAndAudit(
  executor: DbExecutor,
  userId: string,
  action: string,
  entityType: string,
  entityId: string | null,
): Promise<number> {
  const [updated] = await executor
    .update(users)
    .set({
      syncVersion: sql`${users.syncVersion} + 1`,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning({ syncVersion: users.syncVersion });

  await executor.insert(auditLogs).values({
    userId,
    action,
    entityType,
    entityId,
  });

  return Number(updated?.syncVersion ?? 1);
}

export function notifySync(userId: string, syncVersion: number): void {
  publishUserSync(userId, syncVersion);
}

export async function assertAccountOwned(executor: DbExecutor, userId: string, accountId: string) {
  const [row] = await executor
    .select()
    .from(accounts)
    .where(and(eq(accounts.id, accountId), eq(accounts.userId, userId)))
    .limit(1);
  if (!row) {
    throw new AppHttpError(404, 'Selected account was not found.', 'NOT_FOUND');
  }
  return row;
}

export async function assertCategoryOwned(executor: DbExecutor, userId: string, categoryId: string) {
  const [row] = await executor
    .select()
    .from(categories)
    .where(and(eq(categories.id, categoryId), eq(categories.userId, userId)))
    .limit(1);
  if (!row) {
    throw new AppHttpError(404, 'Selected category was not found.', 'NOT_FOUND');
  }
  return row;
}

export async function assertAttachmentOwned(executor: DbExecutor, userId: string, attachmentId: string) {
  const [row] = await executor
    .select()
    .from(attachments)
    .where(and(eq(attachments.id, attachmentId), eq(attachments.userId, userId)))
    .limit(1);
  if (!row) {
    throw new AppHttpError(404, 'Selected attachment was not found.', 'NOT_FOUND');
  }
  return row;
}

export async function runWithIdempotency<T>(
  userId: string,
  mutationKey: string | undefined,
  endpoint: string,
  fn: () => Promise<{ status: number; body: T }>,
): Promise<{ status: number; body: T; replayed: boolean }> {
  const key = mutationKey?.trim();
  if (!key || key.length > 120) {
    const res = await fn();
    return { ...res, replayed: false };
  }

  const [existing] = await db
    .select()
    .from(idempotencyKeys)
    .where(and(eq(idempotencyKeys.userId, userId), eq(idempotencyKeys.mutationKey, key)))
    .limit(1);

  if (existing) {
    return {
      status: existing.responseStatus,
      body: JSON.parse(existing.responseBody) as T,
      replayed: true,
    };
  }

  const res = await fn();
  try {
    await db
      .insert(idempotencyKeys)
      .values({
        userId,
        mutationKey: key,
        endpoint,
        responseStatus: res.status,
        responseBody: JSON.stringify(res.body),
      })
      .onConflictDoNothing();
  } catch (err) {
    console.error('Idempotency key store warning:', err);
  }
  return { ...res, replayed: false };
}

export async function computeSingleAccountBalanceDb(
  executor: DbExecutor,
  userId: string,
  accountId: string,
  excludeTransferId?: string,
): Promise<number> {
  const acc = await assertAccountOwned(executor, userId, accountId);
  const [txTotals] = await executor
    .select({
      income: sql<string>`COALESCE(SUM(CASE WHEN ${transactions.kind} = 'income' THEN ${transactions.amountCentavos} ELSE 0 END), 0)`,
      expense: sql<string>`COALESCE(SUM(CASE WHEN ${transactions.kind} = 'expense' THEN ${transactions.amountCentavos} ELSE 0 END), 0)`,
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.accountId, accountId),
        eq(transactions.paymentStatus, 'paid'),
      ),
    );

  const [outTotals] = await executor
    .select({
      total: sql<string>`COALESCE(SUM(${transfers.amountCentavos}), 0)`,
    })
    .from(transfers)
    .where(
      excludeTransferId
        ? and(
            eq(transfers.userId, userId),
            eq(transfers.fromAccountId, accountId),
            sql`${transfers.id} <> ${excludeTransferId}`,
          )
        : and(eq(transfers.userId, userId), eq(transfers.fromAccountId, accountId)),
    );

  const [inTotals] = await executor
    .select({
      total: sql<string>`COALESCE(SUM(${transfers.amountCentavos}), 0)`,
    })
    .from(transfers)
    .where(
      excludeTransferId
        ? and(
            eq(transfers.userId, userId),
            eq(transfers.toAccountId, accountId),
            sql`${transfers.id} <> ${excludeTransferId}`,
          )
        : and(eq(transfers.userId, userId), eq(transfers.toAccountId, accountId)),
    );

  return (
    Number(acc.openingBalanceCentavos) +
    Number(txTotals?.income ?? 0) -
    Number(txTotals?.expense ?? 0) -
    Number(outTotals?.total ?? 0) +
    Number(inTotals?.total ?? 0)
  );
}

export async function getBootstrapForUser(userId: string): Promise<BootstrapData> {
  try {
    await seedDefaultCategoriesIfNeeded(userId);

    const [
      userRows,
      accountRows,
      categoryRows,
      attachmentRows,
      transactionRows,
      transferRows,
      upcomingRows,
      budgetRows,
      loanRows,
      repaymentRows,
      deliveryRows,
    ] = await Promise.all([
      db.select().from(users).where(eq(users.id, userId)).limit(1),
      db.select().from(accounts).where(eq(accounts.userId, userId)).orderBy(asc(accounts.isArchived), asc(accounts.createdAt)),
      db.select().from(categories).where(eq(categories.userId, userId)).orderBy(asc(categories.kind), asc(categories.name)),
      db.select().from(attachments).where(eq(attachments.userId, userId)).orderBy(desc(attachments.createdAt)),
      db.select().from(transactions).where(eq(transactions.userId, userId)).orderBy(desc(transactions.transactionDate), desc(transactions.createdAt)),
      db.select().from(transfers).where(eq(transfers.userId, userId)).orderBy(desc(transfers.transferDate), desc(transfers.createdAt)),
      db.select().from(upcomingExpenses).where(eq(upcomingExpenses.userId, userId)).orderBy(asc(upcomingExpenses.dueDate), desc(upcomingExpenses.createdAt)),
      db.select().from(budgets).where(eq(budgets.userId, userId)).orderBy(asc(budgets.createdAt)),
      db.select().from(loans).where(eq(loans.userId, userId)).orderBy(desc(loans.startDate), desc(loans.createdAt)),
      db.select().from(loanRepayments).where(eq(loanRepayments.userId, userId)).orderBy(desc(loanRepayments.repaymentDate), desc(loanRepayments.createdAt)),
      db.select().from(deliveries).where(eq(deliveries.userId, userId)).orderBy(desc(deliveries.orderDate), desc(deliveries.createdAt)),
    ]);

    const userRow = userRows[0];
    if (!userRow) {
      throw new AppHttpError(404, 'Account not found.', 'NOT_FOUND');
    }

    const attMap = new Map<string, AttachmentMeta>();
    for (const a of attachmentRows) {
      attMap.set(a.id, serializeAttachment(a));
    }

    return {
      user: serializeUser(userRow),
      accounts: accountRows.map(serializeAccount),
      categories: categoryRows.map(serializeCategory),
      transactions: transactionRows.map((t) => serializeTransaction(t, attMap)),
      transfers: transferRows.map(serializeTransfer),
      upcomingExpenses: upcomingRows.map(serializeUpcoming),
      budgets: budgetRows.map(serializeBudget),
      loans: loanRows.map(serializeLoan),
      loanRepayments: repaymentRows.map(serializeRepayment),
      deliveries: deliveryRows.map((d) => serializeDelivery(d, attMap)),
      syncVersion: Number(userRow.syncVersion ?? 1),
      serverTime: new Date().toISOString(),
    };
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('Database bootstrap query failed:', error);
    throw new AppHttpError(500, 'Unable to load your financial records right now. Please retry.', 'DB_ERROR');
  }
}

export async function getAttachmentMapForIds(userId: string, ids: Array<string | null | undefined>) {
  const unique = Array.from(new Set(ids.filter((id): id is string => Boolean(id))));
  const map = new Map<string, AttachmentMeta>();
  for (const id of unique) {
    const [row] = await db
      .select()
      .from(attachments)
      .where(and(eq(attachments.id, id), eq(attachments.userId, userId)))
      .limit(1);
    if (row) map.set(row.id, serializeAttachment(row));
  }
  return map;
}
