# Spec 001 — In-place editing of PDF placeholders

Status: implemented; see `tasks.md` for what was and was not verified.
Source: take-home assignment brief, 5-hour time box.

## Problem

A reviewer opens a PDF in the workspace and sees it only as an image
(PNG/DZI in OpenSeadragon). Template-like PDFs contain placeholders written
as `#some_text`. There is no way to fill them in without leaving Badgerdoc.

## Goal

Render the PDF as HTML next to the existing viewer, make every recognized
placeholder editable in that HTML, persist each value in an extraction, and
show the saved values on top of the PDF page image.

## User stories and acceptance criteria

### US1 — See the PDF as HTML

- AC1.1 Uploading a PDF with a text layer produces, without user action, an
  extraction tagged `pdf-html` with one hOCR page per PDF page.
- AC1.2 The workspace shows a `PDF HTML` tab; the DZI/PNG viewer stays on the
  left, the HTML view is on the right (both visible at once).
- AC1.3 The HTML keeps reading order, line breaks, block separation and
  relative font size. It does not have to be pixel-identical to the PDF.
- AC1.4 A PDF without a text layer produces no `pdf-html` extraction; the tab
  shows the standard "No data available" state.

### US2 — Edit placeholders in place

- AC2.1 Every token matching `#name` (grammar below) is rendered as an input
  inside the text flow; all other text is read-only.
- AC2.2 A placeholder that occurs several times has one shared value; editing
  one occurrence updates all of them.
- AC2.3 Trailing punctuation (`#name,`) is not part of the placeholder.

### US3 — Save each value to the extraction

- AC3.1 Leaving the input (blur) or pressing Enter saves that value. No
  separate Save/Accept step.
- AC3.2 The value is stored in `ExtractionPage.content` (hOCR) of a new
  `Completed` extraction tagged `pdf-html` + `user-input`, i.e. the same
  versioning the workspace already uses for manual edits.
- AC3.3 After a reload the saved values are shown in the inputs.
- AC3.4 Clearing an input restores the unfilled placeholder.
- AC3.5 A failed save is reported to the user and the input keeps its text.

### US4 — See saved values in the PDF view

- AC4.1 Each saved value is drawn over the page image at the placeholder's
  position, covering the `#name` token, and follows zoom and pan.
- AC4.2 Unfilled placeholders are outlined so they can be found on the page.
- AC4.3 Values are visible on every workspace tab, not only `PDF HTML`.
- AC4.4 Clicking a placeholder in the PDF view opens the `PDF HTML` tab and
  focuses that input.

### US5 — Nothing else breaks

- AC5.1 OCR extraction tabs, the Tiptap editor, save/accept/revert, block
  highlights and edit mode behave as before.
- AC5.2 Agent tab and chat ("helper") behave as before.
- AC5.3 Page navigation, viewer/page sync, task queue prev/next, document
  hierarchy and URL `?tag=` behave as before; `PDF HTML` participates in them.

## Placeholder grammar

`#` followed by `[A-Za-z_][A-Za-z0-9_]*`, where the character before `#` is
not a word character or another `#`.

| Text | Result |
|---|---|
| `#client_name` | placeholder `client_name` |
| `Dear #name,` | placeholder `name`, the comma stays text |
| `C#`, `a#b`, `##x` | not a placeholder |
| `#123`, `# name` | not a placeholder |

## Out of scope

- Writing values back into the PDF file (regenerated/downloadable PDF).
- Scanned PDFs (placeholders recognized from OCR output).
- Tables, images and multi-column layout fidelity in the HTML view.
- Placeholder types, validation rules, required fields.
- Per-user permissions beyond what extractions already enforce.
