# Design 001 — In-place editing of PDF placeholders

How `spec.md` is met, why, what was assumed and what is open.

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

pdfplumber is already a dependency of `badgerdoc_convert`. It gives words
with character boxes, which placeholder positions need. The output is hOCR
because that is Badgerdoc's HTML extraction format
(`web/docs/docs/extraction_formats.md`).

| Rejected | Why |
|---|---|
| PyMuPDF `get_text("html")` | AGPL; the repository is Apache-2.0 |
| pdf2htmlEX | GPL binary, new image layer, positioned HTML with no bbox contract |
| pdf.js in the browser | Nothing server-side to store as an extraction |
| pdfminer `HTMLConverter` | Same engine as pdfplumber, no word boxes |

Cost: the HTML is a reading-order reconstruction, not a rendering. Bold,
italics, images and table structure are lost. The exact view is the page
image on the left; the two are shown together for that reason. An evaluator
who expected pdf2htmlEX-style output will disagree with this choice.

### D2 — A workflow in `badgerdoc_convert`, not an OCR engine

`BadgerdocOCRBase` works on PNG renditions and manual triggers. This
conversion needs the source PDF and should run on upload, like
`BadgerdocPNGConvertWorkflow`, so it is a second automatic
`document/on_create/pdf` registry entry on the same queue.

A failed conversion is logged and the workflow still completes. The
lifecycle workflow fails when any child fails, which terminates the PNG
conversion running next to it; the HTML view is optional, the page images
are not.

### D3 — The value is the text of the placeholder element

Markup and grammar: `web/docs/docs/extraction_formats.md`, section "PDF HTML
and placeholders". The value is the element text, not a side attribute or a
JSON map, so the extraction reads as the filled document for every other
consumer and the existing "latest page" endpoint versions it.

Font size is not stored. `x_fsize` is rejected by `hocr-spec` unless the
`ocrp_font` capability is declared, and the shared `toHOCR` helper does not
declare it; the HTML view derives relative size from the line box height.

The server runs `hocr-spec` only on XHTML content. Pages saved by the UI are
XHTML and are validated; pages written by the worker are HTML5, like those
of the OCR workers, and are not.

### D4 — A dedicated component, not the Tiptap editor

The brief asks for placeholders to be editable, not the whole text. Tiptap
would make everything editable and would need a schema extension to keep the
placeholder span; `AGENTS.md` lists the editor/highlight sync as risky.
`PdfHtmlTab` builds React elements from the parsed hOCR (no
`dangerouslySetInnerHTML`) and renders placeholders as inputs.

The tab comes from the `Tag` table like every extraction tab, so URL state
and tab navigation need no code. Its `order` is 0, which puts it first among
the extraction tabs; the default tab is still Agent.

### D5 — Saving reuses the manual-edit versioning

Blur or Enter → read the latest pages from the server → write the value into
every occurrence of the key → `acceptExtraction(changedPages)` from the
existing `useExtractionApi`. Saves of one session run one after another.

Costs, all from reusing the existing mechanism:

- One `Completed` extraction per save, holding only the pages that changed.
  The filled document is what the "latest page" endpoint assembles; no
  single extraction holds it.
- A save rewrites whole pages. Two sessions that save within the same moment
  can still overwrite each other on a page; the read before each save makes
  that window one request long.
- Each save logs one 400 on the server: `saveExtractionPages` tries PATCH
  before POST.

### D6 — Values in the PDF view are overlays

The viewer already places DOM overlays by normalized bbox. Value overlays
are added in the same pass as block highlights because that pass calls
`clearOverlays()`. Text size follows zoom through CSS container units.
Overlays ignore pointer events, so block highlights under them still get
clicks.

The PDF file and its download are unchanged. Regenerating the PDF and its
750 DPI renditions on every save was rejected for the time box.

### D7 — Fix in the lifecycle workflow (found by this feature)

`BadgerdocLifecycleWorkflow` gave every child workflow of one event the same
workflow ID (`random_postfix=True` is passed to `run_child_workflow`, which
ignores it). A second automatic workflow for `document/on_create/pdf` made
Temporal reject the second start: the lifecycle workflow failed, the first
child was terminated and the PDF got no renditions. Found in the first
end-to-end run.

Fix: the registry entry ID is part of the child workflow ID. The ignored
`random_postfix` flag was left alone; the manual-trigger path passes it too
and that needs the owners' decision.

## Assumptions and open questions

None of the questions blocked the work.

| Assumption used | Question for the product owner |
|---|---|
| Values are shown as an overlay; the PDF file is unchanged | Must the filled document be downloadable as a PDF? |
| Same key, same value everywhere in the document | Should repeated placeholders be independent fields? |
| Values are free text | Is there a placeholder catalogue (types, required, allowed values)? |
| Autosave; the task status is untouched | Should an edit require Accept or move the task status? |
| PDFs have a text layer | Are scanned templates in scope? |
| "Helper" in the brief is the Agent tab and chat | — |

## Known limitations

Recognition:

- A token broken across lines, or letter-spaced, is not recognized.
- Hex colours and labels such as `#fff` or `Apt #B` match the grammar.
- Keys are case-sensitive: `#Name` and `#name` are two placeholders.

HTML view:

- Tables and multi-column pages are read line by line across columns.
- Text that is not horizontal on the displayed page comes out in the wrong
  order.

Viewer:

- A long value grows to the right and can cover the text after it.

Inherited from existing code:

- Only the first 20 pages are loaded: the "latest pages" request sends no
  `page_size` and the server default is 20 (maximum 100). OCR tabs have the
  same limit.
- The worker creates the extraction as the API token's user. A user without
  `view_other_users_extractions` sees "No data available", as for OCR
  extractions.
- An activity retry after a partial failure leaves a `Started` extraction
  behind; the UI only reads `Completed` ones.

Existing documents are not back-filled; conversion runs on upload.
