import { expect, it } from 'vitest'
import { createValueOverlayElement } from './highlight-utils'

const box = { id: 'word_1_2', page: 1, x: 0.1, y: 0.1, width: 0.2, height: 0.02 }

it('draws a saved value as text and lets clicks through', () => {
  const element = createValueOverlayElement({ ...box, text: 'ACME <Ltd>' })

  expect(element.textContent).toBe('ACME <Ltd>')
  expect(element.dataset.filled).toBe('true')
  expect(element.className).toContain('pointer-events-none')
})

it('only outlines a placeholder that has no value', () => {
  const element = createValueOverlayElement({ ...box, text: '' })

  expect(element.childElementCount).toBe(0)
  expect(element.dataset.filled).toBe('false')
})
