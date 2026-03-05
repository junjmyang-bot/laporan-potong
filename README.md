# Laporan Potong Web App

Mobile-first field report app for factory operations.

## What is included

- Telegram as primary output (`editMessageText` first, auto-fallback to new send)
- Google Sheets webhook backup path (non-blocking warning if failed)
- Team lock model (`Open Team` / `Take Over Team`)
- Lock token + version check on writes
- Idempotent submit API (`idempotencyKey`)
- Local pending queue for retry on unstable network
- Draft persistence scoped by `(team_id + work_date)` (server + localStorage)

## Quick start

1. Install dependencies:
   - `npm install`
2. Create env:
   - `copy .env.example .env`
3. Fill required env vars in `.env`:
   - `TELEGRAM_BOT_TOKEN`
   - `TELEGRAM_CHAT_ID`
   - `SHEETS_WEBHOOK_URL` (required in production)
4. Run:
   - `npm run dev` or `npm start`
5. Open:
   - `http://localhost:8080`

## Operational notes

- Default timezone is `Asia/Jakarta`.
- System timestamps are server-origin.
- Retry must reuse the same `idempotencyKey` (handled by pending queue item).
- If Sheets backup fails, UI shows warning and keeps retry path.
- Submission record is stored in `data/state.json`.

## Project structure

- `src/server.js`: API + static hosting
- `src/report/laporanPotong.js`: schema validation + telegram formatter + sheets row formatter
- `src/lib/integrations.js`: Telegram and Sheets integration
- `src/lib/jsonStore.js`: lightweight persistence store
- `public/*`: mobile-first UI
- `data/state.json`: locks, drafts, submissions
