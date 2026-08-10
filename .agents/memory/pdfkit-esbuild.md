---
name: pdfkit in esbuild bundle
description: Making pdfkit + Arabic fonts work in the bundled api-server
---
Two runtime failures when pdfkit runs inside the esbuild-bundled api-server:
1. `Cannot find module '@swc/helpers/cjs/_define_property.cjs'` (via fontkit) — fix: add `@swc/helpers` as an api-server dependency.
2. `ENOENT dist/data/Helvetica.afm` — pdfkit's bundled standard fonts aren't copied into dist. Fix: pass `font: <ttf path>` in the PDFDocument constructor so Helvetica is never loaded.

**Arabic PDFs:** use a real Arabic TTF; we resolve `Cairo_400Regular.ttf` from `@expo-google-fonts/cairo` via `require.resolve`, render with `align: "right"` and `features: ["rtla"]`.
