import { Plus } from 'lucide-react'
import { useState } from 'react'
import type { Connection, ConnectionKind } from '@workhub/core'
import type { ConfigSnapshot } from '@shared/api'
import { Button } from '../../components/atoms'
import { Card } from '../../components/molecules'
import { useUnsavedChanges } from '../../components/organisms/UnsavedChanges'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/translate'
import { ConnectionEditor, ConnectionRow, UsesLine, useMetricsUsage } from './ConnectionsSection'
import type { Run } from './run'

/**
 * The connections of one provider (the ones a metric source page is about), each with the profiles
 * whose metrics file names it, its form in place (the same `ConnectionEditor` as Settings →
 * Connections, sign-in mode included) and a button to add one. One form is open at a time, and
 * leaving a form with a draft asks first.
 */
export function SourceConnections({ snap, run, kind, provider, addLabel, emptyLabel }: { snap: ConfigSnapshot; run: Run; kind: ConnectionKind; provider: string; addLabel: MessageKey; emptyLabel: MessageKey }) {
  const { t } = useI18n()
  const unsaved = useUnsavedChanges()
  const [editing, setEditing] = useState<{ id: string } | { id: null } | null>(null)
  const metricUses = useMetricsUsage()
  const editable = !snap.loadError
  const list: Connection[] = snap.config.connections.filter((c) => c.kind === kind && c.provider === provider)
  const open = (next: typeof editing) => unsaved.requestLeave(() => setEditing(next))
  const close = () => setEditing(null)
  return (
    <div className="flex flex-col gap-2" data-testid={`source-connections-${provider}`}>
      <div className="flex justify-end">
        <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" aria-hidden />} disabled={!editable} onClick={() => open({ id: null })} data-testid={`source-add-${provider}`}>
          {t(addLabel)}
        </Button>
      </div>
      <Card className="flex flex-col divide-y divide-border px-4">
        {editing?.id === null && (
          <div className="py-3">
            <ConnectionEditor key={`new:${provider}`} snap={snap} run={run} connection={null} kind={kind} provider={provider} onClose={close} />
          </div>
        )}
        {list.length === 0 && editing?.id !== null && <p className="py-3 text-sm text-subtle">{t(emptyLabel)}</p>}
        {list.map((c) => {
          const isOpen = editing?.id === c.id
          return (
            <div key={c.id} data-testid="connection-card" data-connection={c.id}>
              <ConnectionRow connection={c} uses={<UsesLine snap={snap} id={c.id} metricUses={metricUses} />} expanded={isOpen} onToggle={() => open(isOpen ? null : { id: c.id })} />
              {isOpen && (
                <div className="pb-3">
                  <ConnectionEditor key={c.id} snap={snap} run={run} connection={c} kind={kind} provider={c.provider} onClose={close} />
                </div>
              )}
            </div>
          )
        })}
      </Card>
    </div>
  )
}
