import type { BadgerDocExtractionPage } from '@/shared/api/badgerdoc'
import type { ValueOverlayBox } from '@/components/collection-viewer/highlight-utils'
import { getPageTitle, toHOCR } from '@/features/workspace/helpers/extraction-utils'

/** Tag of the extraction produced by BadgerdocPDFHTMLConvertWorkflow. */
export const PDF_HTML_TAG = 'pdf-html'

const PLACEHOLDER_ATTRIBUTE = 'data-placeholder'

interface TextPart {
  type: 'text'
  text: string
}

interface PlaceholderPart {
  type: 'placeholder'
  id: string
  key: string
  /** Saved value; empty string while the placeholder is unfilled. */
  value: string
}

interface PdfHtmlLine {
  id: string
  /** Line box height in hOCR units; a proxy for the font size. */
  height: number
  parts: Array<TextPart | PlaceholderPart>
}

function parse(content?: string) {
  return new DOMParser().parseFromString(content || '', 'text/html')
}

function readBBox(element: Element) {
  const match = (element.getAttribute('title') || '').match(/bbox (\d+) (\d+) (\d+) (\d+)/)
  if (!match) return null
  const [x1, y1, x2, y2] = match.slice(1).map(Number)
  return { x1, y1, x2, y2 }
}

/** An unfilled placeholder still shows its own token, e.g. "#name". */
function readValue(element: Element) {
  const text = (element.textContent || '').trim()
  return text === `#${element.getAttribute(PLACEHOLDER_ATTRIBUTE)}` ? '' : text
}

function readParts(line: Element) {
  const parts: PdfHtmlLine['parts'] = []
  const pushText = (text: string) => {
    if (!text) return
    const last = parts[parts.length - 1]
    if (last?.type === 'text') last.text += text
    else parts.push({ type: 'text', text })
  }

  line.childNodes.forEach((node) => {
    const key = node instanceof Element ? node.getAttribute(PLACEHOLDER_ATTRIBUTE) : null
    if (node instanceof Element && key) {
      parts.push({ type: 'placeholder', id: node.id, key, value: readValue(node) })
    } else {
      pushText((node.textContent || '').replace(/\s+/g, ' '))
    }
  })

  return parts
}

/** hOCR pages → blocks, lines and parts the HTML view can render. */
export function parsePdfHtmlPages(pages: BadgerDocExtractionPage[] = []) {
  return pages.map((page) => ({
    pageNumber: page.page_number,
    blocks: Array.from(parse(page.content).querySelectorAll('.ocr_carea')).map((block) => ({
      id: block.id,
      lines: Array.from(block.querySelectorAll('.ocr_line')).map((line): PdfHtmlLine => {
        const bbox = readBBox(line)
        return { id: line.id, height: bbox ? bbox.y2 - bbox.y1 : 0, parts: readParts(line) }
      }),
    })),
  }))
}

/** Placeholder boxes per page, normalized to the page like block highlights. */
export function getPlaceholderOverlays(
  pages: BadgerDocExtractionPage[] = []
): Record<number, ValueOverlayBox[]> {
  const overlays: Record<number, ValueOverlayBox[]> = {}

  for (const page of pages) {
    const boxes: ValueOverlayBox[] = []
    parse(page.content)
      .querySelectorAll(`[${PLACEHOLDER_ATTRIBUTE}]`)
      .forEach((element) => {
        const bbox = readBBox(element)
        if (!bbox) return
        boxes.push({
          id: element.id,
          page: page.page_number,
          x: bbox.x1 / 1000,
          y: bbox.y1 / 1000,
          width: (bbox.x2 - bbox.x1) / 1000,
          height: (bbox.y2 - bbox.y1) / 1000,
          text: readValue(element),
        })
      })
    if (boxes.length) overlays[page.page_number] = boxes
  }

  return overlays
}

/**
 * Write a value into every occurrence of a placeholder.
 * Returns only the pages that changed, as hOCR ready to be saved.
 * An empty value restores the unfilled "#key" token.
 */
export function applyPlaceholderValue(
  pages: BadgerDocExtractionPage[],
  key: string,
  value: string
): Array<{ page: number; hocr: string }> {
  const text = value.trim() || `#${key}`
  const payload: Array<{ page: number; hocr: string }> = []

  for (const page of pages) {
    const doc = parse(page.content)
    let changed = false
    doc.querySelectorAll(`[${PLACEHOLDER_ATTRIBUTE}]`).forEach((element) => {
      if (element.getAttribute(PLACEHOLDER_ATTRIBUTE) !== key) return
      if ((element.textContent || '').trim() === text) return
      element.textContent = text
      changed = true
    })
    if (!changed) continue

    payload.push({
      page: page.page_number,
      hocr: toHOCR({
        tag: PDF_HTML_TAG,
        page: page.page_number,
        pageTitle: getPageTitle(pages, page.page_number),
        htmlContent: doc.querySelector('.ocr_page')?.innerHTML ?? doc.body.innerHTML,
      }),
    })
  }

  return payload
}
