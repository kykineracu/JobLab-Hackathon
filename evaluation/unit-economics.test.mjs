import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateScenario, originalScenario } from '../supabase/functions/_shared/unit-economics.ts'

test('calculates the baseline and the reference scenario after converting ad spend', () => {
  const initial = calculateScenario(originalScenario)
  assert.equal(initial.leads, 600)
  assert.equal(initial.conversionPercent, 0.375)
  assert.equal(initial.clients, 2)
  assert.equal(initial.revenueKgs, 4200)
  assert.equal(initial.profitKgs, -88270)
  const reference = calculateScenario({
    ...originalScenario, budget: '396', averageCheck: '3000', unitCost: '900',
    qualified: '40', meeting: '60', closed: '70',
  })
  assert.equal(reference.clients, 67)
  assert.equal(reference.revenueKgs, 201000)
  assert.equal(reference.adSpendKgs, 34630.2)
  assert.equal(reference.profitKgs, 106069.8)
  assert.equal(reference.romiPercent.toFixed(2), '306.29')
})

test('handles zero budget, invalid fields and exact fractional boundaries', () => {
  const empty = calculateScenario({ ...originalScenario, budget: '0' })
  assert.equal(empty.revenueKgs, 0)
  assert.equal(empty.romiPercent, null)
  assert.equal(empty.profitPerUsdKgs, null)
  assert.equal(calculateScenario({ ...originalScenario, qualified: '100,0001' }), null)
  assert.equal(calculateScenario({ ...originalScenario, leadCost: '0' }), null)
  assert.equal(calculateScenario({ ...originalScenario, budget: '' }), null)
  const threshold = calculateScenario({
    ...originalScenario, budget: '0,3', leadCost: '0,1', qualified: '100', meeting: '100', closed: '50',
  })
  assert.equal(threshold.leads, 3)
  assert.equal(threshold.clients, 2)
})
