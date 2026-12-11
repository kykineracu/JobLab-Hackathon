import type { ReactNode } from 'react'
import { Table, TableBody, TableCell, TableHead, TableRow } from '@/components/ui/table'
import { calculateScenario, scenarioFields, scenarioFieldValid } from '../../../supabase/functions/_shared/unit-economics'

const number = new Intl.NumberFormat('ru-KG', { maximumFractionDigits: 2 })
const rate = new Intl.NumberFormat('ru-KG', { maximumFractionDigits: 6 })
const targetRevenue = 200000

function MetricTable({ label, rows }: { label: string; rows: [string, ReactNode][] }) {
  return <Table aria-label={label}><TableBody>{rows.map(([title, value]) => <TableRow key={title}>
    <TableHead scope="row">{title}</TableHead><TableCell>{value}</TableCell>
  </TableRow>)}</TableBody></Table>
}

export function UnitEconomicsSource() {
  return <section className="unit-economics-source" aria-labelledby="original-economics">
    <h3 id="original-economics">Исходная таблица</h3>
    <MetricTable label="Показатели из задания" rows={[
      ['Стоимость лида', '$1'], ['Рекламный бюджет', '$600'], ['Лиды', '600'],
      ['Конверсия из лида в клиента', '0,375%'], ['Клиенты', '2'],
      ['Средний чек', '2 100 сом'], ['Себестоимость на клиента', '20 000 сом'],
      ['Выручка', '4 200 сом'], ['Прибыль в исходной таблице', '−35 800 сом'],
      ['Прибыль на доллар в исходной таблице', '−147,12 сом'],
      ['ROMI в исходной таблице', '−168,23%'],
      ['Квалифицированные лиды', '3%'], ['Дошли до встречи', '50%'],
      ['Заключили сделку', '25%'], ['Курс', '87,45 сом за $1'],
    ]} />
    <p className="muted">Конверсия рассчитана по трём этапам воронки. Прибыль и ROMI приведены по исходной таблице. В сценарии рекламные затраты учитываются по указанному курсу.</p>
  </section>
}

export function UnitEconomicsScenario({ fields, disabled, onChange, renderValue }: {
  fields: Record<string, string>
  disabled?: boolean
  onChange?: (id: string, value: string) => void
  renderValue?: (id: string) => ReactNode
}) {
  const scenario = calculateScenario(fields)
  const unit = (value: number | null, suffix = '') => value === null ? '—' : number.format(value) + suffix

  return <div className="unit-economics-scenario">
    <h3>Сценарий на месяц</h3>
    {onChange && <p className="muted">Изменяйте зелёные поля. Допускаются точка или запятая и до четырёх знаков после неё.</p>}
    <Table aria-label="Параметры сценария"><TableBody>{scenarioFields.map(({ id, label }) => {
      const value = fields[id] ?? ''
      const invalid = Boolean(value) && !scenarioFieldValid(id, value)
      return <TableRow key={id}>
        <TableHead scope="row">{label}</TableHead>
        <TableCell>{onChange ? <>
          <input className="unit-economics-input" aria-label={label} inputMode="decimal"
            value={value} readOnly={disabled} aria-invalid={invalid || undefined}
            onChange={(event) => onChange(id, event.target.value)} />
          {invalid && <small className="unit-economics-error">Проверьте число</small>}
        </> : renderValue?.(id)}</TableCell>
      </TableRow>
    })}</TableBody></Table>
    <h3>Прогноз</h3>
    {scenario ? <>
      <MetricTable label="Расчёт сценария" rows={[
        ['Лиды', unit(scenario.leads)], ['Конверсия', rate.format(scenario.conversionPercent) + '%'],
        ['Клиенты', unit(scenario.clients)], ['Выручка', unit(scenario.revenueKgs, ' сом')],
        ['Рекламные затраты', unit(scenario.adSpendKgs, ' сом')],
        ['Прибыль после рекламы', unit(scenario.profitKgs, ' сом')],
        ['Прибыль на доллар', unit(scenario.profitPerUsdKgs, ' сом')],
        ['ROMI', unit(scenario.romiPercent, '%')],
      ]} />
      <p className="unit-economics-target" data-reached={scenario.revenueKgs >= targetRevenue} role="status">
        {scenario.revenueKgs >= targetRevenue ? 'Цель по выручке достигнута' : 'До цели ' + unit(targetRevenue - scenario.revenueKgs, ' сом')}
      </p>
    </> : <p className="muted" role="status">Заполните все параметры допустимыми значениями, чтобы увидеть расчёт.</p>}
  </div>
}
