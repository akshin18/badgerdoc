# Tasks 001 — In-place editing of PDF placeholders

## How to try it

1. `docker compose up --build`, then the first-run steps in `CLAUDE.md`.
2. Log in at `http://localhost/admin/login/?next=/ui/documents/`. The UI has
   no login page of its own; without the session cookie every API call
   returns 401 and the pages stay empty.
3. Upload `sample/chrome-printed-agreement.pdf` (in this folder).
4. Open the document and select the `PDF HTML` tab. Type a value into a
   placeholder and press Enter; it appears on the page image on the left.

`evidence/workspace.png` shows the result. The long value in it covers the
text that follows it on the page: the overlay limitation from `design.md`.

## Tasks

In dependency order.

| # | Task | Serves | Check |
|---|---|---|---|
| T1 | hOCR builder: pdfplumber words → lines → blocks → hOCR, placeholder split with exact boxes | AC1.1, AC1.3, AC2.3 | `pytest` in `workflows/badgerdoc_convert` |
| T2 | Activity + `BadgerdocPDFHTMLConvertWorkflow`, worker registration | AC1.1, AC1.4 | `pytest` with mocked API |
| T3 | Fixtures: `WorkflowRegistry` entry, `Tag` `pdf-html` | AC1.1, AC1.2 | stack run |
| T4 | Server accepts placeholder markup in pages saved by the UI | AC3.2 | Django test |
| T5 | Frontend helpers: parse pages, apply value, overlays | AC2.*, AC3.4, AC4.* | `vitest` |
| T6 | `PdfHtmlTab` + save hook + workspace wiring | AC1.2, AC2.*, AC3.* | `vitest`, stack run |
| T7 | Viewer value overlays | AC4.* | `vitest`, stack run |
| T8 | Mock adapter data for `pdf-html` | repo rule: keep the mock layer in sync | `vitest` |
| T9 | Regression: frontend suite, lint, types; Python format, types, lint | AC5.* | commands in `CLAUDE.md` |
| T10 | Docs: placeholder markup in `extraction_formats.md` | — | review |
| T11 | Unplanned: unique child workflow ID in the lifecycle workflow (design D7) | AC1.1, AC5.* | `pytest`, stack run |
| T12 | Review round: four independent review passes, fixes for what they found | all | below |

## Process notes

- The spec, design and task list were written first; the code followed.
  Commits were cut in task order, some from a working tree that already
  held several tasks, so a few share a timestamp and T1+T2, T3+T4 and T6+T7
  share commits. The lifecycle fix commit carries no task ID.
- The first commit of `spec.md` says "Status: implemented". That line was
  wrong at that point and was removed later; the history is left as it is.
- T12 found real defects after everything was marked done: boxes off on
  pages with a crop box, lines merged next to a tall word, placeholders
  missed in small text, a failed conversion taking the PNG conversion down,
  a lost value when a field was cleared during its save, a value from
  another session overwritten, overlays taking clicks from block highlights
  on OCR tabs, a mock adapter that never kept a saved value. Each has a test
  that failed before the fix, except the PNG-conversion one, which was read
  from the workflow code and not run.
- T12 also removed two things the brief did not ask for: click on an overlay
  to focus its input, and Escape to cancel an edit.

## Verification record

Automated, all passing:

| Suite | Command | Result |
|---|---|---|
| Convert worker | `cd workflows/badgerdoc_convert && uv run pytest` | 20 passed |
| Lifecycle worker | `cd workflows/badgerdoc_lifecycle && uv run pytest` | 2 passed |
| Frontend | `npm run test:run` | 263 passed (26 files) |
| Frontend static | `npm run lint`, `npm run types:check` | clean |
| Python static | `black`, `isort`, `mypy` on changed files | clean |
| Django | `docker compose exec web uv run python manage.py test` | 181 passed, run before T12; T12 changed no Django code |

Observed on the Docker stack (db, minio, temporal, web, nginx, lifecycle,
convert) with the production frontend build, driven by a headless Chrome
script:

| Criterion | Observed |
|---|---|
| AC1.1 | Upload of the sample PDF → 2 hOCR pages, 16 placeholder occurrences, 13 keys; PNG/DZI conversion also completed |
| AC1.2 | `PDF HTML` tab next to the DZI viewer (`evidence/workspace.png`) |
| AC1.3 | A 40pt title next to two 10pt lines comes out as three lines |
| AC2.1–2.3 | 16 inputs; `C#`, `#42`, `hash##tag`, `#9lives`, `a@b.com` stay text; `(#signer_title)` keeps its brackets; a placeholder in 8pt text without space glyphs is found |
| AC3.1–3.4 | Enter and blur save; values survive a reload; a field cleared while its save is running ends up empty; a value saved in a second session survives a save from a tab that loaded before it |
| AC4.1–4.3 | Values drawn on the tokens, also on a page with a crop box; text follows zoom; visible on Agent and OCR tabs; a click on a value on an OCR tab does not change the tab |
| AC5.2–5.3 | Agent tab and chat render; viewer page ↔ HTML page sync both ways; `?tag=pdf-html` in the URL |

Not verified:

- AC5.1 with real OCR output: no VLM servers on this machine. The existing
  test suites cover it and pass.
- Task queue prev/next and document hierarchy: the local database has no
  tasks. The feature does not touch that code.
- AC3.5 (failed save): unit tests only.
- Browsers other than Chrome. `field-sizing: content` falls back to the
  `size` attribute where unsupported.

Local setup: `minio/minio:latest` could not be pulled from Docker Hub, so an
uncommitted `docker-compose.override.yml` uses `cgr.dev/chainguard/minio`
and runs one `badgerdoc_convert` replica. `docker-compose.yml` is unchanged.
