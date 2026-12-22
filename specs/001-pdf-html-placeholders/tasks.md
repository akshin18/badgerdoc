# Tasks 001 — In-place editing of PDF placeholders

Order is dependency order. Each task names the acceptance criteria it serves
and how it was checked. Commits reference the task IDs.

| # | Task | Serves | Check | Result |
|---|---|---|---|---|
| T1 | hOCR builder: pdfplumber words → lines → blocks → hOCR, placeholder split with exact boxes | AC1.1, AC1.3, AC2.3 | `pytest` in `workflows/badgerdoc_convert` | done |
| T2 | Activity + `BadgerdocPDFHTMLConvertWorkflow`, worker registration | AC1.1, AC1.4 | `pytest` with mocked API | done |
| T3 | Fixtures: `WorkflowRegistry` entry, `Tag` `pdf-html` | AC1.1, AC1.2 | stack run | done |
| T4 | Server accepts placeholder markup on the strict hOCR path used by UI saves | AC3.2 | Django test | done |
| T5 | Frontend helpers: parse pages, apply value, overlays | AC2.*, AC3.4, AC4.* | `vitest` | done |
| T6 | `PdfHtmlTab` + save hook + workspace wiring | AC1.2, AC2.*, AC3.* | `vitest`, stack run | done |
| T7 | Viewer value overlays + click-to-focus | AC4.* | stack run | done |
| T8 | Mock adapter data for `pdf-html` | repo rule: keep mock layer in sync | `vitest` | done |
| T9 | Regression: frontend suite, lint, types; Python format, types, lint | AC5.* | commands in `CLAUDE.md` | done |
| T10 | Docs: placeholder markup in `extraction_formats.md` | — | review | done |
| T11 | Unplanned: unique child workflow ID in the lifecycle workflow (design D7) | AC1.1, AC5.* | `pytest`, stack run | done |

## Verification record

Automated, all passing:

| Suite | Command | Result |
|---|---|---|
| Convert worker | `cd workflows/badgerdoc_convert && uv run pytest` | 15 passed |
| Lifecycle worker | `cd workflows/badgerdoc_lifecycle && uv run pytest` | 2 passed |
| Django | `docker compose exec web uv run python manage.py test` | 181 passed |
| Frontend | `npm run test:run` | 260 passed (24 files) |
| Frontend static | `npm run lint`, `npm run types:check` | clean |
| Python static | `black`, `isort`, `mypy`, `pylint` on changed files | clean, pylint 10/10 |

Manual, on the Docker stack (db, minio, temporal, web, nginx, lifecycle,
convert), driven by a headless Chrome script against the production
frontend build and the Vite dev server:

| Criterion | Observed |
|---|---|
| AC1.1 | Upload of `sample/chrome-printed-agreement.pdf` → 2 hOCR pages, 16 placeholder occurrences, 13 keys; PNG/DZI conversion also completed |
| AC1.2 | `PDF HTML` tab next to the DZI viewer (`evidence/workspace.png`) |
| AC2.1–2.3 | 16 inputs; `C#`, `#42`, `hash##tag`, `#9lives`, `a@b.com` stay text; `(#signer_title)` keeps its brackets |
| AC3.1–3.4 | Enter and blur save; values survive reload; clearing restores `#key`; Escape discards |
| AC4.1–4.4 | Values drawn over the page, scale with zoom (`evidence/zoomed.png`), visible on Agent and OCR tabs; click opens the tab and focuses the input |
| AC5.2–5.3 | Agent tab and chat render; viewer page ↔ HTML page sync both ways; `?tag=pdf-html` in the URL |

Not verified:

- OCR tabs with real OCR output (AC5.1): no VLM servers on this machine.
  Covered by the unchanged existing test suites only.
- AC3.5 (failed save): unit tests only.
- A user without `view_other_users_extractions`: not tested. Such a user
  should see "No data available", as for OCR extractions (design,
  assumption 5).
- Browsers other than Chrome. `field-sizing: content` falls back to the
  `size` attribute where unsupported.
