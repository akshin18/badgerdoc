import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FileText, Loader2 } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/helpers/utils'
import type { BadgerDocExtractionPage } from '@/shared/api/badgerdoc'
import { parsePdfHtmlPages } from '@/features/workspace/helpers/placeholders'

export interface PlaceholderFocusRequest {
  key: string
  page: number
  /** Changes on every request so the same placeholder can be focused twice. */
  nonce: number
}

interface PdfHtmlTabProps {
  isLoading: boolean
  pages?: BadgerDocExtractionPage[]
  currentPage: number
  onPageNavigate: (page: number) => void
  onSaveValue: (key: string, value: string) => Promise<unknown>
  savingKeys: ReadonlySet<string>
  focusRequest?: PlaceholderFocusRequest | null
}

const MIN_FONT_SCALE = 0.85
const MAX_FONT_SCALE = 2

function median(values: number[]) {
  const sorted = values.filter((value) => value > 0).sort((a, b) => a - b)
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0
}

/**
 * HTML rendering of a PDF (extraction tagged `pdf-html`). The text is
 * read-only; every `#placeholder` is an input that saves on blur or Enter.
 */
export function PdfHtmlTab({
  isLoading,
  pages,
  currentPage,
  onPageNavigate,
  onSaveValue,
  savingKeys,
  focusRequest,
}: PdfHtmlTabProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const cancelledKeyRef = useRef<string | null>(null)
  const handledFocusNonceRef = useRef<number | null>(null)
  // Text typed but not saved yet, shared by all occurrences of a key.
  const [drafts, setDrafts] = useState<Record<string, string>>({})

  const parsedPages = useMemo(() => parsePdfHtmlPages(pages), [pages])

  const { savedValues, bodyLineHeight } = useMemo(() => {
    const values: Record<string, string> = {}
    const heights: number[] = []
    for (const page of parsedPages) {
      for (const block of page.blocks) {
        for (const line of block.lines) {
          heights.push(line.height)
          for (const part of line.parts) {
            if (part.type === 'placeholder') values[part.key] = values[part.key] || part.value
          }
        }
      }
    }
    return { savedValues: values, bodyLineHeight: median(heights) }
  }, [parsedPages])

  const keys = Object.keys(savedValues)
  const filledCount = keys.filter((key) => savedValues[key]).length

  const discardDraft = useCallback((key: string, expected?: string) => {
    setDrafts((prev) => {
      if (!(key in prev) || (expected !== undefined && prev[key] !== expected)) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
  }, [])

  const commit = useCallback(
    (key: string) => {
      const draft = drafts[key]
      if (cancelledKeyRef.current === key) {
        cancelledKeyRef.current = null
        discardDraft(key)
        return
      }
      if (draft === undefined) return
      if (draft.trim() === (savedValues[key] ?? '')) {
        discardDraft(key)
        return
      }
      // On failure the draft stays so the user does not lose the text.
      onSaveValue(key, draft).then(
        () => discardDraft(key, draft),
        () => undefined
      )
    },
    [discardDraft, drafts, onSaveValue, savedValues]
  )

  useEffect(
    function followViewerPage() {
      const container = scrollRef.current
      const section = container?.querySelector<HTMLElement>(`[data-page="${currentPage}"]`)
      if (!container || !section) return

      const view = container.getBoundingClientRect()
      const target = section.getBoundingClientRect()
      const isOutOfView = target.bottom <= view.top || target.top >= view.bottom
      if (isOutOfView) section.scrollIntoView?.({ block: 'start' })
    },
    [currentPage]
  )

  useEffect(
    function focusRequestedPlaceholder() {
      if (!focusRequest || handledFocusNonceRef.current === focusRequest.nonce) return

      const selector = `[data-placeholder-key="${CSS.escape(focusRequest.key)}"]`
      const input =
        scrollRef.current?.querySelector<HTMLInputElement>(
          `[data-page="${focusRequest.page}"] ${selector}`
        ) ?? scrollRef.current?.querySelector<HTMLInputElement>(selector)
      if (!input) return

      handledFocusNonceRef.current = focusRequest.nonce
      input.focus()
      input.scrollIntoView?.({ block: 'center' })
    },
    [focusRequest, parsedPages]
  )

  if (isLoading) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center space-y-2 p-2">
        <Skeleton className="h-20 w-full grow" />
        <Skeleton className="h-20 w-full" />
      </div>
    )
  }

  if (!parsedPages.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center">
        <FileText className="mb-4 h-12 w-12 text-muted-foreground" />
        <h3 className="text-lg font-medium">No data available</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          The HTML view is built from the text layer of a PDF. This document has none.
        </p>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-card">
      <div
        className="flex items-center gap-2 border-b border-border/40 px-4 py-2 text-sm text-muted-foreground"
        aria-live="polite"
      >
        {keys.length ? (
          <span>
            {filledCount} of {keys.length} placeholders filled
          </span>
        ) : (
          <span>No placeholders found in this document</span>
        )}
        {savingKeys.size > 0 && (
          <span className="flex items-center gap-1">
            <Loader2 className="h-3 w-3 animate-spin" />
            Saving…
          </span>
        )}
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-muted/30 p-4">
        {parsedPages.map((page) => (
          <section
            key={page.pageNumber}
            data-page={page.pageNumber}
            aria-label={`Page ${page.pageNumber}`}
            className={cn(
              'rounded-md border border-border/60 bg-background p-6 text-sm text-foreground',
              currentPage === page.pageNumber && 'ring-1 ring-primary/40'
            )}
          >
            <button
              type="button"
              onClick={() => onPageNavigate(page.pageNumber)}
              className="mb-3 cursor-pointer text-xs font-medium uppercase tracking-wide text-muted-foreground hover:text-foreground"
            >
              Page {page.pageNumber}
            </button>

            {page.blocks.map((block) => (
              <div key={block.id} data-block={block.id} className="mb-4 last:mb-0">
                {block.lines.map((line) => {
                  const scale =
                    bodyLineHeight && line.height
                      ? Math.min(
                          MAX_FONT_SCALE,
                          Math.max(MIN_FONT_SCALE, line.height / bodyLineHeight)
                        )
                      : 1

                  return (
                    <div
                      key={line.id}
                      className="leading-relaxed"
                      style={{ fontSize: `${scale}em` }}
                    >
                      {line.parts.map((part, index) => {
                        if (part.type === 'text') return <span key={index}>{part.text}</span>

                        const value = drafts[part.key] ?? savedValues[part.key] ?? ''
                        return (
                          <input
                            key={part.id}
                            type="text"
                            data-placeholder-key={part.key}
                            aria-label={`Placeholder ${part.key}`}
                            placeholder={`#${part.key}`}
                            title={`#${part.key}`}
                            value={value}
                            size={Math.max(value.length, part.key.length + 2, 4)}
                            onFocus={() => onPageNavigate(page.pageNumber)}
                            onChange={(event) =>
                              setDrafts((prev) => ({ ...prev, [part.key]: event.target.value }))
                            }
                            onBlur={() => commit(part.key)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') event.currentTarget.blur()
                              if (event.key === 'Escape') {
                                cancelledKeyRef.current = part.key
                                event.currentTarget.blur()
                              }
                            }}
                            className={cn(
                              // field-sizing fits the input to its text; `size` is the fallback.
                              'mx-0.5 inline-block min-w-8 rounded-sm border-b-2 border-dashed px-1 font-[inherit] text-[length:inherit] leading-tight outline-none field-sizing-content',
                              'focus:border-solid focus:border-primary focus:bg-background',
                              value
                                ? 'border-emerald-500 bg-emerald-500/10'
                                : 'border-amber-500 bg-amber-500/15',
                              savingKeys.has(part.key) && 'opacity-60'
                            )}
                          />
                        )
                      })}
                    </div>
                  )
                })}
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  )
}
