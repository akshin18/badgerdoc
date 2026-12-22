import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { usePlaceholderValues } from './use-placeholder-values'

const { extractionsAdapter, toastError } = vi.hoisted(() => ({
  extractionsAdapter: {
    getLatestExtraction: vi.fn(),
    createExtraction: vi.fn(),
    createExtractionPage: vi.fn(),
    updateExtractionPage: vi.fn(),
    updateExtraction: vi.fn(),
  },
  toastError: vi.fn(),
}))

vi.mock('@/shared/api/adapters/factory', () => ({
  getApiAdapter: () => ({ extractions: extractionsAdapter }),
}))
vi.mock('sonner', () => ({ toast: { error: toastError } }))

const hocrPage = (name: string, date: string) => ({
  page_number: 1,
  content: `<div class='ocr_page' id='page_1' title='bbox 0 0 1000 1000'><div class='ocr_carea' id='block_1_1' title='bbox 100 100 900 120'><span class='ocr_line' id='line_1_1' title='bbox 100 100 900 120'><span class='ocrx_word' id='word_1_1' title='bbox 100 100 300 120' data-placeholder='client_name'>${name}</span> <span class='ocrx_word' id='word_1_2' title='bbox 310 100 500 120' data-placeholder='start_date'>${date}</span></span></div></div>`,
})

function wrapper({ children }: { children: ReactNode }) {
  // staleTime as in App.tsx: a save must not trust the cache.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 60_000 } },
  })
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

// The server state: every saved page replaces the latest one.
let latest = hocrPage('#client_name', '#start_date')

describe('usePlaceholderValues', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    latest = hocrPage('#client_name', '#start_date')
    extractionsAdapter.getLatestExtraction.mockImplementation(async () => [latest])
    extractionsAdapter.createExtraction.mockImplementation(async ({ tags }) => ({ id: 9, tags }))
    extractionsAdapter.updateExtractionPage.mockRejectedValue(new Error('no page yet'))
    extractionsAdapter.createExtractionPage.mockImplementation(async ({ content }) => {
      latest = { page_number: 1, content }
      return latest
    })
    extractionsAdapter.updateExtraction.mockImplementation(async ({ tags }) => ({ id: 9, tags }))
  })

  it('exposes pages and viewer overlays of the pdf-html extraction', async () => {
    const { result } = renderHook(() => usePlaceholderValues('42'), { wrapper })

    await waitFor(() => expect(result.current.pages).toHaveLength(1))
    expect(extractionsAdapter.getLatestExtraction).toHaveBeenCalledWith('42', 'pdf-html')
    expect(result.current.overlays[1].map((overlay) => overlay.id)).toEqual([
      'word_1_1',
      'word_1_2',
    ])
  })

  it('saves a value as a completed user-input extraction and refetches', async () => {
    const { result } = renderHook(() => usePlaceholderValues('42'), { wrapper })
    await waitFor(() => expect(result.current.pages).toHaveLength(1))

    await act(async () => {
      await result.current.saveValue('client_name', 'ACME Ltd')
    })

    expect(extractionsAdapter.createExtraction).toHaveBeenCalledWith({
      documentId: '42',
      status: 'Started',
      tags: ['pdf-html', 'user-input'],
    })
    expect(extractionsAdapter.createExtractionPage).toHaveBeenCalledWith(
      expect.objectContaining({
        extractionId: 9,
        pageNumber: 1,
        content: expect.stringContaining('data-placeholder="client_name">ACME Ltd</span>'),
      })
    )
    expect(extractionsAdapter.updateExtraction).toHaveBeenCalledWith(
      expect.objectContaining({ extractionId: 9, status: 'Completed' })
    )
    await waitFor(() => expect(result.current.overlays[1][0].text).toBe('ACME Ltd'))
    expect(result.current.savingKeys.size).toBe(0)
  })

  it('queues saves so the second one keeps the first value', async () => {
    const { result } = renderHook(() => usePlaceholderValues('42'), { wrapper })
    await waitFor(() => expect(result.current.pages).toHaveLength(1))

    await act(async () => {
      const first = result.current.saveValue('client_name', 'ACME Ltd')
      const second = result.current.saveValue('start_date', '2027-01-01')
      await Promise.all([first, second])
    })

    const lastSaved = extractionsAdapter.createExtractionPage.mock.calls.at(-1)?.[0].content
    expect(lastSaved).toContain('data-placeholder="client_name">ACME Ltd</span>')
    expect(lastSaved).toContain('data-placeholder="start_date">2027-01-01</span>')
  })

  it('keeps a value another session saved after this one loaded', async () => {
    const { result } = renderHook(() => usePlaceholderValues('42'), { wrapper })
    await waitFor(() => expect(result.current.pages).toHaveLength(1))
    latest = hocrPage('#client_name', '2027-01-01')

    await act(async () => {
      await result.current.saveValue('client_name', 'ACME Ltd')
    })

    expect(latest.content).toContain('data-placeholder="client_name">ACME Ltd</span>')
    expect(latest.content).toContain('data-placeholder="start_date">2027-01-01</span>')
  })

  it('reports a failed save and lets the next save run', async () => {
    const { result } = renderHook(() => usePlaceholderValues('42'), { wrapper })
    await waitFor(() => expect(result.current.pages).toHaveLength(1))
    extractionsAdapter.createExtraction.mockRejectedValueOnce(new Error('offline'))

    await act(async () => {
      await expect(result.current.saveValue('client_name', 'ACME Ltd')).rejects.toThrow('offline')
    })
    expect(toastError).toHaveBeenCalledWith('Failed to save #client_name')
    expect(result.current.savingKeys.size).toBe(0)

    await act(async () => {
      await result.current.saveValue('client_name', 'ACME Ltd')
    })
    expect(extractionsAdapter.updateExtraction).toHaveBeenCalledTimes(1)
  })

  it('does not create an extraction when the value did not change', async () => {
    const { result } = renderHook(() => usePlaceholderValues('42'), { wrapper })
    await waitFor(() => expect(result.current.pages).toHaveLength(1))

    await act(async () => {
      await result.current.saveValue('client_name', '   ')
    })

    expect(extractionsAdapter.createExtraction).not.toHaveBeenCalled()
  })
})
