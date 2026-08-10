# شركة الدكتور للإسكان — إدارة المشاريع الهندسية

Arabic-only (RTL) construction project management system for Al-Doctor Housing (Jordan). Expo mobile app + Express API + PostgreSQL, currency JOD.

## Architecture
- `artifacts/aldoctor-app` — Expo (React Native) app, Arabic RTL, Cairo font, role-based routing (Expo Router groups per role).
- `artifacts/api-server` — Express 5 API implementing `lib/api-spec/openapi.yaml`. Bearer-token sessions (DB table), bcrypt passwords, role middleware, activity log on every write.
- `lib/db` — Drizzle schema: users, user_projects, sessions, projects, craftsmen, formwork_entries, pour_entries, costs, budgets, payments, logs.
- Invoice photos: client sends base64 → `POST /api/uploads/invoice` → GCS object storage (private dir) → served via `GET /api/objects/invoices/:name`.
- Excel/PDF exports: `POST /api/reports/export` (exceljs / pdfkit with Cairo TTF from `@expo-google-fonts/cairo`), files written to tmp and served from `/api/exports/:fileId`.

## Roles
manager (full control, creates users/projects/budgets/costs), formwork_supervisor (طوبار daily wages), pour_supervisor (صب), accountant (payments from budgets, reconciliation), owner (read-only own projects).

## Notes
- Initial manager login: username `075461647` (seeded at server startup; password same as username — user should change it).
- Codegen: `pnpm --filter @workspace/api-spec run codegen` (includes a sed step rewriting zod imports to `zod/v4`).
- All user-facing text must be Arabic; amounts in د.أ.

## User preferences
- Communicate in Arabic.
