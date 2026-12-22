# badgerdoc-convert

Temporal worker that converts uploaded documents. Task queue:
`badgerdoc_convert`. All three workflows start automatically from
`WorkflowRegistry` entries (`web/badgerdoc/fixtures/workflowregistry.json`).

| Workflow | Starts on | Result |
|---|---|---|
| `BadgerdocPNGConvertWorkflow` | a PDF is uploaded | one PNG rendition per page |
| `BadgerdocDZIConvertWorkflow` | a PNG rendition is created | DZI tiles for the viewer |
| `BadgerdocPDFHTMLConvertWorkflow` | a PDF is uploaded | the PDF text layer as hOCR, in an extraction tagged `pdf-html` |

Renditions and DZI: `web/docs/docs/renditions_and_dzi.md`.
PDF HTML and `#placeholder` markup: `web/docs/docs/extraction_formats.md`.

## Tests

```bash
uv run pytest
```
