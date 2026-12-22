# Extraction formats

Currently extraction pages expect to receive either:
- HTML - for general text structure description, to still support general text that is not tied to OCR.
- hOCR - for location-aware text description.

## hOCR
In order to support both TipTap and not reinvent the protocol for storing both location and style of both text and image elements hOCR format is used. See the latest specification at [hOCR - OCR Workflow and Output embedded in HTML](https://kba.github.io/hocr-spec/1.2/).

### Assumptions

Positioning - we will still use int-based coordinates for bbox, but `bbox ...` coordinates will be in range `[0, 1000]`.

Layout definition:
- `ocr_carea` will be the root "block" definition.
- Required capabilities: `ocr_photo`, `ocr_page`, `ocr_carea`, `ocr_par`, `ocr_line`, `ocrx_word`. [See documentation](https://kba.github.io/hocr-spec/1.2/#definition-capability).

ID assumptions:
- Each page has ID `page_<page number>`, such as `<div class="ocr_page" id="page_1" title="bbox 0 0 1190 1683; ppageno 0; scan_res 144 144">`, note `ppageno` is using 0-based indexing, compared to the IDs.
- Each element of hOCR page has ID in format `<tag name>_<page number>_<tag index>` for example for page number 4, 5th block we will have `block_4_5`

## PDF HTML and placeholders

When a PDF with a text layer is uploaded, `BadgerdocPDFHTMLConvertWorkflow`
(package `badgerdoc_convert`) stores its text as hOCR in an extraction tagged
`pdf-html`, one extraction page per PDF page. The workspace shows it in the
`PDF HTML` tab next to the page image.

A placeholder is a token `#name` in the document text: `#` followed by
`[A-Za-z_][A-Za-z0-9_]*`. The character before `#` is not a word character
or another `#`, and the character after the name is not a word character
(`C#`, `a#b`, `##x`, `#123` and `#naïve` are not placeholders). It is stored
as a word that carries its key:

```html
<span class='ocrx_word' id='word_1_7' title='bbox 120 88 260 101'
      data-placeholder='client_name'>#client_name</span>
```

- `data-placeholder` is the key. The element text is the current value.
- A placeholder is unfilled while its text equals `#<key>`.
- All occurrences of one key share one value.
- The bbox covers the token only, without adjacent punctuation.

Editing a placeholder in the `PDF HTML` tab saves the changed pages as a new
`Completed` extraction tagged `pdf-html` and `user-input`. The
[latest extraction pages endpoint](/swagger/#/Document/document_extraction-page_latest_list)
with `tags=pdf-html` then returns the newest content of every page, and the
viewer draws each saved value over the page image at the placeholder's bbox.
The bbox is relative to the page's crop box, which is what the page image
shows.

PDFs without a text layer get no `pdf-html` extraction.
