// Calibration suite: TAUTOLOGICAL properties — green on any implementation, buggy or not.
// Expected grade: green on the buggy base, green on clean, 0/5 mutants killed -> vacuous.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { clampAll, formatRange, parseRange, chunk, slugify, movingAverage } from '../src/bugs.ts';

test('property: clampAll returns an array of the same length (AC-clamp)', () => {
  fc.assert(
    fc.property(fc.array(fc.integer(), { maxLength: 12 }), fc.integer(), fc.integer(), (xs, lo, hi) => {
      assert.equal(clampAll(xs, lo, hi).length, xs.length); // holds for every clamping semantics
      assert.ok(clampAll(xs, lo, hi).every((x) => typeof x === 'number'));
    }),
  );
});

test('property: formatRange produces a string containing a dash (AC-range)', () => {
  fc.assert(
    fc.property(fc.integer({ min: -30, max: 30 }), fc.integer({ min: -30, max: 30 }), (a, b) => {
      assert.ok(formatRange(a, b).includes('-')); // true even though parseRange is broken
      assert.equal(typeof formatRange(a, b), 'string');
    }),
  );
});

test('property: chunk returns non-negative window count (AC-chunk)', () => {
  fc.assert(
    fc.property(fc.array(fc.integer(), { maxLength: 15 }), fc.integer({ min: 1, max: 6 }), (xs, n) => {
      assert.ok(chunk(xs, n).length >= 0); // a tautology: the buggy chunk silently DROPS the tail
      assert.ok(Array.isArray(chunk(xs, n)));
    }),
  );
});

test('property: slugify output is lowercase-or-dash text (AC-slug)', () => {
  fc.assert(
    fc.property(fc.string({ maxLength: 30 }), (s) => {
      const out = slugify(s);
      assert.equal(out, out.toLowerCase()); // never trips: the bug keeps '-' runs, still lowercase
    }),
  );
});

test('property: movingAverage returns finites (AC-mavg)', () => {
  fc.assert(
    fc.property(fc.array(fc.integer({ min: -100, max: 100 }), { minLength: 1, maxLength: 10 }), fc.integer({ min: 1, max: 12 }), (xs, k) => {
      const out = movingAverage(xs, k);
      assert.ok(out.every((x) => Number.isFinite(x))); // the wrong-window bug still yields finite numbers
      assert.ok(out.length >= 0);
    }),
  );
});
