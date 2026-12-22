import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { PdfHtmlTab } from './pdf-html-tab'

const page = (pageNumber: number, body: string) => ({
  page_number: pageNumber,
  content: `<div class='ocr_page' id='page_${pageNumber}' title='bbox 0 0 1000 1000'>${body}</div>`,
})

const PAGES = [
  page(
    1,
    `<div class='ocr_carea' id='block_1_1' title='bbox 100 100 900 120'><span class='ocr_line' id='line_1_1' title='bbox 100 100 900 120'><span class='ocrx_word' id='word_1_1' title='bbox 100 100 160 120'>Dear</span> <span class='ocrx_word' id='word_1_2' title='bbox 170 100 370 120' data-placeholder='client_name'>#client_name</span><span class='ocrx_word' id='word_1_3' title='bbox 370 100 380 120'>,</span></span></div>`
  ),
  page(
    2,
    `<div class='ocr_carea' id='block_2_1' title='bbox 100 100 900 120'><span class='ocr_line' id='line_2_1' title='bbox 100 100 900 120'><span class='ocrx_word' id='word_2_1' title='bbox 100 100 300 120' data-placeholder='client_name'>#client_name</span> <span class='ocrx_word' id='word_2_2' title='bbox 310 100 500 120' data-placeholder='start_date'>2027-01-01</span></span></div>`
  ),
]

function renderTab(props: Partial<Parameters<typeof PdfHtmlTab>[0]> = {}) {
  const onSaveValue = vi.fn().mockResolvedValue(undefined)
  const onPageNavigate = vi.fn()
  const view = render(
    <PdfHtmlTab
      isLoading={false}
      pages={PAGES}
      currentPage={1}
      onPageNavigate={onPageNavigate}
      onSaveValue={onSaveValue}
      savingKeys={new Set()}
      {...props}
    />
  )
  return { ...view, onSaveValue, onPageNavigate }
}

// happy-dom has no layout, so it does not implement scrollIntoView.
Element.prototype.scrollIntoView = vi.fn()

const inputs = (key: string) => screen.getAllByLabelText(`Placeholder ${key}`) as HTMLInputElement[]

describe('PdfHtmlTab', () => {
  it('renders text read-only and every placeholder as an input', () => {
    renderTab()

    expect(screen.getByText('Dear')).toBeInTheDocument()
    expect(screen.getAllByRole('textbox')).toHaveLength(3)
    expect(inputs('client_name').map((input) => input.value)).toEqual(['', ''])
    expect(inputs('client_name')[0].placeholder).toBe('#client_name')
    expect(inputs('start_date')[0].value).toBe('2027-01-01')
    expect(screen.getByText('1 of 2 placeholders filled')).toBeInTheDocument()
  })

  it('mirrors typing across occurrences and saves on blur', async () => {
    const { onSaveValue } = renderTab()

    fireEvent.change(inputs('client_name')[0], { target: { value: 'ACME Ltd' } })
    expect(inputs('client_name')[1].value).toBe('ACME Ltd')
    expect(onSaveValue).not.toHaveBeenCalled()

    await act(async () => {
      fireEvent.blur(inputs('client_name')[0])
    })
    expect(onSaveValue).toHaveBeenCalledExactlyOnceWith('client_name', 'ACME Ltd')
  })

  it('saves on Enter', async () => {
    const { onSaveValue } = renderTab()
    const input = inputs('start_date')[0]

    input.focus()
    fireEvent.change(input, { target: { value: '2027-02-02' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })

    expect(onSaveValue).toHaveBeenCalledExactlyOnceWith('start_date', '2027-02-02')
  })

  it('does not save a value typed back to what is saved', () => {
    const { onSaveValue } = renderTab()
    const input = inputs('start_date')[0]

    fireEvent.change(input, { target: { value: 'typo' } })
    fireEvent.change(input, { target: { value: '2027-01-01' } })
    fireEvent.blur(input)

    expect(onSaveValue).not.toHaveBeenCalled()
  })

  it('saves a value typed back while the previous save is still running', async () => {
    // "ACME" is on its way to the server; clearing the field must follow it.
    const { onSaveValue } = renderTab({ savingKeys: new Set(['client_name']) })
    const input = inputs('client_name')[0]

    fireEvent.change(input, { target: { value: 'ACME' } })
    fireEvent.change(input, { target: { value: '' } })
    await act(async () => {
      fireEvent.blur(input)
    })

    expect(onSaveValue).toHaveBeenCalledExactlyOnceWith('client_name', '')
  })

  it('keeps the typed text when saving fails', async () => {
    const onSaveValue = vi.fn().mockRejectedValue(new Error('boom'))
    renderTab({ onSaveValue })

    fireEvent.change(inputs('client_name')[0], { target: { value: 'ACME Ltd' } })
    await act(async () => {
      fireEvent.blur(inputs('client_name')[0])
    })

    expect(inputs('client_name')[0].value).toBe('ACME Ltd')
  })

  it('moves the viewer to the page of the focused placeholder', () => {
    const { onPageNavigate } = renderTab()

    fireEvent.focus(inputs('start_date')[0])
    expect(onPageNavigate).toHaveBeenLastCalledWith(2)

    fireEvent.click(screen.getByRole('button', { name: 'Page 1' }))
    expect(onPageNavigate).toHaveBeenLastCalledWith(1)
  })

  it('shows the empty state when there is no HTML extraction', () => {
    renderTab({ pages: [] })

    expect(screen.getByText('No data available')).toBeInTheDocument()
  })
})
