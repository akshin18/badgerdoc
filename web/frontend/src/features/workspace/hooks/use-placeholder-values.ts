import { useCallback, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { getApiAdapter } from '@/shared/api/adapters/factory'
import { extractionPagesKeys, useBadgerDocExtractionPages } from '@/shared/api/hooks'
import { useExtractionApi } from '@/features/workspace/hooks/extraction-api'
import {
  PDF_HTML_TAG,
  applyPlaceholderValue,
  getPlaceholderOverlays,
} from '@/features/workspace/helpers/placeholders'

/**
 * PDF HTML extraction of a document: its pages, the placeholder overlays for
 * the viewer and a save function that stores one value as a new `user-input`
 * extraction (the same versioning manual OCR edits use).
 */
export function usePlaceholderValues(documentId: string) {
  const queryClient = useQueryClient()
  const { data: pages, isLoading } = useBadgerDocExtractionPages(documentId, PDF_HTML_TAG)
  const { acceptExtraction } = useExtractionApi({ documentId, activeTag: PDF_HTML_TAG })
  const [savingKeys, setSavingKeys] = useState<ReadonlySet<string>>(new Set())
  // Saves run one after another: each one must start from the pages the
  // previous one produced, and they share one in-progress extraction.
  const queueRef = useRef<Promise<unknown>>(Promise.resolve())

  const saveValue = useCallback(
    (key: string, value: string) => {
      setSavingKeys((prev) => new Set(prev).add(key))

      const save = async () => {
        // A save rewrites whole pages, so it starts from the server's pages,
        // not the cache: another session may have saved a value since.
        const latest = await queryClient.fetchQuery({
          queryKey: extractionPagesKeys.documentWithTags(documentId, PDF_HTML_TAG),
          queryFn: () => getApiAdapter().extractions.getLatestExtraction(documentId, PDF_HTML_TAG),
          staleTime: 0,
        })
        await acceptExtraction(applyPlaceholderValue(latest, key, value))
      }

      const result = queueRef.current.then(save)
      queueRef.current = result.catch(() => undefined)

      return result
        .catch((error: unknown) => {
          toast.error(`Failed to save #${key}`)
          throw error
        })
        .finally(() => {
          setSavingKeys((prev) => {
            const next = new Set(prev)
            next.delete(key)
            return next
          })
        })
    },
    [acceptExtraction, documentId, queryClient]
  )

  const overlays = useMemo(() => getPlaceholderOverlays(pages), [pages])

  return { pages, isLoading, saveValue, savingKeys, overlays }
}
