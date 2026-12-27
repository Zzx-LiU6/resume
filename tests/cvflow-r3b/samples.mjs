import { readFileSync } from 'node:fs';
import fixtures from '../cvflow-r0/fixtures/resumes.cjs';
import draft from '../cvflow-r0/fixtures/draft-v1.cjs';

const { fixture, tr } = fixtures;
const { stored } = draft;
const photo = 'data:image/png;base64,' + readFileSync(new URL('../cvflow-r0/fixtures/synthetic-photo.png', import.meta.url)).toString('base64');
const themes = ['classic', 'blue', 'gray', 'dark', 'mint', 'coffee', 'sky', 'minimal'];
const samples = {};

function add(name, group, data, settings = {}, expected = {}) {
  samples[name] = { group, draft: stored(data, settings), expected };
}

for (const lang of ['zh', 'en']) {
  for (const layout of ['split', 'stacked']) {
    const data = tr[lang].fixture();
    data.internship = [];
    data.project = [];
    data.campus = [];
    data.awards = [];
    data.evaluation = '';
    add(`ordinary-${lang}-${layout}`, lang === 'zh' ? 'A01' : 'A02', data, { lang, layout }, {
      pages: 1, markers: [data.personal.fullName, data.education[0].school, data.skills[0].desc],
      photos: 0, split: layout === 'split',
    });
  }
}

const mixed = fixture();
mixed.intro = 'Mixed & <tag> “—” 合成 résumé\nSecondMixedLine';
add('mixed', 'A03', mixed, { lang: 'en', layout: 'stacked' }, {
  pages: 1, markers: [mixed.intro, 'Honors & Awards', 'Feb 2023'],
});

const auditLong = fixture();
auditLong.intro = Array.from({ length: 48 }, (_, i) =>
  'LINE' + (i + 1).toString().padStart(3, '0') + ' 长文本 Synthetic paragraph marker. The final statement should remain visible.').join('\n');
const historyIds = Array.from({ length: 45 }, (_, i) => 'ENTRY' + (i + 1).toString().padStart(3, '0'));
auditLong.work = historyIds.map((id) => ({
  ...auditLong.work[0], id, org: id + ' 合成组织',
  bullets: ['Mixed 简历 text & angles <abc>. '.repeat(5), 'A second text line. '.repeat(5)],
}));
auditLong.evaluation = 'LastSectionMarker';
add('r0-04-long', 'A04', auditLong, { themeId: 'blue', fontScale: 1.3 }, {
  markers: ['合成 Alice', 'LINE048', ...historyIds, 'LastSectionMarker'], split: true, multi: true,
  order: ['自我介绍', '工作经历', 'ENTRY001', 'ENTRY045', 'LastSectionMarker'],
  keepWith: [['工作经历', 'ENTRY001']],
});

const nearLimit = tr.zh.fixture();
nearLimit.work = Array.from({ length: 8 }, (_, i) => ({
  ...nearLimit.work[0], id: `normal${i}`, org: `普通履历 ${i + 1}`,
  bullets: ['完成常规项目并维护文档。'.repeat(3), '参与质量检查并交接成果。'.repeat(3)],
}));
add('ordinary-extended-split', 'A04', nearLimit, { fontScale: 1.2 }, {
  markers: ['合成姓名', '普通履历 1', '普通履历 8', nearLimit.evaluation], split: true,
});

const longItem = tr.en.fixture();
const paragraph = Array.from({ length: 70 }, (_, i) =>
  `ParagraphLine${String(i + 1).padStart(3, '0')} Mixed 文本 & content, with an explicit line break.`).join('\n');
longItem.work = [{ ...longItem.work[0], org: 'LongEntryStart', bullets: [paragraph, 'LongEntryTail'], role: 'Long Role' },
  { ...longItem.work[0], id: 'shortAfter', org: 'ShortEntryStart', bullets: ['ShortEntryTail'] }];
longItem.project[0].intro = paragraph.replaceAll('ParagraphLine', 'ProjectLine') + '\nProjectParagraphTail';
longItem.evaluation = 'EvaluationEnd';
for (const layout of ['split', 'stacked']) {
  add(`long-entry-${layout}`, 'A05', longItem, { lang: 'en', layout, fontScale: 1.3 }, {
    multi: true, split: layout === 'split',
    markers: ['LongEntryStart', 'ParagraphLine001', 'ParagraphLine070', 'LongEntryTail', 'ShortEntryStart', 'ShortEntryTail',
      'ProjectLine001', 'ProjectLine070', 'ProjectParagraphTail', 'EvaluationEnd'],
    keepWith: [['Work Experience', 'LongEntryStart'], ['ShortEntryStart', 'ShortEntryTail'], ['Project Experience', 'ProjectLine001']],
    crossPage: [['LongEntryStart', 'LongEntryTail'], ['ProjectLine001', 'ProjectParagraphTail']],
  });
}

for (const themeId of themes) {
  for (const background of [true, false]) {
    const data = fixture();
    add(`theme-${themeId}-${background ? 'on' : 'off'}`, 'A06', data, { themeId, layout: themeId === 'dark' ? 'split' : 'stacked' }, {
      pages: 1, markers: [data.personal.fullName, data.intro, 'SkillDetailMarker', data.evaluation], background,
      dark: themeId === 'dark', split: themeId === 'dark',
    });
  }
}

for (const background of [true, false]) {
  const data = fixture();
  add(`r0-08-dark-${background ? 'on' : 'off'}`, 'A06', data, { themeId: 'dark', layout: 'stacked' }, {
    pages: 1, markers: [data.personal.fullName, data.intro, 'SkillDetailMarker', data.evaluation], background, dark: true,
  });
}

const auditContact = fixture();
Object.assign(auditContact.personal, {
  fullName: 'NAME' + 'LongName'.repeat(22) + 'ENDNAME',
  email: 'MAIL' + 'LongEmailSegment'.repeat(16) + '@example.test',
  phone: '+1' + '2025550107'.repeat(10) + '999',
  jobIntention: 'https://example.test/' + 'long-link-segment'.repeat(18) + '/LINKEND',
  photo,
});
add('r0-07-photo', 'A07/A08', auditContact, {}, {
  markers: ['ENDNAME', '@example.test', '5550107999', 'LINKEND', 'SkillDetailMarker'], photos: 1, split: true, checkWrap: true,
});

const longContact = structuredClone(auditContact);
longContact.personal.fullName += '超长中文合成姓名'.repeat(13) + '姓名尾部';
longContact.intro = 'NoSpaces' + 'UnbrokenContent'.repeat(75) + 'NO_SPACE_TAIL\n中文和 English & <tag>';
longContact.skills[0].desc = 'VeryLongSkill'.repeat(30) + 'SKILL_TAIL';
for (const layout of ['split', 'stacked']) {
  for (const showPhoto of [true, false]) {
    add(`long-contact-${layout}-${showPhoto ? 'photo' : 'no-photo'}`, 'A07/A08', longContact,
      { lang: 'en', layout, showPhoto, fontScale: 1.3 }, {
        markers: ['ENDNAME', '姓名尾部', auditContact.personal.email, auditContact.personal.phone, auditContact.personal.jobIntention, 'NO_SPACE_TAIL', 'SKILL_TAIL'],
        photos: Number(showPhoto), split: layout === 'split', checkWrap: true,
      });
  }
}

const hidden = fixture();
hidden.work[0].org = 'HiddenWorkMarker';
hidden.internship = [];
hidden.project[0].intro = 'ShownWithoutHeading';
hidden.skills = [{ id: 'empty', name: '', desc: ' ' }];
const hiddenState = stored(hidden).state;
const sections = hiddenState.sections.map((s) => ({
  ...s, visible: s.type !== 'work',
  ...({ intro: { title: { zh: '自订简介', en: 'Custom Profile', visible: true } },
    project: { title: { zh: '', en: 'HiddenHeading', visible: false } } }[s.type]),
}));
add('settings', 'A09/A10', hidden, { sections, showBirthDate: true }, {
  markers: ['Custom Profile', 'ShownWithoutHeading', 'Birth month: Feb 1999', 'Feb 2023'],
  absent: ['HiddenWorkMarker', 'HiddenHeading', 'Professional Skills', 'Internship Experience', 'DeletedInternMarker'],
  order: ['Education', 'Custom Profile', 'ShownWithoutHeading'], settings: true, split: true,
});
add('mobile-print', 'A11/A12', tr.en.fixture(), { lang: 'en', fontScale: 0.8, layout: 'stacked' }, {
  pages: 1, markers: ['Synthetic Name', 'Synthetic Evaluation'], mobile: true, repeat: true,
});

export default samples;
