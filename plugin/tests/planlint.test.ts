import test from 'node:test';
import assert from 'node:assert/strict';
import { lintPlan } from '../src/planlint.ts';
import { generatorContext } from '../src/context.ts';

const T = (id: string, o: object = {}) => ({ id, title: id, acs: ['AC-1'], paths: ['src/' + id + '/'], deps: [], ...o }) as any;
const opts = { protectedGlobs: ['daylight.yaml', '**/rubrics/**', '**/spec.md'], spec: '- **AC-1** returns 1.\n', requiredSensors: ['tests'] };

test('lintPlan: a clean plan has no errors', () => assert.deepEqual(lintPlan([T('a'), T('b')], opts), []));
test('lintPlan: an unknown dependency is an error', () => assert.match(lintPlan([T('a', { deps: ['zz'] })], opts)[0], /depends on unknown task zz/));
test('lintPlan: a dependency cycle is an error', () => assert.match(lintPlan([T('a', { deps: ['b'] }), T('b', { deps: ['a'] })], opts).join(), /cycle/));
test('lintPlan: a task whose paths include a protected file is an error', () => assert.match(lintPlan([T('a', { paths: ['src/a/', 'daylight.yaml'] })], opts)[0], /protected.*daylight\.yaml/));
test('lintPlan: independent tasks with overlapping paths are an error; dependent ones are fine', () => {
  assert.match(lintPlan([T('a', { paths: ['src/'] }), T('b', { paths: ['src/b/'] })], opts)[0], /overlap/);
  assert.deepEqual(lintPlan([T('a', { paths: ['src/'] }), T('b', { paths: ['src/b/'], deps: ['a'] })], opts), []);
});
test('lintPlan: de-duplicating data is not a duplication-sensor AC, code duplication is', () => {
  const ok = '- **AC-1** returns the symbols uppercased, de-duplicated, first-seen order kept; deduplication and duplicate tickers are dropped.\n';
  assert.deepEqual(lintPlan([T('a')], { ...opts, spec: ok }), []);
  const bad = '- **AC-1** the codebase has no code duplication.\n';
  assert.match(lintPlan([T('a')], { ...opts, spec: bad })[0], /AC-1.*duplication.*sensor/);
});
test('lintPlan: "coverage" in a domain sense (a coverage window, news coverage) is not a code-coverage meta AC', () => {
  for (const ac of ['the coverage window starts exactly 48 hours before now', 'news coverage of every vendor is listed', 'a missed day is covered by the next run'])
    assert.deepEqual(lintPlan([T('a', { acs: ['AC-1'] })], { ...opts, spec: '- **AC-1** [test] ' + ac + '.\n' }), [], ac);
  for (const ac of ['line coverage is at least 90%', 'coverage of 85% or more', '90% coverage on src/', 'code coverage does not drop'])
    assert.match(lintPlan([T('a', { acs: ['AC-1'] })], { ...opts, spec: '- **AC-1** ' + ac + '.\n' })[0] ?? '', /coverage.*sensor/, ac);
});
test('lintPlan: a meta AC (coverage, complexity...) with no matching required sensor is an error', () => {
  const spec = '- **AC-1** returns 1.\n- **AC-2** test coverage stays above 80%.\n';
  assert.match(lintPlan([T('a', { acs: ['AC-1', 'AC-2'] })], { ...opts, spec })[0], /AC-2.*coverage.*sensor/);
  assert.deepEqual(lintPlan([T('a', { acs: ['AC-1', 'AC-2'] })], { ...opts, spec, requiredSensors: ['tests', 'coverage'] }), []);
});

test('generatorContext: carries AC text, sensor limits and conventions', () => {
  const c = generatorContext(T('a', { acs: ['AC-1'] }), { spec: '- **AC-1** returns 1 when imported.\n- **AC-2** other.\n', sensors: { coverage_min: 80, complexity_max: 10, duplication_max: 0.8 }, conventions: 'use tabs' });
  assert.match(c, /AC-1: returns 1 when imported/); assert.doesNotMatch(c, /AC-2/);
  assert.match(c, /coverage.*80/); assert.match(c, /complexity.*10/); assert.match(c, /use tabs/);
});
test('generatorContext: no conventions section when none exist', () => assert.doesNotMatch(generatorContext(T('a'), { spec: '', sensors: {}, conventions: '' }), /Conventions/));

// bh11 corpus (open item a): AC-17 spanned t3 (Dockerfile) and t1 (src/main.ts port default); the evaluator graded t3 against behaviour another task owns
const P = (id: string, acs: string[], paths: string[], deps: string[] = []) => ({ id, title: id, acs, paths, deps }) as any;
test('lintPlan: an AC whose text names a file another task owns is an error: one owner or split it', () => {
  const spec = '- **AC-1** [test] the handler parses the JSON body.\n- **AC-17** [run] the Dockerfile builds and src/main.ts defaults the server to PORT 8081.\n';
  const errs = lintPlan([P('t1', ['AC-1'], ['src/']), P('t3', ['AC-17'], ['Dockerfile', 'docker-compose.yml'], ['t1'])], { ...opts, spec });
  assert.ok(errs.some((e) => /AC-17.*src\/main\.src|AC-17.*src\/main\.ts.*t1/.test(e)), errs.join(' | '));
  const split = '- **AC-1** [test] the handler parses the JSON body.\n- **AC-17** [run] the Dockerfile builds the image.\n- **AC-18** [test] src/main.ts defaults the server to PORT 8081.\n';
  assert.deepEqual(lintPlan([P('t1', ['AC-1', 'AC-18'], ['src/']), P('t3', ['AC-17'], ['Dockerfile', 'docker-compose.yml'], ['t1'])], { ...opts, spec: split }), []);
});
