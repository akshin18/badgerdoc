# Tasks 001 — In-place editing of PDF placeholders

Order is dependency order. Each task names the acceptance criteria it serves
and how it is checked. One commit per task.

| # | Task | Serves | Check |
|---|---|---|---|
| T1 | hOCR builder: pdfplumber words → lines → blocks → hOCR, placeholder split with exact boxes | AC1.1, AC1.3, AC2.3 | `pytest` in `workflows/badgerdoc_convert` |
| T2 | Activity + `BadgerdocPDFHTMLConvertWorkflow`, worker registration | AC1.1, AC1.4 | `pytest` with mocked API |
| T3 | Fixtures: `WorkflowRegistry` entry, `Tag` `pdf-html` | AC1.1, AC1.2 | stack run |
| T4 | Server accepts placeholder markup on the strict hOCR path used by UI saves | AC3.2 | Django test |
| T5 | Frontend helpers: parse pages, apply value, overlays | AC2.*, AC3.4, AC4.* | `vitest` |
| T6 | `PdfHtmlTab` + save hook + workspace wiring | AC1.2, AC2.*, AC3.* | `vitest`, stack run |
| T7 | Viewer value overlays + click-to-focus | AC4.* | stack run |
| T8 | Mock adapter data for `pdf-html` | repo rule: keep mock layer in sync | `vitest` |
| T9 | Regression: frontend suite, lint, types; Python quality gate | AC5.* | commands in `CLAUDE.md` |
| T10 | Docs: placeholder markup in `extraction_formats.md` | — | review |
