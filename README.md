# Kan — PERN migration

This is the original Kan **website**, not a new mobile app. The original CSS,
layout, dictionary display, and study prototype are retained.

**PERN:** PostgreSQL (Neon), Express, React (Vite), Node.js.
React now renders the shared layout and dictionary home page. The complex
study screens and dialogs retain the original template-based controller inside
an isolated React page component, to avoid changing the existing behavior.
This is an incremental React migration, not a complete JSX rewrite.

## 1. Install and configure (Windows)

1. Extract the ZIP, open the `Kan-PERN` folder in VS Code, and open a terminal.
2. Install Node.js 24 LTS if not already installed; check `node -v`.
3. Run:

```powershell
npm ci
Copy-Item .env.example .env
```

4. Create a free Neon PostgreSQL project at https://neon.com/. Use the **pooled
   connection string** from its Connect dialog. Paste it into your local
   `.env` as `DATABASE_URL`. Keep it private. It must be a PostgreSQL
   connection string, not the old Supabase project URL or publishable key.

```dotenv
DATABASE_URL=postgresql://YOUR_USER:YOUR_PASSWORD@YOUR_NEON_HOST/YOUR_DATABASE?sslmode=require
PORT=3001
```

5. Create tables and indexes:

```powershell
npm run db:setup
```

This runs `db/schema.sql` and tries the optional English search index.
The schema is written for a new empty Neon database. Do not point the setup at
your existing Supabase production database. It does not delete source data.

## 2. Migrate the real dictionary and HSK data

Only the list of source table columns was supplied, not the dictionary rows,
constraints or Supabase RPC definition. You must export your actual rows before
the real dictionary works. **Do not use the demo seed in the destination if
you plan to import the full dictionary into that same database.**

Open `db/export-from-supabase.sql`. Run the dictionary and HSK queries on
**Supabase**, and save complete CSV exports with exactly the listed column
headers. Ensure the SQL tool has not truncated or limited the results.

Create a folder named `migration` in the project root, and place these files:

```
migration/
  dictionary_entries.csv
  hsk_vocabulary.csv
  accounts.csv       # OPTIONAL, sensitive; see section 3
```

### Reliable large export using psql on Windows

Install PostgreSQL command-line tools (including psql) if needed. Use the
Supabase Connect dialog's direct or session-pooler database connection. Use
the source database connection string only on your machine; never send it in
chat or commit it to GitHub.

```powershell
mkdir migration
psql "YOUR_SUPABASE_CONNECTION_STRING"
```

At the psql prompt, execute these commands as separate single lines (relative
file paths assume you launched psql from the Kan-PERN directory):

```sql
\copy (SELECT id,simplified,traditional,pinyin,pinyin_numbered,definitions,hsk_level,created_at FROM public.dictionary_entries ORDER BY id) TO 'migration/dictionary_entries.csv' WITH (FORMAT csv, HEADER true, ENCODING 'UTF8')
\copy (SELECT simplified,hsk_level,frequency,pinyin_variants FROM public.hsk_vocabulary ORDER BY simplified) TO 'migration/hsk_vocabulary.csv' WITH (FORMAT csv, HEADER true, ENCODING 'UTF8')
\q
```

Back in PowerShell, import into Neon using the **new** DATABASE_URL:

```powershell
npm run db:import
```

The import preserves bigint IDs, simplified/traditional characters, pinyin,
Postgres text arrays, HSK levels and timestamps. It uses batches and a
transaction; an error rolls back all rows. Dictionary and HSK re-imports
update existing IDs/words. Compare the printed counts against the source
counts in `db/export-from-supabase.sql`. Check in Neon's SQL Editor:

```sql
SELECT count(*) FROM dictionary_entries;
SELECT count(*) FROM hsk_vocabulary;
SELECT simplified, traditional, pinyin, definitions, hsk_level
FROM dictionary_entries WHERE simplified = '学习';
```

If you just want to preview without exporting yet, create a separate empty
test database, configure it in .env, set it up, and run:

```powershell
npm run db:seed-demo
```

This inserts the original 20 sample entries. It is NOT a replacement for
CC-CEDICT. For redistribution of your full sourced dictionary, retain its
original attribution and comply with its dataset license.

## 3. Existing accounts (optional)

If you don't need the existing test accounts, skip this step, and register
new accounts in Kan after migration.

If preserving existing password accounts is important, run the authorized
account export query in `db/export-from-supabase.sql`, preferably with
psql's \copy for a complete export, to `migration/accounts.csv`.
It includes **password hashes**, which are highly sensitive. Keep it on your
own computer, do not send it to ChatGPT or commit it to GitHub. The migration
directory and CSV files are ignored by Git. Transfer directly to Neon with:

```powershell
npm run db:import
```

The script accepts Supabase bcrypt hashes for existing password users and
keeps their UUIDs, usernames and profile data. It refuses existing account
conflicts rather than overwrite credentials. If re-importing dictionary
data later, move accounts.csv out of the migration folder first. Accounts
without a supported password hash require a separate authorized reset or
re-registration workflow. Do not import profile rows independently, because
they would reserve usernames without usable credentials.

New passwords are scrypt-hashed, never stored as plaintext. Sign-in sessions
are random opaque tokens, stored as hashes in PostgreSQL, and issued as
HttpOnly SameSite cookies (Secure on Vercel). Old Supabase sessions do not
carry over, so users sign in again. Recovery email remains optional and the
app still does not send verification/reset emails.

The source's actual constraints were not provided: this schema assumes
unique dictionary IDs and HSK simplified words, and case-insensitively unique
usernames matching the original registration form. Resolve source duplicates
or nonconforming usernames before import. Keep Supabase running until you
have verified the destination, and retain a backup.

## 4. Run locally

```powershell
npm run dev
```

- Visit **http://localhost:5173**.
- Vite runs the React frontend; Express listens on port 3001.
- Vite proxies /api requests, so the browser never sees database credentials.
- To test the API/database directly, open http://localhost:5173/api/health.
  Expected JSON: {"status":"ok"}.

Try dictionary search for 学习, peng you and discover; register a test
username, sign in, reload, and sign out.

```powershell
npm test
npm run test:ui
npm run build
```

The API integration tests use PGlite (in-process PostgreSQL) with test rows,
exercise Chinese/pinyin/English searches, HSK fallback, case-insensitive
account creation, credential validation, duplicate username, cookie session
restoration, logout and existing bcrypt account compatibility. They don't
connect to your real database. The additional UI smoke test runs the built React bundle in jsdom with mocked API calls to verify main navigation, dictionary results, account forms, temporary folders, quiz and scan views. A full visual browser smoke test could not run in the build environment; test the live site yourself after deployment.

To check the production build locally:

```powershell
npm run build
npm start
```

Open http://localhost:3001. Keep NODE_ENV unset for local HTTP; production
cookies require HTTPS.

## 5. Deploy to Vercel

1. Create or choose a **new GitHub repository**. Push the extracted project
   (root should contain package.json, vercel.json, src/, server/, api/ and db/).
   Check git status before pushing. Do not push .env, migration CSVs, database
   dumps, node_modules or dist.
2. Sign in at https://vercel.com/ and import the repository.
3. Vercel project settings: framework Vite, build command npm run build,
   output directory dist, Node.js 24.x. The included vercel.json sets the first
   three. Choose repository root as root directory.
4. In Settings > Environment Variables add **DATABASE_URL**, the new Neon
   pooled connection string. Assign production and any preview environments
   you intend to use (prefer a separate Neon branch for previews). Do not use
   a VITE_ prefix; that would expose a variable to the browser.
5. Deploy. Vercel serves the compiled React site and rewrites API paths to one
   shared Express function. No Express listen() process is started in the
   Vercel function.
6. Visit https://YOUR-PROJECT.vercel.app/api/health, then search a known
   dictionary word and test account registration, sign-in, reload, sign-out.

A personal noncommercial project can use Vercel Hobby and Neon's free tier
within their resource limits. Commercial Vercel deployment generally requires
Pro. Third-party OCR/translation services are separate. The Vercel deployment
is configured but has not been performed or verified in your account.

Official documentation:
- https://vercel.com/docs/frameworks/frontend/vite
- https://vercel.com/docs/functions/runtimes/node-js
- https://vercel.com/docs/routing/rewrites
- https://vercel.com/docs/plans/hobby
- https://vercel.com/legal/terms
- https://neon.com/docs/introduction/plans

## Project structure

```
src/
  app.jsx                 Original study controller with React rendering
  ui.jsx                  React application shell and search page
  styles.css              Original stylesheet
  data.js                 Original sample words / temporary demo state
  account.js              Existing account forms
  api-client.js           Shared same-origin HTTP client
  auth-service.js         Express authentication client
  dictionary-service.js   Express dictionary client
server/
  app.js                  Express API routes
  db.js                   PostgreSQL connection pool
  auth.js                 Password hashing, session and rate-limit logic
  dictionary.js           Parameterized SQL dictionary search
  local.js                Local Node server
api/index.js              Single Vercel Function entry point
db/
  schema.sql              Destination database schema
  optional-search-indexes.sql
  export-from-supabase.sql
scripts/                  Setup, CSV migration and sample seed scripts
tests/                    API integration tests and local test fixture
vercel.json               Vercel build and API routing
```

## API routes

| Method | Path | Purpose |
| --- | --- | --- |
| GET | /api/health | Check database connectivity |
| POST | /api/dictionary/search | {query,mode}; max 30 entries |
| POST | /api/auth/signup | {username,password,recoveryEmail} |
| POST | /api/auth/login | {username,password}; sets session cookie |
| GET | /api/auth/me | Current username or null |
| POST | /api/auth/logout | Revoke session and clear cookie |
| GET | /api/preferences | Restore the authenticated user's display and layout preferences |
| POST | /api/preferences/update | Partially update display and layout preferences |
| POST | /api/quiz/count | Count matching HSK or owned-folder words |
| POST | /api/quiz/generate | Generate a randomized quiz |
| GET | /api/quiz/draft | Restore the authenticated user's unfinished quiz |
| POST | /api/quiz/draft/save | Create or update a versioned quiz draft |
| POST | /api/quiz/draft/delete | Discard a versioned quiz draft |
| POST | /api/quiz/save-folder | Atomically save quiz results to an owned or new folder |

Existing databases need the additive `db/migrations/001_user_preferences.sql`
migration. It creates the preferences table if needed and copies legacy
character preferences without replacing existing rows. Review scheduling
continues to use `kan_review_settings`. Guest preferences stay in memory.

## Scope and remaining work

- Dictionary search now uses parameterized SQL rather than the missing
  Supabase kan_search_dictionary RPC. Exact/prioritized prefix Chinese
  search, traditional Chinese, tone-insensitive pinyin, English definition
  substring and simple multi-character phrase fallback are implemented.
  Ranking and phrase matching are not guaranteed identical to your original
  RPC (its SQL was not included). Long phrases are not true contextual NLP.
- Authenticated users can resume one unfinished quiz across sessions. Guest
  quizzes remain in memory; completed quiz history is not retained.
- OCR and full-context segmentation are not added; image preview and the
  original known-word segmentation are still present. Random HSK quizzes
  select dictionary entries from the database.
- Password recovery and email verification require an email delivery service
  and are not currently available.
- Session/login throttling lives in PostgreSQL. Before a wider public launch,
  add abuse monitoring, dictionary endpoint limits, recovery, security audits,
  and scheduled cleanup. Periodically remove expired sessions and old
  throttle records:
  `DELETE FROM kan_sessions WHERE expires_at < now();`
  `DELETE FROM kan_auth_limits WHERE window_start < now()-interval '1 day';`
- No live database, actual credentials, or source data were included. Test
  actual imported records, existing accounts and Vercel hosting before
  retiring Supabase.

# Spaced review sessions

Session intervals count completed review passes. A pass uses a saved snapshot
of eligible cards, so enrolling new words does not add cards to a pass already
in progress. Graded cards leave that snapshot immediately, and finishing the
last card advances the session counter once. If no card is eligible, the
review page offers an explicit **Advance empty pass** control; using it advances
exactly one session. Opening or refreshing the page never advances sessions.
