import { isScenarioField } from '../../../supabase/functions/_shared/unit-economics'
import { UnitEconomicsScenario } from './UnitEconomics'
import { lazy, Suspense, type ReactNode } from 'react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatFields, httpsLink, transitions } from '../../answer-formats'
import type { AnswerSnapshot, EvidenceLocation } from '../../contracts'

const FunnelPreview = lazy(() => import('./Funnel').then(({ FunnelPreview }) => ({ default: FunnelPreview })))

function highlight(value: string, start: number, end: number) {
  return <>{value.slice(0, start)}<mark>{value.slice(start, end)}</mark>{value.slice(end)}</>
}

function sourceLines(source: string) {
  let offset = 0
  return source.split('\n').map((line) => {
    const start = offset
    offset += line.length + 1
    return { line, start, next: offset }
  })
}

function ReadOnlyCode({ source, location }: { source: string; location?: EvidenceLocation }) {
  return <pre className="case-code submitted-code" aria-label="Отправленный код"><code>
    {sourceLines(source).map(({ line, start, next }, index) => {
      const active = location && location.start < next && location.end > start
      return <span className="code-line" key={start} data-highlighted={Boolean(active)}>
        <span className="line-number" aria-hidden="true">{index + 1}</span>
        <span tabIndex={active ? -1 : undefined} data-evidence-target={active ? '' : undefined}>
          {active ? highlight(line, Math.max(0, location.start - start), Math.min(line.length, location.end - start)) : line || ' '}
        </span>
      </span>
    })}
  </code></pre>
}

export function AnswerView({ snapshot, location }: { snapshot: AnswerSnapshot; location?: EvidenceLocation }) {
  const data = snapshot.structured
  if (!data) {
    const active = location?.field === '$answer'
    if (/^\s*(?:async\s+)?function\s+[\w$]+\s*\(/.test(snapshot.answer)) {
      return <ReadOnlyCode source={snapshot.answer} location={active ? location : undefined} />
    }
    return <p className="answer-text answer-plain" tabIndex={active ? -1 : undefined} data-evidence-target={active ? '' : undefined}>
      {active ? highlight(snapshot.answer, location.start, location.end) : snapshot.answer}
    </p>
  }
  const { kind, fields } = data

  function renderField(id: string, content?: ReactNode) {
    const value = fields[id]
    if (!value) return '—'
    const active = location?.field === id
    return <span tabIndex={active ? -1 : undefined} data-evidence-target={active ? '' : undefined}>
      {active ? highlight(value, location.start, location.end) : content ?? value}
    </span>
  }

  return <div className="answer-snapshot">
    {kind === 'code' && <ReadOnlyCode source={fields.source ?? ''} location={location?.field === 'source' ? location : undefined} />}
    {kind === 'unit-economics' && <UnitEconomicsScenario fields={fields} renderValue={renderField} />}
    {kind === 'analytics' && <>
      <Table>
        <TableHeader><TableRow><TableHead scope="col">Переход</TableHead><TableHead scope="col">Конверсия, %</TableHead><TableHead scope="col">Потери, %</TableHead></TableRow></TableHeader>
        <TableBody>{transitions.map(({ id, label }) => <TableRow key={id}>
          <TableHead scope="row">{label}</TableHead>
          <TableCell>{renderField(id + '-conversion')}</TableCell><TableCell>{renderField(id + '-loss')}</TableCell>
        </TableRow>)}</TableBody>
      </Table>
      <Suspense fallback={null}><FunnelPreview fields={fields} /></Suspense>
    </>}
    <dl className="snapshot-fields">{formatFields[kind].filter(({ id }) =>
      id !== 'source' && (kind !== 'unit-economics' || !isScenarioField(id)) && !id.endsWith('-conversion') && !id.endsWith('-loss') && fields[id]?.trim()
    ).map(({ id, label }) => {
      const link = id === 'prototype' && httpsLink(fields[id])
      return <div key={id}><dt>{label}</dt><dd className="answer-text">
        {renderField(id, link ? <a href={link} target="_blank" rel="noreferrer">Открыть макет</a> : undefined)}
      </dd></div>
    })}</dl>
    {fields.legacy && <details className="material"><summary>Исторический черновик</summary><p className="answer-text">{fields.legacy}</p></details>}
  </div>
}
