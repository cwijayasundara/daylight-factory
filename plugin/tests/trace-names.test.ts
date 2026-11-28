import test from 'node:test';
import assert from 'node:assert/strict';
import { matrix, parseTap } from '../src/trace.ts';

test('trace: pytest names with no separator (test_ac7_...) count for their AC, and never for a longer AC number', () => {
  const spec = '- **AC-1** [test] one\n- **AC-7** [test] window\n- **AC-10** [test] ten\n';
  const out = 'tests/test_window.py::test_ac7_window_starts_48h_ago PASSED\ntests/test_x.py::test_ac70_other PASSED\ntests/test_y.py::test_ac10_ten FAILED\n';
  const rows = Object.fromEntries(matrix(spec, parseTap(out)).map((r) => [r.ac, r]));
  assert.equal(rows['AC-7'].result, 'PASS');
  assert.deepEqual(rows['AC-7'].tests.length, 1, 'test_ac70_other is not an AC-7 test');
  assert.equal(rows['AC-1'].result, 'NO TEST', 'test_ac10_ten is not an AC-1 test');
  assert.equal(rows['AC-10'].result, 'FAIL');
});
