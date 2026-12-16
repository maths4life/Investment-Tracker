# Investment Tracker

Personal wealth and portfolio tracker for INR assets, expenses, XIRR returns, target allocation, and Excel imports, backed by **Neon PostgreSQL** and deployable on **Vercel** (`client` Vite + React frontend + `api/index.js` Express serverless backend).

## Project Structure

- `client/` — Vite + React + TypeScript + Tailwind CSS frontend (Dashboard, Holdings, Investment Detail, Expenses, Settings, and SheetJS Excel/CSV importer)
- `server/` — Express + TypeScript API, pure financial calculations (`src/calculations.ts`), and Neon PostgreSQL driver (`@neondatabase/serverless`)
- `api/` — Vercel Serverless Function entrypoint (`api/index.js`) loading bundled `api/_app.cjs`
- `scripts/build-api.mjs` — esbuild bundler compiling `server/src/app.ts` into `api/_app.cjs`
- `neon_schema.sql` — Reference PostgreSQL schema (tables and indexes are also created automatically at runtime)

## Local Development

1. Copy `.env.example` to `.env` and set your Neon `DATABASE_URL`:
   ```env
   DATABASE_URL=postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require
   PORT=3001
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start both server (`localhost:3001`) and client (`localhost:5173`):
   ```bash
   npm run dev
   ```

## Scripts

- `npm run dev` — Run Express API and Vite frontend concurrently
- `npm run build` — Bundle `api/_app.cjs`, typecheck `server`, and build `client/dist`
- `npm test` — Run server unit tests via Vitest
