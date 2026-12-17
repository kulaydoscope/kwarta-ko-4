import {
  bigint,
  boolean,
  customType,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// Binary storage column for private receipts/documents (isolated from transaction metadata).
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  uid: text('uid').notNull().unique(), // Firebase Auth UID or pw:<uuid>
  email: text('email').notNull().unique(), // Always stored lowercase
  passwordHash: text('password_hash'), // scrypt:<salt>:<hash> for email/password accounts
  authProvider: text('auth_provider').notNull().default('google'), // 'google' | 'password'
  displayName: text('display_name').notNull().default(''),
  photoUrl: text('photo_url'),
  currencyCode: text('currency_code').notNull().default('PHP'),
  dateFormat: text('date_format').notNull().default('MMM d, yyyy'),
  theme: text('theme').notNull().default('system'), // 'light' | 'dark' | 'system'
  syncVersion: bigint('sync_version', { mode: 'number' }).notNull().default(1),
  categoriesSeeded: boolean('categories_seeded').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const userSessions = pgTable(
  'user_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(), // SHA-256 hex of opaque session token
    userAgent: text('user_agent').notNull().default(''),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('user_sessions_user_id_idx').on(table.userId)],
);

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mutationKey: text('mutation_key').notNull(),
    endpoint: text('endpoint').notNull(),
    responseStatus: integer('response_status').notNull(),
    responseBody: text('response_body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('idempotency_user_key_uq').on(table.userId, table.mutationKey)],
);

export const attachments = pgTable(
  'attachments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256: text('sha256').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('attachments_user_id_idx').on(table.userId)],
);

export const attachmentBlobs = pgTable('attachment_blobs', {
  attachmentId: uuid('attachment_id')
    .primaryKey()
    .references(() => attachments.id, { onDelete: 'cascade' }),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  data: bytea('data').notNull(),
});

export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    accountType: text('account_type').notNull().default('bank'),
    institution: text('institution').notNull().default('Custom'),
    openingBalanceCentavos: bigint('opening_balance_centavos', { mode: 'number' }).notNull().default(0),
    color: text('color').notNull().default('#0F6A4B'),
    notes: text('notes').notNull().default(''),
    isArchived: boolean('is_archived').notNull().default(false),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('accounts_user_id_idx').on(table.userId)],
);

export const categories = pgTable(
  'categories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    kind: text('kind').notNull(), // 'income' | 'expense'
    color: text('color').notNull().default('#0F6A4B'),
    icon: text('icon').notNull().default('tag'),
    isDefault: boolean('is_default').notNull().default(false),
    isArchived: boolean('is_archived').notNull().default(false),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('categories_user_kind_idx').on(table.userId, table.kind)],
);

export const transactions = pgTable(
  'transactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(), // 'income' | 'expense'
    amountCentavos: bigint('amount_centavos', { mode: 'number' }).notNull(),
    title: text('title').notNull(),
    categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'restrict' }),
    accountId: uuid('account_id').references(() => accounts.id, { onDelete: 'restrict' }),
    transactionDate: text('transaction_date').notNull(), // YYYY-MM-DD
    paymentStatus: text('payment_status').notNull().default('paid'), // 'paid' | 'unpaid'
    notes: text('notes').notNull().default(''),
    attachmentId: uuid('attachment_id').references(() => attachments.id, { onDelete: 'set null' }),
    // Unique 1:1 link guarantees an upcoming expense cannot produce duplicate paid expenses.
    upcomingExpenseId: uuid('upcoming_expense_id').unique(),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('transactions_user_date_idx').on(table.userId, table.transactionDate),
    index('transactions_user_kind_idx').on(table.userId, table.kind),
    index('transactions_user_account_idx').on(table.userId, table.accountId),
  ],
);

export const transfers = pgTable(
  'transfers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    fromAccountId: uuid('from_account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    toAccountId: uuid('to_account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    amountCentavos: bigint('amount_centavos', { mode: 'number' }).notNull(),
    transferDate: text('transfer_date').notNull(), // YYYY-MM-DD
    notes: text('notes').notNull().default(''),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('transfers_user_date_idx').on(table.userId, table.transferDate)],
);

export const upcomingExpenses = pgTable(
  'upcoming_expenses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    description: text('description').notNull(),
    amountCentavos: bigint('amount_centavos', { mode: 'number' }).notNull(),
    categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'restrict' }),
    accountId: uuid('account_id').references(() => accounts.id, { onDelete: 'restrict' }),
    dueDate: text('due_date').notNull(), // YYYY-MM-DD
    status: text('status').notNull().default('upcoming'), // 'upcoming' | 'paid'
    paidTransactionId: uuid('paid_transaction_id').unique(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    notes: text('notes').notNull().default(''),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('upcoming_user_due_idx').on(table.userId, table.dueDate)],
);

export const budgets = pgTable(
  'budgets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'restrict' }),
    amountCentavos: bigint('amount_centavos', { mode: 'number' }).notNull(),
    period: text('period').notNull().default('monthly'), // 'weekly' | 'monthly' | 'yearly'
    notes: text('notes').notNull().default(''),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('budgets_user_category_idx').on(table.userId, table.categoryId)],
);

export const loans = pgTable(
  'loans',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    direction: text('direction').notNull(), // 'borrowed' | 'lent'
    counterparty: text('counterparty').notNull(),
    principalCentavos: bigint('principal_centavos', { mode: 'number' }).notNull(),
    startDate: text('start_date').notNull(), // YYYY-MM-DD
    dueDate: text('due_date'), // YYYY-MM-DD
    status: text('status').notNull().default('active'), // 'active' | 'settled'
    notes: text('notes').notNull().default(''),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('loans_user_id_idx').on(table.userId)],
);

export const loanRepayments = pgTable(
  'loan_repayments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    loanId: uuid('loan_id')
      .notNull()
      .references(() => loans.id, { onDelete: 'cascade' }),
    amountCentavos: bigint('amount_centavos', { mode: 'number' }).notNull(),
    repaymentDate: text('repayment_date').notNull(), // YYYY-MM-DD
    status: text('status').notNull().default('completed'), // 'completed' | 'scheduled'
    accountId: uuid('account_id').references(() => accounts.id, { onDelete: 'restrict' }),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('loan_repayments_loan_id_idx').on(table.loanId)],
);

export const deliveries = pgTable(
  'deliveries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    platform: text('platform').notNull(), // 'Shopee' | 'TikTok Shop'
    productName: text('product_name').notNull(),
    orderRef: text('order_ref').notNull().default(''),
    orderDate: text('order_date').notNull(), // YYYY-MM-DD
    expectedArrivalDate: text('expected_arrival_date'), // YYYY-MM-DD
    actualArrivalDate: text('actual_arrival_date'), // YYYY-MM-DD
    amountCentavos: bigint('amount_centavos', { mode: 'number' }).notNull().default(0),
    status: text('status').notNull().default('ordered'),
    notes: text('notes').notNull().default(''),
    attachmentId: uuid('attachment_id').references(() => attachments.id, { onDelete: 'set null' }),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('deliveries_user_status_idx').on(table.userId, table.status)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('audit_logs_user_created_idx').on(table.userId, table.createdAt)],
);
