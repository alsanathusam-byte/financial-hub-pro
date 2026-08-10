---
name: Orval zod v4 imports
description: Why the api-spec codegen script post-processes generated zod imports
---
Orval 8.x generates zod code using the v4 top-level API (`zod.int()`), but emits `import * as zod from 'zod'` — with zod 3.25.x that root export lacks `int`, breaking typecheck.

**Why:** zod 3.25 exposes the v4 API only under `zod/v4`.
**How to apply:** `lib/api-spec/package.json` codegen script includes a `sed` rewriting the import in `lib/api-zod/src/generated/api.ts` to `zod/v4` after every orval run. Keep that step when touching codegen. Also, name collisions between zod schemas and generated types are resolved via explicit re-exports in `lib/api-zod/src/index.ts`; new collisions after spec changes need new explicit re-exports there.
