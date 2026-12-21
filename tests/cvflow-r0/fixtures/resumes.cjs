const date = {start:'2023-02',end:'2024-06',untilNow:false};
const tr = {
 zh:['合成姓名','合成简介','合成院校','合成公司','合成实习','合成项目','合成社团','合成技能','合成奖项','合成评价'],
 en:['Synthetic Name','Synthetic Intro','Synthetic School','Synthetic Company','Synthetic Intern','Synthetic Project','Synthetic Club','Synthetic Skill','Synthetic Award','Synthetic Evaluation'],
 mix:['合成 Alice','合成 Intro & <tag> “—”','合成 School','合成 Company','合成 Intern','合成 Project','合成 Club','合成 Skill','合成 Award','合成 Evaluation']
};
function fixture(lang='mix') {
 const a=tr[lang];
 const exp=(i,n)=>({id:i,org:n,role:'Role甲',...date,bullets:['Bullet & <angle> 甲','Second line']});
 return {personal:{fullName:a[0],gender:'X',birthDate:'1999-02',phone:'+1 202 555 0107',email:'synthetic@example.test',city:'Test City',jobIntention:'Test role',photo:''},intro:a[1],education:[{id:'e1',school:a[2],major:'Math',degree:'BS',gpa:'3.14',courses:'Course Alpha',...date}],work:[{...exp('w1',a[3]),untilNow:true}],internship:[exp('i1',a[4])],project:[{id:'p1',name:a[5],role:'Test Role',intro:'Project description',skills:'Outcomes Marker',...date}],campus:[exp('c1',a[6])],skills:[{id:'s1',name:a[7],desc:'SkillDetailMarker'}],awards:[{id:'a1',name:a[8],issuer:'Test Issuer',date:'2024-06'}],evaluation:a[9]};
}
for (const language of ['zh','en']) {
 const get = fixture.bind(null, language);
 tr[language].fixture = () => {
  const d=get();
  for (const section of ['work','internship','campus']) {
   d[section][0].role = language==='en'?'Test Engineer':'测试工程师';
   d[section][0].bullets = language==='en'?['First task','Second task']:['第一项任务','第二项任务'];
  }
  const translations=language==='en'?{}:{degree:'学士',major:'数学',courses:'合成课程'};
  Object.assign(d.education[0],translations);
  Object.assign(d.project[0],language==='en'?{}:{role:'测试角色',intro:'合成项目描述',skills:'合成项目成果'});
  Object.assign(d.personal,language==='en'?{gender:'X'}:{gender:'女',city:'合成城市',jobIntention:'测试岗位'});
  return d;
 };
}

module.exports = { fixture, tr, evaluation: require('./ai-evaluation.json') };
