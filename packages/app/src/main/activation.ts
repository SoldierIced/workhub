/**
 * What macOS's `activate` (Cmd+Tab, a Dock click) brings up. The main window comes back whenever it
 * is not on screen: closed to the menu bar, or minimized. Asking only whether some window is visible
 * was not enough: with another window open (Review changes, a session window, Settings) a Dock click
 * left the main window hidden, so the app looked open but showed nothing. With the main window on
 * screen Workhub leaves it alone: macOS brings back the last window used, so a Settings window in front
 * keeps its focus.
 */
export function showMainOnActivate(state: { hasVisibleWindows: boolean; mainOnScreen: boolean }): boolean {
  return !state.mainOnScreen || !state.hasVisibleWindows
}

/**
 * After an activation that left the windows alone: whether the main window still has to be brought up
 * because none of Workhub's windows came to the front (the main window on another desktop, or macOS not
 * bringing it back). Checked a moment later, once macOS has done its part.
 */
export function showMainAfterActivate(state: { anyFocused: boolean; mainOnScreen: boolean }): boolean {
  return !state.anyFocused
}
