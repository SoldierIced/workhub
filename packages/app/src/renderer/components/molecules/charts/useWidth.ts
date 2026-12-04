import { useLayoutEffect, useState } from 'react'

/**
 * The width of a box, followed as it resizes (`fallback` before the first layout and in tests). A
 * callback ref, so a box that appears later (a chart drawn once its data arrives) is followed too.
 */
export function useWidth<T extends HTMLElement = HTMLDivElement>(fallback: number, min = 160): [(el: T | null) => void, number] {
  const [el, setEl] = useState<T | null>(null)
  const [width, setWidth] = useState(fallback)
  useLayoutEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return
    setWidth(Math.max(min, Math.round(el.getBoundingClientRect().width)))
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.max(min, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [el, min])
  return [setEl, width]
}
