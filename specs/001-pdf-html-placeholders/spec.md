# Spec 001 — In-place editing of PDF placeholders

Source: take-home assignment brief, 5-hour time box.
Design and open questions: `design.md`. What was verified: `tasks.md`.

## Goal

Render the PDF as HTML next to the existing viewer, make every recognized
placeholder editable in that HTML, save each value to an extraction, and
show the saved values in the PDF view.

## Acceptance criteria

Criteria marked *(added)* are not in the brief; they are my reading of what
the feature needs to be usable.

### US1 — See the PDF as HTML

- AC1.1 Uploading a PDF with a text layer produces, without user action, an
  extraction tagged `pdf-html` with one hOCR page per PDF page.
- AC1.2 The workspace shows a `PDF HTML` tab; the DZI/PNG viewer stays on the
  left, the HTML view is on the right, both visible at once.
- AC1.3 For single-column text the HTML keeps reading order, line breaks,
  block separation and relative font size. It is not a pixel copy.
- AC1.4 A PDF without a text layer produces no `pdf-html` extraction; the tab
  shows "No data available".

### US2 — Edit placeholders in place

- AC2.1 Every token matching the grammar below is an input inside the text
  flow; all other text is read-only.
- AC2.2 *(added)* A placeholder that occurs several times has one value;
  editing one occurrence updates all of them.
- AC2.3 Punctuation next to a token (`#name,`) is not part of it.

### US3 — Save each value to the extraction

- AC3.1 Leaving the input or pressing Enter saves that value; there is no
  separate Save step.
- AC3.2 The value is stored in `ExtractionPage.content` of a new `Completed`
  extraction tagged `pdf-html` and `user-input`: the versioning the
  workspace already uses for manual edits.
- AC3.3 After a reload the saved values are shown in the inputs.
- AC3.4 *(added)* Clearing an input restores the unfilled placeholder.
- AC3.5 *(added)* A failed save is reported and the input keeps its text.

### US4 — See saved values in the PDF view

- AC4.1 Each saved value is drawn over the page image at the placeholder's
  position, covering the `#name` token, and follows zoom and pan.
- AC4.2 *(added)* Unfilled placeholders are outlined on the page.
- AC4.3 *(added)* Values are visible on every workspace tab.

### US5 — Nothing else breaks

- AC5.1 OCR extraction tabs, the editor, save/accept/revert, block
  highlights and edit mode behave as before.
- AC5.2 The Agent tab and chat ("helper") behave as before.
- AC5.3 Page navigation, viewer/page sync, task queue prev/next, document
  hierarchy and URL `?tag=` behave as before.

## Placeholder grammar

`#` followed by `[A-Za-z_][A-Za-z0-9_]*`. The character before `#` is not a
word character or another `#`; the character after the name is not a word
character.

| Text | Result |
|---|---|
| `#client_name` | placeholder `client_name` |
| `Dear #name,` | placeholder `name`; the comma stays text |
| `C#`, `a#b`, `##x`, `#123`, `# name`, `#naïve` | not a placeholder |
| `#fff`, `Apt #B` | placeholder: the grammar cannot tell these apart |

## Out of scope

- Writing values into the PDF file (a downloadable filled PDF).
- Scanned PDFs.
- Tables, images and multi-column layout in the HTML view.
- Placeholder types, validation, required fields.
