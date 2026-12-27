import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import draft from '../cvflow-r0/fixtures/draft-v1.cjs';
import fixtures from '../cvflow-r0/fixtures/resumes.cjs';
import { boldRuns, normalizedText, rawBold, rebaseBold, toggleBold, validBold, wholeGraphemes } from '../../lib/resume-bold.ts';
import { applyEdits, clearsBold, collectTargets, hasEditConflict, prepareEdits } from '../../lib/ai-edits.ts';
import { projectResume } from '../../lib/resume-display.ts';

registerHooks({ resolve(specifier, context, next) {
  return next(['./resume-mock', './resume-types', './resume-bold'].includes(specifier) ? specifier + '.ts' : specifier, context);
} });
const { DRAFT_KEY, DRAFT_VERSION, parseBackup, serializeBackup } = await import('../../lib/resume-draft.ts');
const r = (start, end) => ({ start, end });
const edit = (start, end, inputType = 'insertText') => ({ start, end, inputType });
const marked = (text, ranges) => boldRuns(text, ranges).filter((run) => run.bold).map((run) => run.text);

test('toggle merges adjacent ranges, handles mixed selections and splits existing ranges', () => {
  assert.deepEqual(toggleBold([], { ...r(2, 5), value: 'selection-only data' }), [r(2, 5)]);
  assert.deepEqual(toggleBold([r(2, 5)], r(4, 8)), [r(2, 8)]);
  assert.deepEqual(toggleBold([r(2, 5)], r(5, 7)), [r(2, 7)]);
  assert.deepEqual(toggleBold([r(2, 8)], r(4, 5)), [r(2, 4), r(5, 8)]);
  assert.deepEqual(toggleBold([r(2, 5)], r(2, 5)), []);
});

test('native offsets preserve edits around a range, disambiguate repeats and clear full replacements', () => {
  const format = [r(2, 6)];
  for (const [value, operation, expected] of [
    ['!abcdefgh', edit(0, 0), [r(3, 7)]],
    ['ab!cdefgh', edit(2, 2), [r(3, 7)]],
    ['abcdef!gh', edit(6, 6), [r(2, 6)]],
    ['abc!defgh', edit(3, 3), [r(2, 7)]],
    ['abcefgh', edit(4, 4, 'deleteContentBackward'), [r(2, 5)]],
    ['abXZh', edit(2, 7), []],
    ['new', edit(0, 8), []],
  ]) assert.deepEqual(rebaseBold('abcdefgh', value, format, operation), expected);
  assert.deepEqual(rebaseBold('0123456789', '012X789', [r(1, 4), r(6, 9)], edit(3, 7)), [r(1, 3), r(4, 6)]);
  assert.deepEqual(rebaseBold('aaaa', 'aaa', [r(2, 4)], edit(1, 1, 'deleteContentBackward')), [r(1, 3)]);
  assert.deepEqual(rebaseBold('aaaa', 'aaa', [r(2, 4)]), []);
});

test('grapheme boundaries and CRLF offsets round-trip without changing raw data', () => {
  const text = '中👩🏽‍💻e\u0301\r\n末';
  assert.deepEqual(wholeGraphemes(text, 2, 3), r(1, 8));
  assert.equal(validBold(text, [r(1, 2)]), false);
  assert.equal(validBold(text, [r(8, 9)]), false);
  assert.deepEqual(rawBold(text, normalizedText(text, [r(8, text.length)]).ranges), [r(8, text.length)]);
  assert.deepEqual(rebaseBold('ab', 'a\u0301b', [r(0, 1)], edit(1, 1)), []);
});

test('strict v1 schema accepts historical backups and rejects malformed or unrelated bold data', () => {
  assert.equal(DRAFT_KEY, 'cvflow.resume.draft.v1');
  assert.equal(DRAFT_VERSION, 1);
  const state = draft.state(fixtures.fixture('en'));
  const envelope = { schemaVersion: 1, exportedAt: '2026-01-03T00:00:00.000Z', state };
  assert.deepEqual(parseBackup(JSON.stringify(envelope)), envelope);
  state.data.intro = '**Excel** e\u0301 <b>x</b>';
  state.data.introBold = [r(2, 7)];
  assert.deepEqual(parseBackup(serializeBackup(state, envelope.exportedAt)), envelope);
  for (const change of [
    (s) => { s.data.introBold = [r(10, 11)]; },
    (s) => { s.data.introBold = [r(0, 400)]; },
    (s) => { s.data.introBold = [r(1, 2), r(2, 3)]; },
    (s) => { s.data.introBold = [r(2, 1)]; },
    (s) => { s.data.introBold = []; },
    (s) => { s.data.introBold = 'not a range'; },
    (s) => { s.data.personal.nameBold = [r(0, 1)]; },
    (s) => { s.data.work[0].bulletsBold = [{ index: 20, ranges: [r(0, 1)] }]; },
  ]) {
    const invalid = structuredClone(envelope);
    change(invalid.state);
    assert.throws(() => parseBackup(JSON.stringify(invalid)));
  }
});

test('projection preserves text, trims ranges and handles labels and filtered empty bullets', () => {
  const data = fixtures.fixture('en');
  data.intro = '  **Excel**\r\n<b>test</b>  ';
  data.introBold = [r(4, 9)];
  data.education[0].courses = ' Test ';
  data.education[0].coursesBold = [r(1, 5)];
  data.work[0].bullets = [' ', ' Bold me '];
  data.work[0].bulletsBold = [{ index: 1, ranges: [r(1, 5)] }];
  const state = draft.state(data, { lang: 'en' });
  const raw = JSON.stringify(state);
  const items = Object.fromEntries(projectResume(state).sections.map((s) => [s.type, s]));
  assert.equal(items.intro.text, '**Excel**\n<b>test</b>');
  assert.deepEqual(marked(items.intro.text, items.intro.bold), ['Excel']);
  assert.deepEqual(marked(items.education.entries[0].details.at(-1), items.education.entries[0].detailsBold.at(-1)), ['Test']);
  assert.deepEqual(marked(items.work.entries[0].bullets[0], items.work.entries[0].bulletsBold[0]), ['Bold']);
  assert.equal(JSON.stringify(state), raw);
});

test('AI snapshot compares formatting, keeps unchanged bullet ranges and safely undoes actual writes', () => {
  const data = fixtures.fixture('en');
  data.introBold = [r(0, 4)];
  data.awards[0].nameBold = [r(0, 4)];
  data.work[0].bulletsBold = [{ index: 0, ranges: [r(0, 3)] }, { index: 1, ranges: [r(0, 3)] }];
  const targets = collectTargets(data, draft.state(data).sections);
  assert.ok(!JSON.stringify(targets).match(/bold|award/i));
  const edits = prepareEdits(targets, [
    { section: 'intro', field: 'text', value: 'Replacement' },
    { section: 'work', field: 'bullets', id: 'w1', value: ['Changed task', data.work[0].bullets[1]] },
  ], data);
  assert.ok(edits.every(clearsBold));
  assert.ok(hasEditConflict({ ...data, introBold: [r(1, 4)] }, edits[0]));
  const applied = applyEdits(data, edits);
  assert.equal(applied.data.introBold, undefined);
  assert.deepEqual(applied.data.work[0].bulletsBold, [{ index: 1, ranges: [r(0, 3)] }]);
  assert.deepEqual(applied.data.awards, data.awards);
  const undo = applyEdits(applied.data, applied.applied, true);
  assert.deepEqual(undo.data, data);
  const later = { ...applied.data, introBold: [r(0, 3)] };
  assert.equal(applyEdits(later, applied.applied, true).data.intro, 'Replacement');
});
