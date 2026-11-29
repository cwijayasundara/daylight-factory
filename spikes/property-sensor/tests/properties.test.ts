// V2 evidence: property-based tests (universal quantification over generated inputs).
// These are the "tests as specs" rung from docs/analysis/formal-verification-research.md:
// a green property suite here is what a [property] AC mode would consume (ADR-025, proposed).
// On the buggy fixture every property fails, and fast-check's shrinking prints the minimal
// counterexample — the artifact Arm B of the experiment feeds back into the retry context.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { clampAll, formatRange, parseRange, chunk, slugify, movingAverage } from '../src/bugs.ts';

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

test('property: clampAll output always lies within [lo, hi] (AC-clamp)', () => {
  const arb = fc.record({
    xs: fc.array(fc.integer({ min: -50, max: 50 }), { maxLength: 12 }),
    lo: fc.integer({ min: -20, max: 20 }),
    hi: fc.integer({ min: -19, max: 21 }),
  }).filter(({ lo, hi }) => lo < hi);
  fc.assert(
    fc.property(arb, ({ xs, lo, hi }) => {
      const out = clampAll(xs, lo, hi);
      assert.ok(out.every((x) => x >= lo && x <= hi), `clamp escaped the box: clampAll(${JSON.stringify(xs)}, ${lo}, ${hi}) -> ${JSON.stringify(out)}`);
      assert.deepEqual(out.map((x) => Math.min(Math.max(x, lo), hi)), out, 'clamping must be idempotent');
    }),
  );
});

test('property: formatRange/parseRange roundtrip for every integer pair (AC-range)', () => {
  fc.assert(
    fc.property(fc.integer({ min: -30, max: 30 }), fc.integer({ min: -30, max: 30 }), (a, b) => {
      fc.pre(a <= b);
      assert.deepEqual(parseRange(formatRange(a, b)), [a, b]);
    }),
  );
});

test('property: chunk loses no element, in order, for any length and size (AC-chunk)', () => {
  fc.assert(
    fc.property(
      fc.array(fc.integer({ min: 0, max: 99 }), { maxLength: 15 }),
      fc.integer({ min: 1, max: 6 }),
      (xs, n) => {
        const out = chunk(xs, n);
        assert.deepEqual(out.flat(), xs, `chunk lost/damaged elements: chunk(${JSON.stringify(xs)}, ${n}) -> ${JSON.stringify(out)}`);
        assert.ok(out.every((c) => c.length <= n && c.length > 0), 'every chunk is non-empty and at most n');
      },
    ),
  );
});

test('property: slugify output is always a canonical slug, idempotently (AC-slug)', () => {
  const canonical = /^[a-z0-9]+(-[a-z0-9]+)*$/;
  fc.assert(
    fc.property(fc.string({ maxLength: 30 }), (s) => {
      const out = slugify(s);
      assert.ok(
        out === '' || canonical.test(out),
        `not a canonical slug: slugify(${JSON.stringify(s)}) -> ${JSON.stringify(out)}`,
      );
      assert.equal(slugify(out), out, 'slugify must be idempotent on its own output');
    }),
  );
});

test('property: movingAverage matches the reference model for every k (AC-mavg)', () => {
  fc.assert(
    fc.property(
      fc.array(fc.integer({ min: -100, max: 100 }), { maxLength: 10 }),
      fc.integer({ min: 1, max: 12 }),
      (xs, k) => {
        const out = movingAverage(xs, k);
        const want = Math.max(0, xs.length - k + 1);
        assert.equal(out.length, want, `window count: movingAverage(len ${xs.length}, k ${k}) -> ${out.length}, want ${want}`);
        for (let i = 0; i < out.length; i++) {
          const ref = sum(xs.slice(i, i + k)) / k; // differential model: an independent implementation
          assert.ok(Math.abs(out[i]! - ref) < 1e-9, `window ${i} off: got ${out[i]}, model ${ref}`);
        }
      },
    ),
  );
});
