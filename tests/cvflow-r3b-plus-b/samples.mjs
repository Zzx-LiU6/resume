import { readFileSync } from 'node:fs';
import draft from '../cvflow-r0/fixtures/draft-v1.cjs';
import fixtures from '../cvflow-r0/fixtures/resumes.cjs';

export const types = draft.state(fixtures.fixture()).sections.map(({ type }) => type);
export const themes = ['classic', 'blue', 'gray', 'dark', 'mint', 'coffee', 'sky', 'minimal'];
export const defaultLeft = ['skills', 'awards'];
export const photo = 'data:image/png;base64,' + readFileSync(new URL('../cvflow-r0/fixtures/synthetic-photo.png', import.meta.url)).toString('base64');

export function sample({ lang = 'en', layout = 'split', themeId = 'classic', left = defaultLeft, data = fixtures.fixture(lang) } = {}) {
  const saved = draft.stored(data, { lang, layout, themeId, showBirthDate: true });
  if (left !== null) {
    saved.state.sections = saved.state.sections.map((entry) => ({
      ...entry, column: left.includes(entry.type) ? 'left' : 'right',
    }));
  }
  return saved;
}

function markers(data) {
  return [data.intro, data.education[0].school, data.work[0].org, data.internship[0].org, data.project[0].name,
    data.campus[0].org, data.skills[0].name, data.skills[0].desc, data.awards[0].name, data.evaluation];
}

function regular(settings, expected = {}) {
  const saved = sample(settings);
  const { data } = saved.state;
  const name = data.personal.fullName;
  return { saved, expected: { markers: [name, ...markers(data), 'synthetic@example.test'], absent: ['mailto:'], ...expected } };
}

function longExperience(stem, size) {
  const lines = Array.from({ length: size }, (_, i) =>
    `${stem}${String(i + 1).padStart(3, '0')} 独立合成经历验证。Selectable content for a long résumé.`);
  return {
    text: lines.join('\n') + '\n' + stem + 'Tail',
    tokens: lines.map((line) => line.split(' ')[0]).concat(stem + 'Tail'),
  };
}

function stress(left, right) {
  const data = fixtures.fixture('en');
  const work = longExperience('LeftWork', 52);
  const project = longExperience('RightProject', 125);
  data.work[0].org = 'LeftWorkStart';
  data.project[0].name = 'RightProjectStart';
  if (left) data.work[0].bullets = [work.text, 'WorkBulletEnd'];
  if (right) data.project[0].intro = project.text;
  const saved = sample({ data, left: ['work', 'skills', 'awards'] });
  saved.state.fontScale = 1.3;
  return {
    saved,
    expected: {
      split: true, multi: true,
      markers: [...markers(data), ...(left ? [...work.tokens, 'WorkBulletEnd'] : []), ...(right ? project.tokens : [])],
      columns: { LeftWorkStart: 'left', RightProjectStart: 'right', ...(left ? { LeftWorkTail: 'left' } : {}),
        ...(right ? { RightProjectTail: 'right' } : {}) },
      keepWith: [
        ['Work Experience', 'LeftWorkStart'], ['Project Experience', 'RightProjectStart'],
        ...(left ? [['LeftWorkStart', work.tokens[0]]] : []),
        ...(right ? [['RightProjectStart', project.tokens[0]]] : []),
      ],
      crossPage: [...(left ? [['LeftWorkStart', 'LeftWorkTail']] : []), ...(right ? [['RightProjectStart', 'RightProjectTail']] : [])],
      unique: [...(left ? work.tokens : []), ...(right ? project.tokens : [])],
    },
  };
}

const leftData = fixtures.fixture('mix');
leftData.personal.photo = photo;
leftData.personal.fullName = 'SyntheticName'.repeat(13) + '姓名尾部';
leftData.personal.email = 'LongEmail'.repeat(10) + '@example.test';
leftData.personal.phone = '+1' + '2025550117'.repeat(10) + '999';
leftData.education[0].school = 'LongSchoolName'.repeat(12) + '院校尾部';
leftData.work[0].role = 'ContinuousRole'.repeat(14) + 'RoleTail';
leftData.work[0].org = 'MixedOrg'.repeat(14) + 'OrgTail';
leftData.work[0].start = '120023-02';
leftData.work[0].end = '120024-06';
leftData.work[0].untilNow = false;
leftData.evaluation = 'ContinuousBody'.repeat(94) + 'BodyTail';
leftData.project[0].name = 'MixedProject'.repeat(14) + 'ProjectTail';
leftData.skills.push({ id: 'long-skill', name: 'ContinuousSkillName'.repeat(8), desc: 'ContinuousSkill'.repeat(55) + 'SkillTail' });
const allLeft = sample({ data: leftData, left: types });
allLeft.state.fontScale = 1.3;
allLeft.state.sections.find(({ type }) => type === 'education').title = {
  en: 'Detailed Academic Credentials and Qualifications', zh: '', visible: true,
};

const noPersonal = fixtures.fixture('en');
Object.assign(noPersonal.personal, Object.fromEntries(Object.keys(noPersonal.personal).map((field) => [field, ''])));
const filtered = sample({ data: noPersonal, left: ['intro', 'skills', 'evaluation'] });
filtered.state.data.evaluation = '';
filtered.state.sections.find(({ type }) => type === 'intro').visible = false;
filtered.state.sections.find(({ type }) => type === 'skills').title = { visible: false, en: 'HiddenMarker', zh: '' };

export const pdfSamples = {
  'ordinary-zh': regular({ lang: 'zh' }, { split: true, pages: 1 }),
  'ordinary-en': regular({}, { split: true, pages: 1, columns: { 'Synthetic Skill': 'left', 'Synthetic School': 'right' } }),
  'ordinary-stacked': regular({ layout: 'stacked' }, { pages: 1, order: markers(fixtures.fixture('en')).filter((_, i) => i !== 7) }),
  'all-left': { saved: allLeft, expected: {
    split: true, multi: true, photos: 1,
    markers: [...markers(leftData), '姓名尾部', leftData.personal.email, leftData.personal.phone,
      'RoleTail', 'OrgTail', 'ProjectTail', 'SkillTail', 'Feb 120023 – Jun 120024', 'Birth month: Feb 1999'],
    keepWith: [['Detailed Academic Credentials and Qualifications', 'LongSchoolName']],
    columns: { 'RoleTail': 'left', 'SkillTail': 'left', 'BodyTail': 'left' },
  } },
  'legacy-all-right': regular({ left: null }, { split: true, pages: 1, columns: { 'Synthetic Skill': 'right', 'Synthetic School': 'right' } }),
  'left-long': stress(true, false),
  'right-long': stress(false, true),
  'both-long': stress(true, true),
  'filtered-no-personal': { saved: filtered, expected: { split: true, pages: 1,
    markers: ['Synthetic Skill', 'Synthetic School', 'Synthetic Award'], absent: ['Synthetic Intro', 'Professional Skills', 'HiddenMarker'],
    columns: { 'Synthetic Skill': 'left', 'Synthetic School': 'right' } } },
  'historical-no-personal': { saved: sample({ data: noPersonal, left: null }), expected: {
    pages: 1, markers: ['Synthetic Skill', 'Synthetic School'], absent: ['Synthetic Name'],
  } },
  ...Object.fromEntries(themes.map((themeId) => [`theme-${themeId}`, regular({ themeId }, {
    split: true, pages: 1, ...(themeId === 'dark' ? { dark: true } : {}),
  })])),
};
