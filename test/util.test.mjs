import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePhone, isE164, inCallingWindow, parseArgs, intOption, fmtClock, localDate } from '../lib/util.mjs';

test('normalizePhone: E.164 stays, local 0-prefixed numbers get the country code', () => {
  assert.equal(normalizePhone('+972 50-123-4567'), '+972501234567');
  assert.equal(normalizePhone('050-123-4567'), '+972501234567');
  assert.equal(normalizePhone('(03) 123 4567'), '+97231234567');
  assert.equal(normalizePhone('0501234567', '44'), '+44501234567');
  assert.equal(normalizePhone(''), '');
  assert.equal(normalizePhone(undefined), '');
});

test('isE164', () => {
  assert.ok(isE164('+972501234567'));
  assert.ok(!isE164('0501234567'));
  assert.ok(!isE164('+0501234567'));
  assert.ok(!isE164('+97250'));
  assert.ok(!isE164(undefined));
});

test('inCallingWindow: Israeli business hours, no Shabbat', () => {
  // December: Israel is UTC+2. 2026-12-06 is a Sunday.
  const il = (day, hh, mm = 0) => new Date(Date.UTC(2026, 11, day, hh - 2, mm));
  assert.equal(inCallingWindow(il(6, 8, 59)), false, 'Sun before 09:00');
  assert.equal(inCallingWindow(il(6, 9, 0)), true, 'Sun 09:00');
  assert.equal(inCallingWindow(il(8, 19, 59)), true, 'Tue 19:59');
  assert.equal(inCallingWindow(il(8, 20, 0)), false, 'Tue 20:00');
  assert.equal(inCallingWindow(il(11, 14, 59)), true, 'Fri 14:59');
  assert.equal(inCallingWindow(il(11, 15, 0)), false, 'Fri 15:00');
  assert.equal(inCallingWindow(il(12, 12, 0)), false, 'Saturday');
});

test('parseArgs: positionals, flags, values containing "="', () => {
  const { flags, args } = parseArgs(['place', '+972501234567', 'objective', '--wait', '--cap=300', '--note=a=b']);
  assert.deepEqual(args, ['place', '+972501234567', 'objective']);
  assert.deepEqual(flags, { wait: true, cap: '300', note: 'a=b' });
});

test('intOption: default, bounds, and bare or non-numeric flags', () => {
  const range = { min: 5, max: 120 };
  assert.equal(intOption('--ring', undefined, 35, range), 35);
  assert.equal(intOption('--ring', '40', 35, range), 40);
  assert.throws(() => intOption('--ring', true, 35, range), /--ring/);
  assert.throws(() => intOption('--ring', 'abc', 35, range));
  assert.throws(() => intOption('--ring', '4', 35, range));
  assert.throws(() => intOption('--ring', '12.5', 35, range));
});

test('fmtClock and localDate', () => {
  assert.equal(fmtClock(0), '00:00');
  assert.equal(fmtClock(61_400), '01:01');
  assert.equal(fmtClock(-5), '00:00');
  assert.equal(localDate(Date.UTC(2026, 11, 6, 22, 30)), '2026-12-07', 'after midnight in Israel');
});
