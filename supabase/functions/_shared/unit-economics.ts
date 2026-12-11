export const scenarioFields = [
  { id: 'leadCost', label: 'Стоимость лида, USD', initial: '1' },
  { id: 'budget', label: 'Рекламный бюджет, USD', initial: '600' },
  { id: 'averageCheck', label: 'Средний чек, сом', initial: '2100' },
  { id: 'unitCost', label: 'Себестоимость на клиента, сом', initial: '20000' },
  { id: 'qualified', label: 'Квалифицированные лиды, %', initial: '3' },
  { id: 'meeting', label: 'Дошли до встречи, %', initial: '50' },
  { id: 'closed', label: 'Заключили сделку, %', initial: '25' },
  { id: 'exchangeRate', label: 'Сомов за 1 USD', initial: '87,45' },
] as const

export type ScenarioField = typeof scenarioFields[number]['id']

export const originalScenario = Object.fromEntries(scenarioFields.map(({ id, initial }) => [id, initial]))

const scale = 10000n
const conversionDenominator = (100n * scale) ** 3n

function isProbability(id: ScenarioField) {
  return id === 'qualified' || id === 'meeting' || id === 'closed'
}

function parseNumber(id: ScenarioField, raw = '') {
  const value = raw.replace(/^[ \t\n\r]+|[ \t\n\r]+$/g, '')
  if (!/^\d{1,8}(?:[.,]\d{1,4})?$/.test(value)) return null
  const [whole, fraction = ''] = value.split(/[.,]/)
  const scaled = BigInt(whole) * scale + BigInt(fraction.padEnd(4, '0'))
  if (isProbability(id) && scaled > 100n * scale) return null
  if ((id === 'leadCost' || id === 'exchangeRate') && scaled === 0n) return null
  return scaled
}

export function isScenarioField(id: string): id is ScenarioField {
  return scenarioFields.some((field) => field.id === id)
}

export function scenarioFieldValid(id: ScenarioField, value: string) {
  return parseNumber(id, value) !== null
}

export function calculateScenario(fields: Readonly<Record<string, string>>) {
  const leadCost = parseNumber('leadCost', fields.leadCost)
  const budget = parseNumber('budget', fields.budget)
  const averageCheck = parseNumber('averageCheck', fields.averageCheck)
  const unitCost = parseNumber('unitCost', fields.unitCost)
  const qualified = parseNumber('qualified', fields.qualified)
  const meeting = parseNumber('meeting', fields.meeting)
  const closed = parseNumber('closed', fields.closed)
  const exchangeRate = parseNumber('exchangeRate', fields.exchangeRate)
  if (averageCheck === null || unitCost === null || budget === null || leadCost === null ||
    qualified === null || meeting === null || closed === null || exchangeRate === null) return null
  // Integer arithmetic keeps lead counts and half-client thresholds exact.
  const leadCount = budget / leadCost
  const conversionNumerator = qualified * meeting * closed
  const expectedClients = leadCount * conversionNumerator
  const clients = (expectedClients + conversionDenominator / 2n) / conversionDenominator
  const revenueKgs = Number(clients * averageCheck) / Number(scale)
  const adSpendKgs = Number(budget * exchangeRate) / Number(scale * scale)
  const profitKgs = Number(clients * (averageCheck - unitCost) * scale - budget * exchangeRate) / Number(scale * scale)
  const budgetUsd = Number(budget) / Number(scale)
  return {
    leads: Number(leadCount),
    conversionPercent: Number(conversionNumerator) / Number(conversionDenominator) * 100,
    clients: Number(clients),
    revenueKgs,
    adSpendKgs,
    profitKgs,
    profitPerUsdKgs: budgetUsd > 0 ? profitKgs / budgetUsd : null,
    romiPercent: adSpendKgs > 0 ? profitKgs / adSpendKgs * 100 : null,
  }
}
