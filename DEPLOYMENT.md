# Deploying KwartaKo

KwartaKo is a React + Vite Progressive Web App (PWA) backed by **Firebase Authentication (Google Sign-In)** and **Firebase Cloud Firestore (Enterprise Edition)** for persistent storage and real-time cross-device sync.

- **Firebase project ID:** `flash-pagoda-gg33w`
- **Firestore database ID:** `ai-studio-kwartako4-ef9b3363-a53d-4f91-a88b-50e8c0fd4d96` (`asia-south1`)
- **Client config:** `firebase-applet-config.json` (public client configuration only; never commit private credentials).

## 1. Deploy to Cloudflare (Workers Static Assets or Pages)

Because live workspace data reads and writes directly to Cloud Firestore with Firebase security rules, KwartaKo runs as a static SPA on Cloudflare with **no backend database secrets required**.

Do **not** add a `public/_redirects` file with `/* /index.html 200` (Cloudflare Workers Static Assets rejects that rule with error `100324` as an infinite loop against its default `auto-trailing-slash` HTML handling, and Cloudflare Pages does not need it either).

### Option A: Cloudflare Workers with Static Assets (Wrangler)

1. Connect your repository in **Cloudflare Dashboard → Workers & Pages → Create → Import a repository**.
2. `wrangler.jsonc` at the project root configures static asset hosting and SPA routing natively:
   - `"assets": { "directory": "./dist", "not_found_handling": "single-page-application" }`
   - Make sure `"name"` in `wrangler.jsonc` matches your Worker name in the Cloudflare dashboard (default: `kwartako`).
3. Build settings:
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler deploy`
   - **Environment variable:** `NODE_VERSION` = `22`

### Option B: Cloudflare Pages

1. Connect your repository in **Cloudflare Dashboard → Workers & Pages → Create → Pages**.
2. Set the build configuration:
   - **Framework preset:** `None` (or `Vite`)
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
   - **Environment variable:** `NODE_VERSION` = `22`
3. Cloudflare Pages ignores `wrangler.jsonc` when `pages_build_output_dir` is omitted and automatically routes unmatched paths (such as `/dashboard` or `/settings`) to `/index.html` as long as there is no `404.html` or `_redirects` file in `dist/`.

### Required: Authorize your domain for Google Sign-In

- Open **Firebase Console → Authentication → Settings → Authorized domains**.
- Add your `*.workers.dev` or `*.pages.dev` URL (and any custom domain you attach). Without this step, Google Sign-In will show an `auth/unauthorized-domain` error.

## 2. Hosted Server (AI Studio / Cloud Run) & Cloud SQL Migration

The Express server (`server.ts`, started with `npm start`) remains intact for environments that run Node.js alongside the legacy Cloud SQL PostgreSQL instance (`ai-studio-ef9b3363`):

- Existing Cloud SQL rows are preserved and never deleted automatically.
- On the first Firestore sign-in **from the hosted server**, KwartaKo automatically checks `/api/bootstrap` and migrates any existing accounts, categories, transactions, and settings once into Firestore.
- If you previously created an account in Cloud SQL, sign in **once on the hosted AI Studio / Cloud Run URL** before switching to Cloudflare Pages so your existing record transfers over automatically.

## 3. Receipt & Document Attachments

Images and PDFs are **never** stored inside Firestore documents (Firestore enforces a 1 MiB document limit). Only small metadata references (`id`, `fileName`, `mimeType`, `sizeBytes`, `createdAt`) are stored on transaction and delivery documents.

- **On the hosted Express server:** uploads and private viewing continue to work via authenticated `/api/attachments` routes (PNG, JPEG, WebP, PDF, max 5 MB).
- **On static hosts (Cloudflare Pages):** `/api/attachments` is not present, so attempting to upload or open a file displays an inline notice. To enable binary file storage on a static deployment, connect **Firebase Storage** or **Cloudflare R2** (via a small Worker or signed upload endpoint).

## 4. Firestore Schema & Security Rules

- `firebase-blueprint.json` defines the 12 entities and collection paths under `/users/{userId}` (with email PII split into `/users/{userId}/private/info`).
- `firestore.rules` enforces default-deny, verified-email ownership (`request.auth.token.email_verified == true && request.auth.uid == userId`), strict field whitelisting and length bounds matching `src/shared/validation.ts`, exact integer centavos, atomic bill mark-paid / reopen rules, and append-only audit logs.
- Please review and audit `firestore.rules` carefully before sharing KwartaKo broadly with other users.

To validate locally before deploying:

```bash
npx eslint firestore.rules
npx tsx --test src/shared/finance.test.ts firestore.rules.test.ts
npm run lint
npm run build
```

## 5. Installing KwartaKo (PWA)

KwartaKo is an installable Progressive Web App, not a native Apple App Store or Google Play binary.

- **Windows (Chrome / Edge):** Open the HTTPS URL and click the install icon in the address bar or **Install app** in the sidebar / Settings.
- **Android (Chrome):** Tap **Install app** or open the browser menu (`⋮`) → **Add to Home screen** / **Install app**.
- **iOS / iPadOS (Safari):** Tap **Share** → **Add to Home Screen**.

The service worker caches only the public app shell and fonts; Firestore traffic goes directly to Firebase.

## 6. Free-Tier Limits

- **Cloud Firestore (Enterprise Edition, Spark plan):** Daily free-tier caps reset at midnight Pacific time — **50,000 read units**, **40,000 write units**, and **50,000 real-time update units** per day. See the Spark column under Enterprise edition at https://firebase.google.com/pricing#cloud-firestore, or upgrade in the Firebase Console:
  `https://console.firebase.google.com/project/flash-pagoda-gg33w/firestore/databases/ai-studio-kwartako4-ef9b3363-a53d-4f91-a88b-50e8c0fd4d96/data?openUpgradeDialog=true`
- **Firebase Authentication:** Google Sign-In is configured on the Spark plan with no credit card required.
- **Cloudflare Pages:** Free tier covers unlimited static requests and 500 builds/month.
