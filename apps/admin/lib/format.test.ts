import { test } from 'node:test';
import assert from 'node:assert/strict';
import { money, since, todayCdmx } from './format.ts';

test('money formatea centavos enteros', () => {
  assert.equal(money(0), '$0.00');
  assert.equal(money(5), '$0.05');
  assert.equal(money(2300), '$23.00');
  assert.equal(money(123456789), '$1,234,567.89');
  assert.equal(money(-150), '-$1.50');
  assert.equal(money(undefined), '$0.00');
});

test('todayCdmx usa la hora de la Ciudad de México (UTC−6)', () => {
  assert.equal(todayCdmx(new Date('2026-12-14T05:59:00Z')), '2026-12-13');
  assert.equal(todayCdmx(new Date('2026-12-14T06:00:00Z')), '2026-12-14');
});

test('since describe la antigüedad', () => {
  const now = Date.parse('2026-12-14T12:00:00Z');
  assert.equal(since('2026-12-14T11:59:40Z', now), 'hace un momento');
  assert.equal(since('2026-12-14T11:57:00Z', now), 'hace 3 min');
  assert.equal(since('2026-12-14T10:55:00Z', now), 'hace 1 h 05 min');
});
