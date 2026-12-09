import test from 'node:test'
import assert from 'node:assert/strict'
import { CHART_COLORS, groupedBars, horizontalBars, stackedBars } from '../svg-charts'

test('κάθε γράφημα βγάζει ένα <svg> με τις τιμές μέσα', () => {
  const svg = groupedBars(['Δε', 'Τρ'], [{ name: 'Α', color: CHART_COLORS.blue, v: [2, 3] }])
  assert.match(svg, /^<svg/)
  assert.ok(svg.includes('>3<'))
  assert.ok(horizontalBars([{ label: 'Χ', v: 7 }]).includes('>7<'))
  assert.ok(stackedBars([{ label: 'Χ', a: 4, b: 2 }]).includes('2 αναπ.'))
})

test('κενή είσοδος δεν σκάει και δεν παράγει NaN', () => {
  for (const svg of [groupedBars([], []), horizontalBars([]), stackedBars([])]) {
    assert.match(svg, /^<svg/)
    assert.ok(!svg.includes('NaN'))
    assert.ok(!svg.includes('Infinity'))
  }
})

test('σειρά με μόνο μηδενικά δεν παράγει NaN', () => {
  const svg = groupedBars(['α'], [{ name: 'Α', color: CHART_COLORS.blue, v: [0] }])
  assert.ok(!svg.includes('NaN'))
})

test('ετικέτες με < και & γίνονται escape', () => {
  const svg = horizontalBars([{ label: 'A & <b>', v: 1 }])
  assert.ok(svg.includes('&amp;'))
  assert.ok(!svg.includes('<b>'))
})
