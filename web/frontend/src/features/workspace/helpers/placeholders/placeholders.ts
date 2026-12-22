import type { BadgerDocExtractionPage } from '@/shared/api/badgerdoc'
import type { OverlayBox } from '@/shared/api/badgerdoc/types'
import { getPageTitle, toHOCR } from '@/features/workspace/helpers/extraction-utils'

/** Tag of the extraction produced by BadgerdocPDFHTMLConvertWorkflow. */
export const PDF_HTML_TAG = 'pdf-html'

const PLACEHOLDER_ATTRIBUTE = 'data-placeholder'

export interface TextPart {
  type: 'text'
  text: string
}

export interface PlaceholderPart {
  type: 'placeholder'
  id: string
  key: string
  /** Saved value; empty string while the placeholder is unfilled. */
  value: string
}

export interface PdfHtmlLine {
  id: string
  /** Line box height in hOCR units; a proxy for the font size. */
  height: number
  parts: Array<TextPart | PlaceholderPart>
}

export interface PdfHtmlBlock {
  id: string
  lines: PdfHtmlLine[]
}

export interface PdfHtmlPage {
  pageNumber: number
  blocks: PdfHtmlBlock[]
}

export interface PlaceholderOverlay extends OverlayBox {
  key: string
  /** Text drawn over the page; empty while unfilled. */
  text: string
  label: string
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

  line.childNodes.forEach((node, index) => {
    const key = node instanceof Element ? node.getAttribute(PLACEHOLDER_ATTRIBUTE) : null
    if (node instanceof Element && key) {
      parts.push({
        type: 'placeholder',
        id: node.id || `${line.id}_${index}`,
        key,
        value: readValue(node),
      })
    } else {
      pushText((node.textContent || '').replace(/\s+/g, ' '))
    }
  })

  return parts
}

/** hOCR pages → blocks, lines and parts the HTML view can render. */
export function parsePdfHtmlPages(pages: BadgerDocExtractionPage[] = []): PdfHtmlPage[] {
  return pages.map((page) => {
    const doc = parse(page.content)
    const blocks = Array.from(doc.querySelectorAll('.ocr_carea')).map((block, blockIndex) => {
      const lineElements = Array.from(block.querySelectorAll('.ocr_line'))
      // A block without line markup is still shown, as a single line.
      const sources = lineElements.length ? lineElements : [block]
      return {
        id: block.id || `block_${page.page_number}_${blockIndex + 1}`,
        lines: sources.map((line, lineIndex) => {
          const bbox = readBBox(line)
          return {
            id: line === block ? `${block.id}_line` : line.id || `${block.id}_${lineIndex}`,
            height: lineElements.length && bbox ? bbox.y2 - bbox.y1 : 0,
            parts: readParts(line),
          }
        }),
      }
    })

    return { pageNumber: page.page_number, blocks }
  })
}

/** Placeholder boxes per page, normalized to the page like block highlights. */
export function getPlaceholderOverlays(
  pages: BadgerDocExtractionPage[] = []
): Record<number, PlaceholderOverlay[]> {
  const overlays: Record<number, PlaceholderOverlay[]> = {}

  for (const page of pages) {
    const boxes: PlaceholderOverlay[] = []
    parse(page.content)
      .querySelectorAll(`[${PLACEHOLDER_ATTRIBUTE}]`)
      .forEach((element, index) => {
        const bbox = readBBox(element)
        const key = element.getAttribute(PLACEHOLDER_ATTRIBUTE)
        if (!bbox || !key) return
        boxes.push({
          id: element.id || `placeholder_${page.page_number}_${index}`,
          page: page.page_number,
          x: bbox.x1 / 1000,
          y: bbox.y1 / 1000,
          width: (bbox.x2 - bbox.x1) / 1000,
          height: (bbox.y2 - bbox.y1) / 1000,
          key,
          text: readValue(element),
          label: `#${key}`,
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
