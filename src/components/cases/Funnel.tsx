import { useState } from 'react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { funnelStages, percentage, transitions } from '../../answer-formats'

const usersLabel = new Intl.NumberFormat('ru')

export function CaseFunnel() {
  const [selected, setSelected] = useState<string>(funnelStages[0].id)
  return <>
    <div className="funnel-bars" aria-label="Этапы мобильной воронки">
      {funnelStages.map(({ id, label, users }) =>
        <button key={id} aria-pressed={selected === id} type="button" onClick={() => setSelected(id)}>
          <span>{label}</span><strong>{usersLabel.format(users)}</strong>
          <span className="funnel-track" aria-hidden="true">
            <span style={{ width: (users / funnelStages[0].users * 100) + '%' }} />
          </span>
        </button>)}
    </div>
    <Table>
      <TableHeader><TableRow><TableHead scope="col">Этап</TableHead><TableHead scope="col">Участники</TableHead></TableRow></TableHeader>
      <TableBody>{funnelStages.map(({ id, label, users }) =>
        <TableRow key={id} data-highlighted={selected === id}>
          <TableCell><button type="button" aria-pressed={selected === id} onClick={() => setSelected(id)}>{label}</button></TableCell>
          <TableCell>{usersLabel.format(users)}</TableCell>
        </TableRow>)}</TableBody>
    </Table>
  </>
}

export function FunnelPreview({ fields }: { fields: Record<string, string> }) {
  const values = transitions.map(({ id, label }) => ({ id, label, value: percentage(fields[id + '-conversion'] ?? '') }))
  if (values.every(({ value }) => value === null)) return null
  return <div className="funnel-bars" aria-label="Предпросмотр введённой конверсии">
    {values.map(({ id, label, value }) => <div key={id}>
      <span>{label}</span><strong>{value === null ? '—' : usersLabel.format(value) + '%'}</strong>
      <span className="funnel-track" aria-hidden="true"><span style={{ width: (value ?? 0) + '%' }} /></span>
    </div>)}
  </div>
}
