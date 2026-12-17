# Deploying KwartaKo

KwartaKo is a full-stack React + Vite + Express + PostgreSQL (Drizzle ORM) Progressive Web App (PWA) using Cloud SQL for PostgreSQL and Firebase Authentication.

## 1. Environment Variables

Configure these server-side environment variables (never expose database credentials to the browser):

- `SQL_HOST` — PostgreSQL host / proxy address
- `SQL_USER` — Application database user
- `SQL_PASSWORD` — Application database password
- `SQL_DB_NAME` — PostgreSQL database name
- `SQL_ADMIN_USER` — Admin user used only for schema pushes (`drizzle-kit`)
- `SQL_ADMIN_PASSWORD` — Admin password used only for schema pushes
- `APP_URL` — Public HTTPS origin of the deployed app
- `PORT` — Server listening port (defaults to `3000`)
- `NODE_ENV` — `production` in deployed builds

Client Firebase config is read from `firebase-applet-config.json` (public client identifier only, no private keys).

## 2. Database Schema

Push the Drizzle PostgreSQL schema in `src/db/schema.ts`:

```bash
npx drizzle-kit push --config=src/db/drizzle.config.ts
```

This creates the 15 normalized tables (`users`, `user_sessions`, `accounts`, `categories`, `transactions`, `transfers`, `upcoming_expenses`, `budgets`, `loans`, `loan_repayments`, `deliveries`, `attachments`, `attachment_blobs`, `idempotency_keys`, `audit_logs`) with foreign keys, unique constraints, and indexes. Never drop existing tables or run destructive resets on a live database.

## 3. Build & Start

```bash
npm install
npm run build
npm start
```

- `npm run build` compiles the Vite production bundle into `dist/`, copies `src/assets`, and generates the PWA web manifest and Workbox service worker (`dist/sw.js`).
- `npm start` runs `tsx server.ts`, serving `/api/*` and the static `dist/` bundle with SPA fallback on port `3000` (or `$PORT`).

## 4. Authentication & Password Recovery

- **Email & password accounts**: Handled directly by the Express server using `scrypt` password hashing and SHA-256 hashed opaque session tokens stored in PostgreSQL (`user_sessions`) via `HttpOnly; Secure; SameSite=None; Partitioned` cookies.
- **Google Sign-In**: Verified on the server via `firebase-admin` `verifyIdToken()`. Ensure your production domain is listed under **Firebase Console → Authentication → Settings → Authorized domains**.
- **Password reset emails**: No outbound SMTP provider is bundled for local password accounts. To send automated reset emails via Firebase, enable **Email/Password** in Firebase Authentication; otherwise KwartaKo informs users honestly that automated reset email delivery is not configured for local accounts and allows signed-in password changes in **Settings → Security & sessions**.

## 5. Installing KwartaKo (PWA)

KwartaKo is an installable Progressive Web App, not a native Apple App Store or Google Play binary.

- **Windows (Chrome / Edge)**: Open the HTTPS URL and click the install icon in the address bar or **Install app** in the sidebar / Settings.
- **Android (Chrome)**: Tap the **Install app** banner/button or open the browser menu (`⋮`) → **Add to Home screen** / **Install app**.
- **iOS / iPadOS (Safari)**: Tap the **Share** button → **Add to Home Screen**.

Service worker caching applies only to the static application shell and fonts. All `/api/*` endpoints use `NetworkOnly` with `Cache-Control: private, no-store` so private financial records are never cached in shared or unauthenticated browser caches.

## 6. Free-Tier Notes & Limits

- **Cloud SQL for PostgreSQL (Developer Edition via AI Studio)**: 0.5 vCPU, 2 GB RAM, 1 GB storage with scale-to-zero included in the AI Studio starter tier. Note that Google Cloud does not offer a permanent standalone "Always Free" Cloud SQL tier outside AI Studio / new-account trial credits; upgrading beyond starter limits or enabling paid options incurs billing.
- **Attachment Storage**: Private receipts and order images (PNG, JPEG, WebP, PDF, max 5 MB per file) are stored in PostgreSQL `attachment_blobs` (isolated per user, served via authenticated `/api/attachments/:id/content`). Keep total uploads well within the 1 GB database allocation (or migrate to object storage such as Cloudflare R2 if you later attach a payment method).
- **Firebase Authentication**: Spark plan requires no credit card for standard Google Sign-In and Email/Password (~150 reset emails/day). Upgrading to Blaze unlocks 50,000 free MAU before per-MAU charges apply.
- **Cloud Run Hosting**: Includes a monthly Always Free allowance (select US regions; 2M requests, 240,000 vCPU-s, 450,000 GiB-s, 1 GB North America egress) once a GCP billing account is linked for publishing; verify region-specific pricing for `asia-south1` / `asia-northeast1`.
