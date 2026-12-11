import { isScenarioField } from '../../../supabase/functions/_shared/unit-economics'
import { UnitEconomicsScenario } from './UnitEconomics'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { deliveryExamples, formatFields, isUneditedStarter, setStructured, transitions } from '../../answer-formats'
import type { AnswerSnapshot, Case } from '../../contracts'

const CodeEditor = lazy(() => import('./CodeEditor'))
const FunnelPreview = lazy(() => import('./Funnel').then(({ FunnelPreview }) => ({ default: FunnelPreview })))

function JavaScriptFields({ slug, source, disabled, onChange }: {
  slug: string
  source: string
  disabled: boolean
  onChange: (id: string, value: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const current = useRef({ source, disabled })
  useEffect(() => { current.current = { source, disabled } }, [source, disabled])
  const [fileError, setFileError] = useState('')
  const [replacement, setReplacement] = useState<string | null>(null)
  const examples = slug === 'delivery-fee-js' ? deliveryExamples : [
    ['1000, 3', '100'], ['1000, 3.1', '120'], ['1500, 4', '0'],
  ]
  const functionName = slug === 'delivery-fee-js' ? 'calculateDeliveryFee' : 'calculateDelivery'

  async function importFile(file: File) {
    setFileError('')
    if (!/\.js$/i.test(file.name)) {
      setFileError('Выберите файл с расширением .js.')
      return
    }
    if (file.size > 64 * 1024) {
      setFileError('Файл больше 64 КиБ. Сократите код и попробуйте снова.')
      return
    }
    try {
      const value = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (!value.trim() || value.includes('\0')) {
        setFileError('Файл должен содержать текст JavaScript.')
        return
      }
      if (current.current.disabled) return
      if (isUneditedStarter(current.current.source)) onChange('source', value)
      else setReplacement(value)
    } catch {
      setFileError('Не удалось прочитать файл как UTF-8.')
    }
  }

  return <>
    <div className="answer-actions">
      <Button type="button" variant="outline" disabled={disabled} onClick={() => input.current?.click()}>Импортировать .js</Button>
      <input hidden ref={input} type="file" accept=".js" onChange={(event) => {
        const file = event.target.files?.item(0)
        event.target.value = ''
        if (file) void importFile(file)
      }} />
    </div>
    {fileError && <p role="alert">{fileError}</p>}
    {new TextEncoder().encode(source).length > 65536 && <p role="alert">Сократите код до 64 КиБ перед отправкой.</p>}
    <Suspense fallback={<Skeleton className="code-placeholder" aria-label="Загружаем редактор JavaScript" />}>
      <CodeEditor value={source} readOnly={disabled} onChange={(value) => onChange('source', value)} />
    </Suspense>
    <details className="material">
      <summary>Проверить примеры</summary>
      <p className="muted">Запуск кода недоступен. ИИ-разбор получит ваш исходник и собственные примеры.</p>
      <Table>
        <TableHeader><TableRow><TableHead scope="col">Вызов</TableHead><TableHead scope="col">Ожидаемое</TableHead><TableHead scope="col">Фактическое</TableHead><TableHead scope="col">Проверка</TableHead></TableRow></TableHeader>
        <TableBody>{examples.map(([args, expected]) => <TableRow key={args}>
          <TableCell><code>{functionName}({args})</code></TableCell><TableCell>{expected}</TableCell>
          <TableCell>—</TableCell><TableCell>Не запускалось</TableCell>
        </TableRow>)}</TableBody>
      </Table>
    </details>
    <Dialog open={replacement !== null} onOpenChange={(open) => { if (!open) setReplacement(null) }}>
      <DialogContent>
        <DialogTitle>Заменить код в редакторе?</DialogTitle>
        <DialogDescription>Импорт заменит текущий код. Собственные примеры сохранятся.</DialogDescription>
        <div className="answer-actions">
          <DialogClose asChild><Button variant="outline">Отмена</Button></DialogClose>
          <Button type="button" disabled={disabled} onClick={() => {
            if (replacement !== null) onChange('source', replacement)
            setReplacement(null)
          }}>Заменить код</Button>
        </div>
      </DialogContent>
    </Dialog>
  </>
}

function TransitionFields({ fields, disabled, onChange }: {
  fields: Record<string, string>; disabled: boolean; onChange: (id: string, value: string) => void
}) {
  return <>
    <Table className="transition-table">
      <TableHeader><TableRow><TableHead scope="col">Переход</TableHead><TableHead scope="col">Конверсия, %</TableHead><TableHead scope="col">Потери, %</TableHead></TableRow></TableHeader>
      <TableBody>{transitions.map(({ id, label }) => <TableRow key={id}>
        <TableHead scope="row">{label}</TableHead>
        {(['conversion', 'loss'] as const).map((key) => <TableCell key={key}>
          <input inputMode="decimal" aria-label={label + (key === 'conversion' ? ', конверсия' : ', потери')}
            readOnly={disabled} value={fields[id + '-' + key] ?? ''} onChange={(event) => onChange(id + '-' + key, event.target.value)} />
        </TableCell>)}
      </TableRow>)}</TableBody>
    </Table>
    <Suspense fallback={null}><FunnelPreview fields={fields} /></Suspense>
  </>
}

export function AnswerFields({ jobCase, snapshot, disabled, onChange }: {
  jobCase: Case
  snapshot: AnswerSnapshot
  disabled: boolean
  onChange: (update: AnswerSnapshot | ((current: AnswerSnapshot) => AnswerSnapshot)) => void
}) {
  const structured = snapshot.structured
  if (!structured) return <Textarea id="answer" aria-label="Текст ответа" aria-describedby="answer-help"
    value={snapshot.answer} readOnly={disabled} onChange={(event) => onChange({ ...snapshot, answer: event.target.value })}
    placeholder="Напишите решение здесь…" />

  const { kind, fields } = structured
  function change(id: string, value: string) {
    onChange((current) => current.structured
      ? setStructured(current, { ...current.structured, fields: { ...current.structured.fields, [id]: value } })
      : current)
  }

  return <div className="structured-fields">
    {fields.legacy && <details className="material"><summary>Предыдущий текст черновика</summary>
      <p className="answer-text">{fields.legacy}</p>
      <Button type="button" variant="outline" disabled={disabled} onClick={() => change('legacy', '')}>Убрать из ответа</Button>
    </details>}
    {kind === 'code' && <JavaScriptFields slug={jobCase.slug} source={fields.source ?? ''} disabled={disabled} onChange={change} />}
    {kind === 'unit-economics' && <UnitEconomicsScenario fields={fields} disabled={disabled} onChange={change} />}
    {kind === 'analytics' && <TransitionFields fields={fields} disabled={disabled} onChange={change} />}
    {kind === 'code' && <h3>Собственные тестовые вызовы</h3>}
    {formatFields[kind].filter(({ id }) => id !== 'source' && (kind !== 'unit-economics' || !isScenarioField(id)) && !id.endsWith('-conversion') && !id.endsWith('-loss')).map(({ id, label }) => {
      if (id === 'prototype') return <label key={id}>{label}
        <input aria-label={label} type="url" readOnly={disabled} placeholder="https://…" value={fields[id] ?? ''}
          onChange={(event) => change(id, event.target.value)} />
      </label>
      if (kind === 'code') return <label key={id}>{label}
        <input aria-label={label} readOnly={disabled} spellCheck={false} autoCapitalize="off" placeholder={id === 'call2' ? 'Например, вызов на границе тарифа' : undefined}
          value={fields[id] ?? ''} onChange={(event) => change(id, event.target.value)} />
      </label>
      return <label key={id}>{label}<Textarea aria-label={label} readOnly={disabled} rows={3} value={fields[id] ?? ''}
        onChange={(event) => change(id, event.target.value)} /></label>
    })}
    {kind === 'experiment' && fields.message?.trim() && <div className="message-preview">
      <h3>Предпросмотр напоминания</h3><p className="answer-text">{fields.message}</p>
    </div>}
  </div>
}
