# AGENTS.md

Single-package Vite + React 19 + TypeScript SPA for learning Chinese vocabulary. UI copy is Vietnamese — keep new user-facing strings Vietnamese.

## Commands

- `npm run dev` — Vite dev server
- `npm run build` — `tsc -b && vite build`; this is the **only** typecheck/verification step
- `npm run preview` — serve `dist/`
- There is no test runner, no lint script, and no ESLint config (the `eslint-disable` comments in `App.tsx` are vestigial). Do not claim a change was "tested" beyond a successful build.

## Deploy

- Push to `main` triggers `.github/workflows/deploy.yml`: `npm ci` → `npm run build` with Supabase secrets → GitHub Pages.
- `base: './'` in `vite.config.ts` is required for Pages asset paths; don't change it.
- Node 20 in CI.

## Supabase (optional, no backend server)

- Config resolution in `src/utils/supabaseClient.ts`: `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` from env win; otherwise localStorage keys `tuvung_supabase_url` / `tuvung_supabase_anon_key` set via the in-app modal. Local `.env` comes from `.env.example`.
- The URL is normalized to `new URL(url).origin` — passing a `/rest/v1` path breaks it (historically caused PGRST125).
- **Canonical schema is `supabase-login-users.sql`** and must be run manually in the Supabase SQL editor. It creates `public.login_users`, seeds `admin` / `admin@123`, adds RPCs `login_user` / `register_user`, points `lessons.user_id` at `login_users.id`, and rekeys `lessons` to `(user_id, id)`. `src/components/SupabaseModal.tsx` imports this file via `?raw`, so the in-app SQL snippet stays in sync.
- `supabase-schema.sql`, `supabase-migrate.sql` and `supabase-migration-auth.sql` belong to the older Supabase-Auth design (`auth.users`, `profiles`, `is_admin()` RPCs). They are **not** used by the current frontend — do not run them on top of `supabase-login-users.sql`.
- Auth is custom, not Supabase Auth: login goes through the `login_user` RPC (bcrypt check inside Postgres) and the session is a `AuthUser` object in localStorage under `tuvung_auth_session_v1`. `src/auth/AuthProvider.tsx` exposes `user`, `loading`, `configured`, `isAdmin`, `signIn`, `signUp`, `signOut`; `src/components/AuthModal.tsx` is the UI.
- **Security tradeoff:** without Supabase Auth there is no `auth.uid()`, so `lessons` RLS is open to `anon` (read/write). Anyone with the anon key can read/write lessons. `login_users` is locked down (no client access; `password_hash` only reachable through the security-definer RPCs). Fine for a personal project, not for a public deployment.
- Lesson keys in React are composite `ownerId:id` (see `lessonKey()` in `App.tsx`) because different owners can share the same `lesson.id`. Do not key by `lesson.id` alone.
- Public lessons reset every item's `status` to `0` in `fetchPublicLessons()` so a guest never sees the owner's progress.
- Lessons are **not cached in localStorage**: Supabase is the only source of truth. `src/utils/lessonStorage.ts` still holds the active-lesson key (`tuvung_app_active_lesson_v1:<scope>`), the one-time legacy migration flags, and `purgeCachedLessons()`, which removes the old `tuvung_app_lessons_v1:u:<userId>` caches. The old `tuvung_app_lessons_v1` key is only read once for the "import local data?" migration prompt, guarded by a per-user key plus the browser-wide `tuvung_legacy_handled_v1`. That key is deleted after a successful import so the data cannot be imported twice.
- **Admin reports (Phase 4):** `admin_overview(p_user_id)`, `admin_lesson_stats(p_user_id, p_from, p_to, p_period)` and `admin_lesson_report(p_user_id, p_from, p_to, p_limit, p_offset)` are `security definer`, granted to `anon`, and each checks that `p_user_id` is an active admin in `login_users`. They return metadata only (never `items` content, only `item_count`). `src/components/AdminReports.tsx` renders them behind the `📊 Báo cáo` button, which only shows when `isAdmin`.
- Changing the Supabase config clears the stored session (`saveSupabaseConfig` / `clearSupabaseConfig` remove `tuvung_auth_session_v1`).

## Data flow gotchas

- Local source of truth for a signed-in user is Supabase (no lesson cache in localStorage); guests have no writable store. Defaults come from `src/data/defaultLessons.ts` (not auto-seeded yet).
- Every item/lesson mutation fires an immediate `upsertLessonToSupabase` (fire-and-forget with an error banner). Don't add a separate "save" path.
- "Nhập Backup" with **Gộp thêm** merges by trimmed, case-insensitive lesson name: an existing lesson keeps its id and gets the backup's items, so importing the same file twice does not create duplicates. IDs in the file are ignored (`lesson-<timestamp>-<n>`).
- Guest writes are blocked by the UI `readOnly` props and the owner checks in `App.tsx`. RLS no longer enforces this (open policies for the custom-login design) — keep both client-side layers.
- `VocabItem.status` is `0` (chưa học) / `1` (đang ôn) / `2` (đã thuộc) and cycles via `% 3`.
- Item `id`s are numbers, unique only within a lesson; new items use `max(id) + 1`.

## Runtime external dependencies (no keys)

- Audio (`src/utils/audio.ts`): Google Translate TTS → Youdao → `speechSynthesis`. Uses a monotonically increasing `activePlayToken` to cancel stale playback; preserve that pattern when touching audio.
- Stroke order (`StrokeOrderModal.tsx`): renders **one HanziWriter card per character of the whole phrase at the same time** (no character tabs), each with its own replay / stroke stepping / practice quiz. hanzi-writer data is fetched from jsDelivr, falling back to unpkg, then an offline text mode. Both CDNs may be blocked; keep the offline fallback working.
- Pinyin is auto-generated with `pinyin-pro`; radicals come only from the hardcoded `CHAR_RADICAL_MAP` in `src/utils/chineseHelpers.ts` (best-effort, many characters return `''`). Don't assume full radical coverage.
- Import parsing (`src/utils/importParsers.ts`) uses column/format heuristics for Excel/Word/manual text; `enrichRow` fills missing pinyin/radicals. No schema is enforced on uploaded files.
