import { describe, expect, it } from 'vitest'
import { applyPlaceholderValue, getPlaceholderOverlays, parsePdfHtmlPages } from './placeholders'

const page = (pageNumber: number, body: string) => ({
  page_number: pageNumber,
  content: `<!DOCTYPE html><html><body><div class='ocr_page' id='page_${pageNumber}' title='bbox 0 0 1000 1000; ppageno ${pageNumber - 1}'>${body}</div></body></html>`,
})

const PAGES = [
  page(
    1,
    `<div class='ocr_carea' id='block_1_1' title='bbox 100 100 900 140'><p class='ocr_par' id='par_1_1' title='bbox 100 100 900 140'>
<span class='ocr_line' id='line_1_1' title='bbox 100 100 900 120'><span class='ocrx_word' id='word_1_1' title='bbox 100 100 160 120'>Dear</span> <span class='ocrx_word' id='word_1_2' title='bbox 170 100 370 120' data-placeholder='client_name'>#client_name</span><span class='ocrx_word' id='word_1_3' title='bbox 370 100 380 120'>,</span> <span class='ocrx_word' id='word_1_4' title='bbox 390 100 500 120'>hello</span></span>
<span class='ocr_line' id='line_1_2' title='bbox 100 124 900 140'><span class='ocrx_word' id='word_1_5' title='bbox 100 124 300 140' data-placeholder='start_date'>2026-01-01</span></span>
</p></div>`
  ),
  page(
    2,
    `<div class='ocr_carea' id='block_2_1' title='bbox 100 100 900 120'><p class='ocr_par' id='par_2_1' title='bbox 100 100 900 120'><span class='ocr_line' id='line_2_1' title='bbox 100 100 900 120'><span class='ocrx_word' id='word_2_1' title='bbox 100 100 300 120' data-placeholder='client_name'>#client_name</span></span></p></div>`
  ),
]

describe('parsePdfHtmlPages', () => {
  it('turns lines into text and placeholder parts', () => {
    const [first] = parsePdfHtmlPages(PAGES)

    expect(first.pageNumber).toBe(1)
    expect(first.blocks).toHaveLength(1)
    expect(first.blocks[0].lines.map((line) => line.height)).toEqual([20, 16])
    expect(first.blocks[0].lines[0].parts).toEqual([
      { type: 'text', text: 'Dear ' },
      { type: 'placeholder', id: 'word_1_2', key: 'client_name', value: '' },
      { type: 'text', text: ', hello' },
    ])
  })

  it('reads a saved value and treats "#key" as unfilled', () => {
    const parts = parsePdfHtmlPages(PAGES)[0].blocks[0].lines[1].parts

    expect(parts).toEqual([
      { type: 'placeholder', id: 'word_1_5', key: 'start_date', value: '2026-01-01' },
    ])
  })

  it('shows blocks that have no line markup', () => {
    const [parsed] = parsePdfHtmlPages([
      page(1, `<div class='ocr_carea' id='block_1_1' title='bbox 1 1 9 9'>Plain text</div>`),
    ])

    expect(parsed.blocks[0].lines[0].parts).toEqual([{ type: 'text', text: 'Plain text' }])
  })
})

describe('getPlaceholderOverlays', () => {
  it('returns normalized boxes with the saved text', () => {
    const overlays = getPlaceholderOverlays(PAGES)

    expect(overlays[1]).toEqual([
      {
        id: 'word_1_2',
        page: 1,
        x: 0.17,
        y: 0.1,
        width: 0.2,
        height: 0.02,
        key: 'client_name',
        text: '',
        label: '#client_name',
      },
      expect.objectContaining({ id: 'word_1_5', key: 'start_date', text: '2026-01-01' }),
    ])
    expect(overlays[2]).toHaveLength(1)
  })
})

describe('applyPlaceholderValue', () => {
  it('writes the value into every occurrence and returns changed pages as hOCR', () => {
    const payload = applyPlaceholderValue(PAGES, 'client_name', '  ACME <Ltd>  ')

    expect(payload.map((item) => item.page)).toEqual([1, 2])
    expect(payload[0].hocr).toContain('<meta name="ocr-system" content="pdf-html"/>')
    expect(payload[0].hocr).toContain('title="bbox 0 0 1000 1000; ppageno 0"')
    expect(payload[0].hocr).toContain('data-placeholder="client_name">ACME &lt;Ltd&gt;</span>')
    // the rest of the page is untouched
    expect(payload[0].hocr).toContain('data-placeholder="start_date">2026-01-01</span>')
  })

  it('round-trips: the saved page parses back to the new value', () => {
    const [saved] = applyPlaceholderValue(PAGES, 'client_name', 'ACME')
    const reparsed = parsePdfHtmlPages([{ page_number: 1, content: saved.hocr }])

    expect(reparsed[0].blocks[0].lines[0].parts[1]).toMatchObject({
      key: 'client_name',
      value: 'ACME',
    })
  })

  it('only returns pages that changed', () => {
    expect(applyPlaceholderValue(PAGES, 'start_date', '2026-02-02').map((p) => p.page)).toEqual([1])
    expect(applyPlaceholderValue(PAGES, 'start_date', '2026-01-01')).toEqual([])
    expect(applyPlaceholderValue(PAGES, 'missing', 'x')).toEqual([])
  })

  it('restores the token when the value is cleared', () => {
    const [saved] = applyPlaceholderValue(PAGES, 'start_date', '   ')

    expect(saved.hocr).toContain('data-placeholder="start_date">#start_date</span>')
  })
})
