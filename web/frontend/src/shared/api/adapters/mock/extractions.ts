import { delay } from 'msw'
import { ExtractionsAdapter } from '@/shared/api/adapters/types'
import {
  createExtractionMock,
  extractionMock,
  extractionPageMock,
  extractionPageMocksByNumber,
  pdfHtmlExtractionMock,
} from '@/mocks/data/extractions'
import { BadgerDocExtraction, BadgerDocExtractionPage } from '@/shared/api/badgerdoc'

const PDF_HTML_TAG = 'pdf-html'

// Placeholder pages saved in this session, so mock mode shows saved values.
const savedPdfHtmlPages = new Map<number, string>()

export const mockExtractionsAdapter: ExtractionsAdapter = {
  getLatestExtraction: async (
    _documentId: string,
    tags?: string
  ): Promise<BadgerDocExtractionPage[]> => {
    void delay(200)
    if (tags === PDF_HTML_TAG) {
      return pdfHtmlExtractionMock.map((page) => ({
        ...page,
        content: savedPdfHtmlPages.get(page.page_number) ?? page.content,
      }))
    }
    return extractionMock
  },
  createExtraction: async (): Promise<BadgerDocExtraction> => {
    void delay(200)
    return createExtractionMock
  },
  createExtractionPage: async (params): Promise<BadgerDocExtractionPage> => {
    void delay(200)
    if (params.content?.includes('data-placeholder')) {
      savedPdfHtmlPages.set(params.pageNumber, params.content)
    }
    return extractionPageMock
  },
  updateExtractionPage: async (params): Promise<BadgerDocExtractionPage> => {
    void delay(200)
    return {
      ...extractionPageMock,
      page_number: params.pageNumber,
      content:
        params.content ||
        extractionPageMocksByNumber[params.pageNumber] ||
        extractionPageMock.content,
    }
  },
  updateExtraction: async (): Promise<BadgerDocExtraction> => {
    void delay(200)
    return createExtractionMock
  },
}
