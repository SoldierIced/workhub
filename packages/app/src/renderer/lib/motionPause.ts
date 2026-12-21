/**
 * Pauses every CSS animation while the window is in the background: another app has the focus, or the
 * window is hidden or minimised. A spinner or a pulsing dot is small, but on a 120 Hz display it keeps
 * Chromium producing frames and the window server compositing the whole window at full rate, which cost
 * tens of percent of a core even with nothing else happening. Paused animations produce no frames.
 *
 * Sets `data-motion-paused` on the root element; `styles.css` holds the rule it switches on.
 * Returns a function that removes the listeners.
 */
export function pauseMotionInBackground(win: Window = window, doc: Document = document): () => void {
  const root = doc.documentElement
  const update = (): void => {
    const foreground = doc.visibilityState === 'visible' && doc.hasFocus()
    if (foreground) root.removeAttribute('data-motion-paused')
    else root.setAttribute('data-motion-paused', '')
  }
  win.addEventListener('focus', update)
  win.addEventListener('blur', update)
  doc.addEventListener('visibilitychange', update)
  update()
  return () => {
    win.removeEventListener('focus', update)
    win.removeEventListener('blur', update)
    doc.removeEventListener('visibilitychange', update)
  }
}
