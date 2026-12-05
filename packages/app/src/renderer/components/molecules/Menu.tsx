import { Check, MoreHorizontal } from 'lucide-react'
import { ContextMenu, DropdownMenu } from 'radix-ui'
import { createContext, useContext, useState, type ReactElement, type ReactNode } from 'react'
import { IconButton } from '../atoms/IconButton'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'

/** The surface of every menu: raised, bordered, a small inset for the items. */
export const MENU_CONTENT = 'z-50 min-w-52 animate-fade-in rounded-md border border-border bg-surface-raised p-1 shadow-lg'
const ITEM_BASE = 'flex h-8 cursor-default select-none items-center gap-2 rounded-sm px-2 text-base outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-45'
/** One item: 32 px high, highlighted with the accent's soft tint. */
export const MENU_ITEM = `${ITEM_BASE} text-text data-[highlighted]:bg-accent-soft`
const MENU_ITEM_DANGER = `${ITEM_BASE} text-danger data-[highlighted]:bg-danger-soft`

/**
 * Which Radix menu the items are inside. The same `MenuItem`s then work in a "⋯" menu and in the
 * right-click menu of the same row.
 */
type MenuKind = 'dropdown' | 'context'
const MenuKindContext = createContext<MenuKind>('dropdown')

export interface MenuProps {
  /** The button that opens it (`Button`, `IconButton`); it receives the trigger's props and ref. */
  trigger: ReactElement
  children: ReactNode
  align?: 'start' | 'center' | 'end'
  side?: 'top' | 'bottom' | 'left' | 'right'
  /** Controlled open state (optional). */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Extra classes for the surface (a wider `min-w-*`). */
  contentClassName?: string
  testId?: string
}

/** A dropdown menu: the trigger and the surface. Fill it with `MenuItem`, `MenuCheckItem`, `MenuLabel`, `MenuSeparator`. */
export function Menu({ trigger, children, align = 'end', side = 'bottom', open, onOpenChange, contentClassName, testId }: MenuProps) {
  return (
    <DropdownMenu.Root {...(open !== undefined ? { open } : {})} {...(onOpenChange ? { onOpenChange } : {})}>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align={align} side={side} sideOffset={4} collisionPadding={8} className={cn(MENU_CONTENT, contentClassName)} data-testid={testId}>
          <MenuKindContext.Provider value="dropdown">{children}</MenuKindContext.Provider>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

export interface ContextMenuAreaProps {
  /** The area a right click opens the menu on (a list row); it receives the trigger's props. */
  children: ReactElement
  /** The items, the same ones the row's "⋯" menu shows. */
  menu: ReactNode
  /** Off: the area is a plain element and the right click does nothing. */
  enabled?: boolean
  onOpenChange?: (open: boolean) => void
  contentClassName?: string
  testId?: string
}

/** A right-click menu over `children`. Give it the same items as the row's `RowMenuButton`. */
export function ContextMenuArea({ children, menu, enabled = true, onOpenChange, contentClassName, testId }: ContextMenuAreaProps) {
  if (!enabled) return children
  return (
    <ContextMenu.Root {...(onOpenChange ? { onOpenChange } : {})}>
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content collisionPadding={8} className={cn(MENU_CONTENT, contentClassName)} data-testid={testId}>
          <MenuKindContext.Provider value="context">{menu}</MenuKindContext.Provider>
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
}

export interface MenuItemProps {
  /** A `lucide-react` icon; it is sized and muted here. */
  icon?: ReactNode
  children: ReactNode
  /** A shortcut hint at the right ("Enter", a `Kbd`). */
  shortcut?: ReactNode
  /** A destructive action: red text. Put it last, after a separator. */
  danger?: boolean
  disabled?: boolean
  onSelect: () => void
  testId?: string
}

export function MenuItem({ icon, children, shortcut, danger, disabled, onSelect, testId }: MenuItemProps) {
  const Item = useContext(MenuKindContext) === 'context' ? ContextMenu.Item : DropdownMenu.Item
  return (
    <Item disabled={disabled} onSelect={onSelect} data-testid={testId} className={danger ? MENU_ITEM_DANGER : MENU_ITEM}>
      {icon !== undefined && <MenuIcon danger={danger}>{icon}</MenuIcon>}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {shortcut !== undefined && <span className="shrink-0 pl-3 text-xs text-subtle">{shortcut}</span>}
    </Item>
  )
}

export interface MenuCheckItemProps {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  children: ReactNode
  disabled?: boolean
  /** Keep the menu open after a click (a list of switches); by default it closes. */
  keepOpen?: boolean
  testId?: string
}

/** An item that turns something on or off, with a check mark in the icon column. */
export function MenuCheckItem({ checked, onCheckedChange, children, disabled, keepOpen, testId }: MenuCheckItemProps) {
  const Item = useContext(MenuKindContext) === 'context' ? ContextMenu.CheckboxItem : DropdownMenu.CheckboxItem
  const Indicator = useContext(MenuKindContext) === 'context' ? ContextMenu.ItemIndicator : DropdownMenu.ItemIndicator
  return (
    <Item
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      data-testid={testId}
      {...(keepOpen ? { onSelect: (e: Event) => e.preventDefault() } : {})}
      className={MENU_ITEM}
    >
      <MenuIcon>
        <Indicator>
          <Check className="size-3.5" aria-hidden />
        </Indicator>
      </MenuIcon>
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </Item>
  )
}

/** A small heading over a group of items. */
export function MenuLabel({ children }: { children: ReactNode }) {
  const Label = useContext(MenuKindContext) === 'context' ? ContextMenu.Label : DropdownMenu.Label
  return <Label className="px-2 py-1 text-xs font-medium text-subtle">{children}</Label>
}

export function MenuSeparator() {
  const Separator = useContext(MenuKindContext) === 'context' ? ContextMenu.Separator : DropdownMenu.Separator
  return <Separator className="my-1 h-px bg-border" />
}

function MenuIcon({ danger, children }: { danger?: boolean | undefined; children: ReactNode }) {
  return <span className={cn('inline-flex size-4 shrink-0 items-center justify-center [&>svg]:size-3.5', danger ? 'text-danger' : 'text-muted')}>{children}</span>
}

/** Put on a list row (with `relative` if needed) so its `RowMenuButton` shows on hover and focus. */
export const ROW_MENU_GROUP = 'group/row'

export interface RowMenuButtonProps {
  /** The items, the same ones the row's `ContextMenuArea` shows. */
  children: ReactNode
  /** Accessible name; "More actions" by default. Name the row when the list has many ("More actions for DEMO-123"). */
  label?: string
  /** Always shown, not only on hover or focus (a touch screen, a row that is selected). */
  visible?: boolean
  onOpenChange?: (open: boolean) => void
  contentClassName?: string
  testId?: string
}

/**
 * The "⋯" of a list row: hidden at rest, shown when the row (`ROW_MENU_GROUP`) is hovered or holds
 * the focus, and kept while its menu is open. Only its opacity changes, so nothing in the row moves.
 */
export function RowMenuButton({ children, label, visible, onOpenChange, contentClassName, testId }: RowMenuButtonProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  return (
    <Menu
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        onOpenChange?.(o)
      }}
      {...(contentClassName ? { contentClassName } : {})}
      trigger={
        <IconButton
          size="sm"
          label={label ?? t('ui.moreActions')}
          icon={<MoreHorizontal className="size-4" aria-hidden />}
          data-testid={testId}
          data-row-menu={open ? 'open' : 'closed'}
          className={cn(
            'focus-visible:opacity-100',
            // The row's own right-click menu (`ContextMenuArea` marks the row `data-state="open"`) keeps it in view too.
            open ? 'bg-surface-hover text-text opacity-100' : visible ? 'opacity-100' : 'opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 group-data-[state=open]/row:opacity-100'
          )}
        />
      }
    >
      {children}
    </Menu>
  )
}
