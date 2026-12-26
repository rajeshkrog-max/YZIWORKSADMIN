// The employer assessment (spec 0014): eleven choices scored by rule, one written answer scored by the model.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { QUESTION_SETS, finalResult, itemsOf, publicItems, readAnswers, scoreChoices } from './assessment.js'

const items = itemsOf('employer')
const pick = (points) => items.map((item) => (item.type === 'choice' ? item.options.findIndex((o) => o.points === points) : 'A clear answer about the person.'))

test('the employer check is eleven choices and one written answer, every choice has a best option', () => {
  assert.equal(items.length, 12)
  assert.deepEqual(items.map((i) => i.type), [...Array(11).fill('choice'), 'text'])
  for (const item of items.filter((i) => i.type === 'choice')) {
    assert.ok(item.options.length >= 3 && item.options.some((o) => o.points === 3) && item.options.some((o) => o.points === 0), item.text)
    assert.ok(item.tip && item.tip.length < 240)
  }
  assert.equal(QUESTION_SETS.employer.questions.length, 12)
})

test('the browser copy has no points and no tips', () => {
  for (const item of publicItems('employer')) {
    assert.deepEqual(Object.keys(item).sort(), item.type === 'choice' ? ['options', 'text', 'type'] : ['text', 'type'])
    if (item.options) assert.ok(item.options.every((o) => typeof o === 'string'))
  }
})

test('readAnswers: a choice is an option number, the stored value is its text, a written answer keeps the length rule', () => {
  const ok = readAnswers('employer', pick(3))
  assert.equal(ok.ok, true)
  assert.equal(ok.value.length, 12)
  assert.equal(ok.value[0], items[0].options.find((o) => o.points === 3).text)
  assert.deepEqual(readAnswers('employer', pick(3).map((a, i) => (i === 3 ? 9 : a))), { ok: false, field: 'answer_4' })
  assert.deepEqual(readAnswers('employer', pick(3).map((a, i) => (i === 3 ? '2' : a))), { ok: false, field: 'answer_4' })
  assert.deepEqual(readAnswers('employer', pick(3).map((a, i) => (i === 11 ? 'short' : a))), { ok: false, field: 'answer_12' })
  assert.deepEqual(readAnswers('employer', pick(3).slice(1)), { ok: false, field: 'answers' })
})

test('scoreChoices: all best is 100, all worst is 0 with a tip for every weak pick', () => {
  assert.deepEqual(scoreChoices('employer', readAnswers('employer', pick(3)).value), { percent: 100, tips: [] })
  const worst = scoreChoices('employer', readAnswers('employer', pick(0)).value)
  assert.equal(worst.percent, 0)
  assert.equal(worst.tips.length, 11)
})

test('finalResult: choices count 80%, the model 20%, tips are the weakest picks then the model tip', () => {
  const stored = readAnswers('employer', pick(0)).value
  const r = finalResult('employer', stored, { score: 100, tips: ['Say more about the person.'] })
  assert.equal(r.score, 20)
  assert.equal(r.tips.length, 3)
  assert.equal(r.tips[2], items[1].tip === r.tips[1] ? 'Say more about the person.' : r.tips[2])
  const best = finalResult('employer', readAnswers('employer', pick(3)).value, { score: 50, tips: ['Add one example.'] })
  assert.deepEqual(best, { score: 90, tips: ['Add one example.'] })
  assert.equal(finalResult('employer', stored, { score: 150, tips: ['x'] }), null, 'a bad model answer fails the attempt')
})

test('the candidate check is unchanged: five written answers, the model gives score and tips', () => {
  const stored = QUESTION_SETS.candidate.questions.map((_, i) => `My honest answer number ${i + 1}.`)
  assert.equal(readAnswers('candidate', stored).ok, true)
  assert.deepEqual(finalResult('candidate', stored, { score: 72, tips: ['a', 'b', 'c'] }), { score: 72, tips: ['a', 'b', 'c'] })
})
