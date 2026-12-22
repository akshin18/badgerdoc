# Design 001 — In-place editing of PDF placeholders

Read `spec.md` first. This file records how the spec is met, why, what was
assumed and what is still open.

## How it fits the existing system

```text
upload PDF
  └─ lifecycle ─┬─ BadgerdocPNGConvertWorkflow      (existing) PNG → DZI
                └─ BadgerdocPDFHTMLConvertWorkflow  (new)
                     pdfplumber words → hOCR → Extraction[pdf-html]

workspace
  left:  CollectionViewer (DZI)  + value overlays   (new, read-only)
  right: tab "PDF HTML"          → PdfHtmlTab       (new)
           blur/Enter → new Extraction[pdf-html, user-input] with changed pages
```

No new model, migration, endpoint, adapter method or dependency.

## Decisions

### D1 — Converter: pdfplumber → hOCR

pdfplumber is already a dependency of `badgerdoc_convert` (used for PNG).
It gives words with exact character boxes, which is what placeholder
positions need. Output is hOCR because hOCR *is* Badgerdoc's HTML extraction
format (`web/docs/docs/extraction_formats.md`): bbox in `[0, 1000]`,
`ocr_page → ocr_carea → ocr_par → ocr_line → ocrx_word`.

Rejected:

| Option | Why not |
|---|---|
| PyMuPDF `get_text("html")` | AGPL; the repository is Apache-2.0 |
| pdf2htmlEX | GPL binary, new image layer, absolutely positioned HTML with no bbox contract |
| pdf.js in the browser | Nothing server-side to store as an extraction |
| pdfminer `HTMLConverter` | Same engine as pdfplumber, but no word boxes for placeholders |

Consequence: the HTML is a reading-order reconstruction (blocks, lines,
relative font size), not a pixel copy. The pixel-exact view is the DZI on the
left; the two are shown together on purpose.

### D2 — The converter is a workflow in `badgerdoc_convert`, not an OCR engine

`BadgerdocOCRBase` (the `add-ocr-engine` skill path) works on PNG renditions
and manual triggers. A text-layer conversion needs the source PDF and should
run on upload, exactly like `BadgerdocPNGConvertWorkflow`. So it is a second
`document/on_create/pdf/automatic` registry entry on the same queue. The hOCR
rules from the skill (`HOCR-SPEC.md`) and `TEMPORAL-RULES.md` still apply and
were followed.

### D3 — Placeholder markup in hOCR

```html
<span class='ocrx_word' id='word_1_7' title='bbox 120 88 260 101'
      data-placeholder='client_name'>#client_name</span>
```

- `data-placeholder` = key, element text = current value.
- Unfilled means text equals `#key`. Clearing a value restores it.
- The bbox is the union of the token's character boxes, so punctuation that
  touches the token is excluded.

Why the value is the element text and not a side attribute or a JSON map in
`ExtractionDocument`: the extraction then reads as the filled document for
every other consumer (chat context, agents, exports), there is one source of
truth, and the existing "latest page wins" endpoint versions it for free.

### D4 — HTML view is a dedicated component, not the Tiptap editor

The brief asks for placeholders to be editable, not the whole text. Tiptap
would make everything editable and would need a schema extension to keep the
placeholder span; `AGENTS.md` lists the editor/highlight sync as a risky
area. `PdfHtmlTab` builds React elements from the parsed hOCR (no
`dangerouslySetInnerHTML`, so stored content cannot inject markup) and
renders placeholders as inputs. The existing editor is untouched (AC5.1).

The tab itself comes from the `Tag` table, like every extraction tab, so URL
state, keyboard navigation and task-queue navigation work unchanged.

### D5 — Saving reuses the manual-edit versioning

Blur/Enter → apply the value to every occurrence of the key on every page →
`acceptExtraction(changedPages)` from the existing `useExtractionApi`:
create Extraction `[pdf-html, user-input]`, write changed pages, mark
`Completed`, refetch. `GET …/extraction-page/latest/?tags=pdf-html` then
returns, per page, the newest content.

Trade-off: one extraction per saved value. That is the cost of the existing
immutable-after-Completed rule and it gives a per-value audit trail. Saves
are queued client-side so two quick edits cannot interleave.

### D6 — Values in the PDF view are overlays

The viewer already places DOM overlays by normalized bbox. Placeholder
overlays are added in the same render pass (`useExtractionHighlights` calls
`clearOverlays()`, so a second hook would be wiped). The text scales with
zoom through CSS container units — no JS on zoom events.

Regenerating the PDF and re-rendering PNG/DZI at 750 DPI on every keystroke
commit would take seconds to minutes per page and was rejected for the
time box; it is the natural follow-up for an "export filled PDF" feature.

### D7 — Fix in the lifecycle workflow (found by this feature)

`BadgerdocLifecycleWorkflow` gave every child workflow of one event the same
workflow ID (`random_postfix=True` is passed to `run_child_workflow`, which
ignores it). With one automatic workflow per event nobody noticed. Adding a
second one for `document/on_create/pdf` made Temporal reject the second
start: the lifecycle workflow failed, the first child was terminated and the
PDF got no renditions. Seen in the first end-to-end run, not in unit tests.

Fix: the registry entry ID is part of the child workflow ID. It is the
smallest change that removes the collision and it keeps "one run per event
per registry entry". The dead `random_postfix` flag was left alone because
the manual-trigger path passes it too and may rely on duplicate IDs being
rejected; that needs the owners' decision.

### D8 — No `x_fsize` in the hOCR

The first version stored the font size as `x_fsize`. The server validates
pages saved by the UI with `hocr-spec` in strict mode, which rejects
`x_fsize` unless the `ocrp_font` capability is declared, and the shared
`toHOCR` helper does not declare it. The HTML view derives relative font
size from the line box height instead, so the markup stays strict-valid and
`toHOCR` is untouched. `data-placeholder` passes strict validation; a Django
test pins that contract.

## Assumptions

1. PDFs are digital-born (text layer). Scans are a follow-up.
2. Same key ⇒ same value everywhere in the document.
3. A placeholder is a single token; it does not span lines.
4. "Helper" in the brief = the Agent tab and chat; "navigation" = page
   navigation and sync, task queue prev/next, hierarchy, tab URL state.
5. The user sees extractions created by the workflow token user (true for
   staff / `view_other_users_extractions`), same as for OCR extractions.
6. Autosave is acceptable for placeholder values although OCR edits use an
   explicit Accept; a single field has no meaningful "draft" state.

## Questions for the product owner

None of these blocked the work; the assumption used is in brackets.

1. Must the filled document be downloadable as a PDF? [No — overlay only.]
2. Should repeated placeholders be independent fields? [No — shared.]
3. Is there a placeholder catalogue (types, required, allowed values)?
   [No — free text.]
4. Should a placeholder edit move the task status or require Accept?
   [No — autosave, status untouched.]
5. Are scanned templates in scope? [No.]

## Known limitations

- Tables and multi-column pages are linearised line by line.
- A long value in the PDF overlay grows to the right and may cover the text
  that follows it on that line.
- Activity retry after a partial failure leaves a `Started` extraction
  behind; it is never returned (the UI asks for `Completed`).
- Existing documents are not back-filled; conversion runs on upload.

## Environment note (found while setting up)

`minio/minio:latest` could not be pulled from Docker Hub ("repository does
not exist"). Locally a compose override pointing at
`cgr.dev/chainguard/minio` was used; `docker-compose.yml` was left alone
because that change is unrelated to this feature and needs the team's call.
