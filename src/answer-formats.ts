import { isScenarioField, originalScenario, scenarioFields, scenarioFieldValid } from '../supabase/functions/_shared/unit-economics'
import type { AnswerKind, AnswerSnapshot, Case, StructuredAnswer } from './contracts'

export const funnelStages = [
  { id: 'product', label: 'Открыли карточку товара', users: 1000 },
  { id: 'cart', label: 'Добавили товар в корзину', users: 600 },
  { id: 'checkout', label: 'Начали оформление заказа', users: 480 },
  { id: 'purchase', label: 'Завершили покупку', users: 240 },
] as const

export const transitions = [
  { id: 'product-cart', label: 'Карточка → корзина' },
  { id: 'cart-checkout', label: 'Корзина → оформление' },
  { id: 'checkout-purchase', label: 'Оформление → покупка' },
]

type Field = { id: string; label: string; required?: boolean }
const codeFields: Field[] = [
  { id: 'source', label: 'Код JavaScript', required: true },
  { id: 'call1', label: 'Вызов 1', required: true },
  { id: 'expected1', label: 'Ожидаемый результат вызова 1', required: true },
  { id: 'call2', label: 'Вызов 2 (граничный)', required: true },
  { id: 'expected2', label: 'Ожидаемый результат вызова 2', required: true },
]
export const formatFields: Record<StructuredAnswer['kind'], Field[]> = {
  code: codeFields,
  'unit-economics': [
    ...scenarioFields.map(({ id, label }) => ({ id, label, required: true })),
    { id: 'rationale', label: 'Ошибка и обоснование сценария', required: true },
  ],
  analytics: [
    ...transitions.flatMap(({ id, label }) => [
      { id: id + '-conversion', label: label + ' · Конверсия, %', required: true },
      { id: id + '-loss', label: label + ' · Потери, %', required: true },
    ]),
    { id: 'priority', label: 'Приоритетный этап', required: true },
    { id: 'rationale', label: 'Обоснование', required: true },
    { id: 'hypothesis', label: 'Гипотеза', required: true },
    { id: 'verification', label: 'Как проверить', required: true },
    { id: 'metric', label: 'Метрика', required: true },
  ],
  experiment: [
    { id: 'hypothesis', label: 'Гипотеза', required: true },
    { id: 'audience', label: 'Аудитория', required: true },
    { id: 'variantA', label: 'Вариант A · контроль', required: true },
    { id: 'variantB', label: 'Вариант B · изменение', required: true },
    { id: 'metric', label: 'Метрика', required: true },
    { id: 'message', label: 'Текст напоминания', required: true },
  ],
  ux: [
    { id: 'blocks', label: 'Порядок блоков экрана', required: true },
    { id: 'rationale', label: 'Объяснение решений', required: true },
    { id: 'delayMessage', label: 'Сообщение при опоздании', required: true },
    { id: 'prototype', label: 'Ссылка на макет', required: true },
  ],
}

export const deliveryStarter = 'function calculateDeliveryFee(orderTotal, weightKg) {\n  // Напишите решение здесь.\n}'
export const distanceStarter = 'function calculateDelivery(orderTotal, distanceKm) {\n  // Напишите решение здесь.\n}'

export const deliveryExamples = [
  ['1000, 2', '150'], ['1000, 2.1', '200'], ['1000, 3.1', '250'], ['3000, 4', '0'], ['3000, 0', 'null'],
]

export function initialSnapshot(jobCase: Case, stored?: AnswerSnapshot | null): AnswerSnapshot {
  const { kind } = jobCase.answerFormat
  if (kind === 'text' || stored?.structured?.kind === kind) return stored ?? { answer: '' }
  const fields: Record<string, string> = kind === 'unit-economics' ? { ...originalScenario } : {}
  if (stored?.answer) fields.legacy = stored.answer
  if (kind === 'code') fields.source = jobCase.slug === 'delivery-price' ? distanceStarter : deliveryStarter
  return setStructured({ answer: '', previousSubmissionId: stored?.previousSubmissionId }, { version: 1, kind, fields })
}

export function setStructured(snapshot: AnswerSnapshot, structured: StructuredAnswer): AnswerSnapshot {
  const { kind, fields } = structured
  const parts: string[] = []
  for (const { id, label } of formatFields[kind]) {
    if (fields[id]?.trim()) parts.push(kind === 'code' && id === 'source' ? fields[id] : label + ':\n' + fields[id])
  }
  if (fields.legacy?.trim()) parts.push('Исторический черновик:\n' + fields.legacy)
  return { answer: parts.join('\n\n'), previousSubmissionId: snapshot.previousSubmissionId, structured }
}

export function sameSnapshot(left?: AnswerSnapshot | null, right?: AnswerSnapshot | null) {
  if (!left || !right) return !left && !right
  const a = left.structured
  const b = right.structured
  return left.answer === right.answer && (left.previousSubmissionId ?? null) === (right.previousSubmissionId ?? null)
    && (a && b ? a.version === b.version && a.kind === b.kind && Object.keys(a.fields).length === Object.keys(b.fields).length
      && Object.keys(a.fields).every((key) => a.fields[key] === b.fields[key]) : !a && !b)
}

export function isUneditedStarter(source: string) {
  return !source.trim() || [deliveryStarter, distanceStarter].includes(source.trim())
}

export function httpsLink(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null
  } catch {
    return null
  }
}

export function percentage(value: string) {
  if (!/^\d+(?:[.,]\d+)?$/.test(value.trim())) return null
  const number = Number(value.replace(',', '.'))
  return number >= 0 && number <= 100 ? number : null
}

export function answerChecklist(snapshot: AnswerSnapshot) {
  const data = snapshot.structured
  if (!data) return [{ label: 'Текст ответа', complete: Boolean(snapshot.answer.trim()) }]
  return formatFields[data.kind].filter(({ required }) => required).map(({ id, label }) => {
    const value = data.fields[id] ?? ''
    let complete = Boolean(value.trim())
    if (data.kind === 'unit-economics' && isScenarioField(id)) complete = scenarioFieldValid(id, value)
    if (id === 'source') complete = !isUneditedStarter(value) && new TextEncoder().encode(value).length <= 65536
    if (id === 'prototype') complete = Boolean(httpsLink(value))
    if (id.endsWith('-conversion') || id.endsWith('-loss')) complete = percentage(value) !== null
    return { label, complete }
  })
}

export const demoFormat = {
  'delivery-fee-js': ['code', 'Функция расчёта доставки и два собственных тестовых вызова'],
  'delivery-price': ['code', 'Функция расчёта доставки с примерами для границ тарифов'],
  'mobile-checkout-funnel': ['analytics', 'Таблица переходов и план проверки причины потерь'],
  appointment: ['experiment', 'A/B-эксперимент и готовый текст напоминания'],
  'delivery-screen': ['ux', 'Структура экрана, сообщение при опоздании и ссылка на макет'],
} satisfies Record<string, [AnswerKind, string]>
