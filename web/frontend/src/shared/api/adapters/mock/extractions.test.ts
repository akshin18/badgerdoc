import { expect, it } from 'vitest'
import { mockExtractionsAdapter } from './extractions'

it('returns a saved pdf-html page from the next read', async () => {
  const [page] = await mockExtractionsAdapter.getLatestExtraction('1', 'pdf-html')
  const content = page.content!.replace('>#client_name<', '>ACME Ltd<')
  expect(content).not.toBe(page.content)

  await mockExtractionsAdapter.updateExtractionPage({
    extractionId: 1,
    pageNumber: page.page_number,
    content,
  })

  const [saved] = await mockExtractionsAdapter.getLatestExtraction('1', 'pdf-html')
  expect(saved.content).toBe(content)
})
