const { test } = require('node:test');
const assert = require('node:assert/strict');
const stock = require('../stock.js');

const items = [
  { id: 'full', label: '33 kg Rot', section: 'Voll' },
  { id: 'empty', label: '33 kg Rot', section: 'Leer' },
];

test('Minimum is independent of previous count; equality meets minimum', () => {
  const context = { minimums: { full: 3 }, previous: { counts: { full: 5 } } };
  const [item] = stock.assess(items, { full: 3 }, context);
  assert.equal(item.shortage, 0);
  assert.equal(item.difference, -2);
  assert.match(stock.minimumText(item), /erreicht/);
  assert.match(stock.comparison(item), /Veränderung: -2/);
});

test('Shortage includes exact reorder quantity; empty bottles never trigger minimum', () => {
  const result = stock.assess(items, { full: 2, empty: 0 }, {
    minimums: { full: 5, empty: 10 }, previous: { counts: { full: 1, empty: 4 } },
  });
  assert.equal(result[0].shortage, 3);
  assert.equal(result[0].difference, 1);
  assert.match(stock.comparison(result[0]), /Veränderung: \+1/);
  assert.equal(result[1].minimum, null);
  assert.equal(result[1].shortage, 0);
});

test('Missing minimum or previous value is unknown, explicit zero remains valid', () => {
  const [unset] = stock.assess(items, {}, { minimums: {}, previous: null });
  assert.equal(unset.minimum, null);
  assert.equal(unset.previous, null);
  assert.equal(unset.difference, null);
  assert.equal(unset.shortage, 0);
  const [zero] = stock.assess(items, { full: 0 }, { minimums: { full: 0 }, previous: { counts: { full: 0 } } });
  assert.equal(zero.minimum, 0);
  assert.equal(zero.previous, 0);
  assert.equal(zero.difference, 0);
  assert.equal(zero.shortage, 0);
});

test('Invalid stored thresholds are not interpreted as minimums', () => {
  for (const value of [-1, 1.5, '3', '', null, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(stock.quantity(value), null);
  }
});
