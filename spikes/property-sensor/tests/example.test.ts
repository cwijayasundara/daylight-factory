// V1 evidence: example-based tests, in the style the factory's trace matrix maps today.
// Deliberately written the way a plausible [test] AC is: concrete inputs, no boundary exploration.
// All five tests pass on the buggy src/bugs.ts — that blindness is the point of the experiment.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampAll, parseRange, chunk, slugify, movingAverage } from '../src/bugs.ts';

test('clampAll keeps values inside the box', () => {
  assert.deepEqual(clampAll([-5, 3, 7], 0, 10), [0, 3, 7]);
  assert.deepEqual(clampAll([0, 10], 0, 10), [0, 10]);
});

test('parseRange reads a positive range', () => {
  assert.deepEqual(parseRange('2-5'), [2, 5]);
  assert.deepEqual(parseRange('0-9'), [0, 9]);
});

test('chunk splits even lengths exactly', () => {
  assert.deepEqual(chunk([1, 2, 3, 4], 2), [[1, 2], [3, 4]]);
  assert.deepEqual(chunk([1, 2, 3, 4, 5, 6], 3), [[1, 2, 3], [4, 5, 6]]);
});

test('slugify lowercases and separates words', () => {
  assert.equal(slugify('Hello World'), 'hello-world');
  assert.equal(slugify('Code 123'), 'code-123');
  assert.equal(slugify('x---y'), 'x-y');
});

test('movingAverage over a full window', () => {
  assert.deepEqual(movingAverage([2, 4, 6], 3), [4]);
  assert.deepEqual(movingAverage([2, 4, 6, 8], 2), [3, 5, 7]);
});
