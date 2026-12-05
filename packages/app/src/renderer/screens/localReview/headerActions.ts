/** What the review window's bar offers, from what the user has written and what there is to review. */
export interface ReviewHeaderActions {
  /** The one labelled (filled) button: send the comments, give the verdict, or none. */
  primary: 'send' | 'looksGood' | null
  /** The bar's refresh; an empty review has its own in the body. */
  refresh: boolean
  /** "Looks good…" waits in the bar's "More" menu while comments are the labelled action. */
  looksGoodInMenu: boolean
}

/**
 * One labelled action in the bar (decision q12 B): with comments (or a comment being written) it
 * sends them, else it is "Looks good". With nothing to review (no repository, no change, a failed
 * read) there is no verdict to give and no second refresh; comments written before still go out.
 */
export function reviewHeaderActions({ comments, writing, hasChanges }: { comments: number; writing: boolean; hasChanges: boolean }): ReviewHeaderActions {
  const canSend = comments > 0 || writing
  return {
    primary: canSend ? 'send' : hasChanges ? 'looksGood' : null,
    refresh: hasChanges,
    looksGoodInMenu: canSend && hasChanges
  }
}

/**
 * What Esc does in the review window: nothing while a dialog is open (it takes Esc itself); an open
 * comment box closes first, wherever the focus is; then the window, but only with no comment
 * waiting to be sent, because closing the window drops them (the button sends them, ⌘↩ too).
 */
export function reviewEscape({ composerOpen, dialogOpen, comments }: { composerOpen: boolean; dialogOpen: boolean; comments: number }): 'composer' | 'window' | null {
  if (dialogOpen) return null
  if (composerOpen) return 'composer'
  return comments > 0 ? null : 'window'
}
