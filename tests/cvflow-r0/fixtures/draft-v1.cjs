const key = 'cvflow.resume.draft.v1';
const sectionIds = ['intro','education','work','internship','project','campus','skills','awards','evaluation'];

function state(data, settings = {}) {
 return {
  data, sections: sectionIds.map(type => ({type, visible:true})),
  themeId:'classic', layout:'split', lang:'zh', fontScale:1, showPhoto:true,
  ...settings,
 };
}

function stored(data, settings) {
 return {schemaVersion:1, savedAt:'2026-01-02T03:04:05.000Z', state:state(data,settings)};
}

module.exports = {key, state, stored};
