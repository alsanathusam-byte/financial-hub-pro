---
name: Orval parameter export collisions
description: Orval may emit identical parameter names in generated zod schemas and generated TypeScript types.
---

When OpenAPI adds a query parameter to an operation, Orval can generate the same `*Params` name in both `generated/api.ts` and `generated/types`. Resolve the collision with an explicit re-export from `lib/api-zod/src/index.ts` rather than editing generated files.

**Why:** The codegen output is regenerated and the workspace typecheck fails on ambiguous star exports unless the intended zod schema export is made explicit.

**How to apply:** After changing OpenAPI parameters, run codegen and inspect `lib/api-zod/src/index.ts` for new duplicate names before treating the generated output as broken.