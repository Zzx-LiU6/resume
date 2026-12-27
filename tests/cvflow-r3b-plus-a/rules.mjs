import assert from 'node:assert/strict';
import test from 'node:test';
import { projectResume } from '../../lib/resume-display.ts';
import { resumeExportFilename } from '../../lib/resume-export-filename.ts';
import draft from '../cvflow-r0/fixtures/draft-v1.cjs';
import fixtures from '../cvflow-r0/fixtures/resumes.cjs';

test('email projection removes only a recognized single-address scheme', () => {
  for (const lang of ['zh', 'en']) {
    const inputs = [
      ['synthetic@example.test', 'synthetic@example.test'],
      ['mailto:synthetic@example.test', 'synthetic@example.test'],
      ['  MAILTO:one.two+tag@sub.example.test  ', 'one.two+tag@sub.example.test'],
      ['mailto:a@b.test,c@d.test'], ['mailto:a@b.test?subject=keep'],
      ['mailto:a%2Bb@d.test'], ['mailto:a%40b.test'], ['mailto:a@example.test#fragment'],
      ['mailto:"a,b"@d.test'], ['mailto:a@hostname'], ['mailto:a@bad-.test'],
      ['mailto:张三@example.test'], ['mailto:a..b@example.test'],
      ['mailto:' + 'a'.repeat(65) + '@example.test'], ['mailto:a@example.test\nsecond line'],
    ];
    for (const [input, expected = input] of inputs) {
      const data = fixtures.tr[lang].fixture();
      Object.assign(data.personal, { email: input, phone: 'mailto:phone@example.test', city: 'mailto:city@example.test' });
      const state = draft.state(data, { lang });
      const raw = JSON.stringify(state);
      const contacts = Object.fromEntries(projectResume(state).personal.contacts.map(({ type, text }) => [type, text]));
      assert.equal(contacts.email, expected);
      assert.equal(contacts.phone, data.personal.phone);
      assert.equal(contacts.city, data.personal.city);
      assert.equal(JSON.stringify(state), raw);
    }
  }
});

test('export filenames are safe and keep the requested extension', () => {
  for (const format of ['pdf', 'pptx']) {
    for (const [value, expected] of [
      ['  张三  ', '张三'], [' Jane Smith ', 'Jane Smith'], [' Jane  Smith ', 'Jane  Smith'],
      ['', 'Resume'], [' .  ', 'Resume'], ['<>:"/\\|?*\u0000\u007f\u202e', 'Resume'],
      ['../../ Jane/Smith?.', 'JaneSmith'], ['\ud800A\u0000B\udc00', 'AB'],
      ['👩🏽‍💻 林', '👩🏽‍💻 林'],
    ]) {
      assert.equal(resumeExportFilename(value, format), `CVFlow-${expected}.${format}`);
    }

    const grapheme = '👩🏽‍💻';
    const name = resumeExportFilename(grapheme.repeat(200), format);
    const count = Math.floor((180 - Buffer.byteLength(`CVFlow-.${format}`)) / Buffer.byteLength(grapheme));
    assert.equal(name, `CVFlow-${grapheme.repeat(count)}.${format}`);
    assert.ok(Buffer.byteLength(name) <= 180);
    assert.ok(name.isWellFormed());
    assert.match(resumeExportFilename('张'.repeat(200), format), new RegExp(`^CVFlow-张+\\.${format}$`));
  }
});
