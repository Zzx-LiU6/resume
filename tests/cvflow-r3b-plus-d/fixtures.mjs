import { pdfSamples, sample, photo, themes } from '../cvflow-r3b-plus-b/samples.mjs'
import fixtures from '../cvflow-r0/fixtures/resumes.cjs'

const { fixture, tr } = fixtures
const clone=structuredClone
export const samples=Object.fromEntries(Object.entries(pdfSamples).filter(([name])=>!name.startsWith('theme-')).map(([name,value])=>[name,clone(value)]))
samples['zh-stacked']={saved:sample({lang:'zh',layout:'stacked',data:tr.zh.fixture()}),expected:{pages:1}}
samples['en-stacked']={saved:sample({layout:'stacked',data:tr.en.fixture()}),expected:{pages:1}}
for (const theme of themes) {
  const specimen=clone(pdfSamples['right-long'])
  const state=specimen.saved.state
  state.themeId=theme
  state.fontScale=1
  state.lang=theme==='dark'?'zh':'en'
  state.data.project[0].intro=state.data.project[0].intro.split('\n').slice(0,66).join('\n')+'\nThemeTail'
  samples['theme-'+theme]={saved:specimen.saved,expected:{multi:true,markers:['RightProjectStart','ThemeTail']}}
}
samples['sky-ordinary']={saved:sample({themeId:'sky',data:tr.en.fixture()}),expected:{pages:1}}
samples['dark-ordinary']={saved:sample({themeId:'dark',data:tr.en.fixture()}),expected:{pages:1}}
samples['coffee-ordinary']={saved:sample({themeId:'coffee',lang:'zh',layout:'stacked',data:tr.zh.fixture()}),expected:{pages:1}}
const ruleData=tr.en.fixture()
ruleData.personal.email='mailto:synthetic@example.test'
ruleData.personal.photo=photo
ruleData.intro='Intro **literal** <tag> café Noe\u0308l e\u0301\n\nLineGapTail ＡＢＣ，繁體臺灣龘𠮷𡚴𰻞 © 20% ± № →'
ruleData.introBold=[{start:6,end:25}]
ruleData.awards.push({id:'c-award-2',name:'Ordinary BOLDMARK award',issuer:'Second Association',date:'2025-03',nameBold:[{start:9,end:17}]},
  {id:'c-award-3',name:'OnlyAwardMarker',issuer:'',date:''},{id:'c-award-4',name:'',issuer:'OnlyIssuerMarker',date:''},
  {id:'c-award-5',name:'',issuer:'',date:'2022-03'})
ruleData.skills.push({id:'c-skill-2',name:'SecondSkillMarker',desc:'Other Detail'})
ruleData.skills[0].descBold=[{start:0,end:5}]
ruleData.evaluation=''
const rules=sample({themeId:'sky',data:ruleData,left:['work','education']})
rules.state.showBirthDate=false
rules.state.showPhoto=false
rules.state.sections.find(({type})=>type==='intro').title={visible:true,zh:'',en:'CustomSummaryMarker'}
rules.state.sections.find(({type})=>type==='skills').title={visible:false,zh:'',en:'HiddenTitleMarker'}
rules.state.sections.find(({type})=>type==='internship').visible=false
const section=rules.state.sections.splice(7,1)[0]
rules.state.sections.unshift(section)
samples.rules={saved:rules,expected:{photos:0,markers:['CustomSummaryMarker','Synthetic School','LineGapTail','OnlyAwardMarker','OnlyIssuerMarker','Mar 2022','SecondSkillMarker','BOLDMARK','synthetic@example.test','<tag>','**literal**','𠮷'],absent:['HiddenTitleMarker','Synthetic Intern','mailto:', 'Birth month:', 'Self Evaluation']}}
const right=clone(samples['right-long'].saved)
right.state.sections.forEach(section=>{section.column='right'})
right.state.data.personal.fullName=''
right.state.data.personal.photo=''
right.state.showBirthDate=false
samples['all-right-no-name']={saved:right,expected:{multi:true,markers:['RightProjectTail'],absent:['Synthetic Name','Birth month:']}}
const empty=sample({data:fixture('en'),left:[]})
for(const field of Object.keys(empty.state.data.personal)) empty.state.data.personal[field]=''
samples['explicit-right-no-personal']={saved:empty,expected:{pages:1,markers:['Synthetic Skill','Synthetic School'],absent:['Synthetic Name']}}
const zhLong=clone(samples['all-left'].saved)
zhLong.state.data.personal.fullName='生僻姓名𠮷繁體臺灣'.repeat(7)+'中文姓名尾標'
zhLong.state.data.personal.city='https://invalid.example/'+ 'LongURLMarker'.repeat(22)+'UrlTail'
zhLong.state.data.awards.push({id:'c-long-award',name:'AwardName'.repeat(32)+'AwardTail',issuer:'Synthetic Association',date:'2023-02'})
zhLong.state.sections.find(({type})=>type==='intro').title={visible:true,zh:'',en:'CustomModuleTitle'.repeat(2)+'HeadingTail'}
samples['historical-all-left']=clone(samples['all-left'])
samples['all-left'].saved.state.data.personal.fullName='SyntheticName'.repeat(4)+'姓名尾部'
const initialName=pdfSamples['all-left'].saved.state.data.personal.fullName
samples['all-left'].expected.markers=samples['all-left'].expected.markers.map(m=>m===initialName?samples['all-left'].saved.state.data.personal.fullName:m)
zhLong.state.layout='stacked'
samples['zh-long']={saved:zhLong,expected:{multi:true,photos:1,markers:['中文姓名尾標','UrlTail','AwardTail','HeadingTail','SkillTail'],namePrefix:'生僻姓名'}}
const bold=clone(samples['both-long'].saved)
bold.state.data.work[0].bulletsBold=[{index:0,ranges:[{start:8,end:bold.state.data.work[0].bullets[0].length-1}]}]
bold.state.data.project[0].introBold=[{start:20,end:bold.state.data.project[0].intro.length-4}]
samples['bold-cross-page']={saved:bold,expected:samples['both-long'].expected}
const compact=sample({layout:'stacked',data:tr.en.fixture()})
compact.state.fontScale=0.8
compact.state.data.intro=Array.from({length:51},(_,i)=>'IntroRow '+(i+1)).join('\n')
compact.state.data.awards=Array.from({length:130},(_,i)=>({id:'a'+i,name:'AwardBoundary'+String(i).padStart(3,'0'),issuer:'Synthetic Association',date:'2024-06'}))
compact.state.data.skills=Array.from({length:22},(_,i)=>({id:'s'+i,name:'CardBoundary'+i,desc:'CardBody'+i}))
samples['boundary-80']={saved:compact,expected:{multi:true,markers:['IntroRow 51','AwardBoundary000','AwardBoundary129','CardBody21']}}
for (const [id,name] of [['name-en','Jane Doe'],['name-zh','张三'],['name-empty',''],['name-invalid','Jane<>:"/\\|?* Doe']]) {
  const state=sample({layout:'stacked',data:tr.en.fixture()})
  state.state.data.personal.fullName=name
  samples[id]={saved:state,expected:{pages:1,filename:['name-empty'].includes(id)?'CVFlow-Resume.pdf':id==='name-zh'?'CVFlow-张三.pdf':'CVFlow-Jane Doe.pdf'}}
}
for (const [id, glyph] of [['emoji','👩🏽‍💻'],['emoji-single','😀'],['uncovered','\u{31350}'],['lone-surrogate','\ud800']]) {
  const state=sample({layout:'stacked',data:tr.en.fixture()})
  state.state.data.intro='EmojiOrUncovered '+glyph+' Tail'
  samples[id]={saved:state,expected:{error:'PDF_FONT_UNSUPPORTED'}}
}
const doubleCard=sample({layout:'stacked',data:tr.en.fixture()})
doubleCard.state.data.skills=[
  {id:'long-a',name:'LongCardAlpha',desc:Array.from({length:146},(_,i)=>'CardAlpha'+i+' Mixed 中文').join('\n')+'\nAlphaCardTail'},
  {id:'long-b',name:'LongCardBeta',desc:Array.from({length:140},(_,i)=>'CardBeta'+i+' WideNarrow mixed words').join('\n')+'\nBetaCardTail'},
]
samples['two-long-skill-cards']={saved:doubleCard,expected:{multi:true,markers:['AlphaCardTail','BetaCardTail']}}
const overGraphemes=sample({layout:'stacked',data:tr.en.fixture()})
overGraphemes.state.data.intro='R'.repeat(120001)
samples['grapheme-guard']={saved:overGraphemes,expected:{error:'PDF_RESOURCE_LIMIT'}}
const overPages=sample({layout:'stacked',data:tr.en.fixture()})
overPages.state.fontScale=1.3
overPages.state.data.intro='X\n'.repeat(12500)
samples['page-guard']={saved:overPages,expected:{error:'PDF_RESOURCE_LIMIT'}}
const oversized=sample({layout:'split',data:tr.en.fixture()})
oversized.state.data.personal.fullName='LongName '.repeat(400)
samples['oversized-personal']={saved:oversized,expected:{error:'PDF_PERSONAL_EXCEEDS_FIRST_PAGE'}}
const historic=samples['historical-all-left']
historic.expected={...historic.expected,multi:true,photos:1,personalOverflow:true}
const cloneHistorical=(changes={})=>{
  const saved=clone(historic.saved)
  Object.assign(saved.state,changes)
  return {saved,expected:{multi:true,photos:saved.state.showPhoto?1:0}}
}
samples['historical-stacked']=cloneHistorical({layout:'stacked'})
samples['historical-no-photo']=cloneHistorical({showPhoto:false})
samples['historical-80']=cloneHistorical({fontScale:0.8})
samples['historical-100']=cloneHistorical({fontScale:1})
const independent=cloneHistorical()
independent.saved.state.sections.find(({type})=>type==='project').column='right'
independent.saved.state.data.project[0].intro=Array.from({length:135},(_,i)=>'IndependentlyRight'+String(i).padStart(3,'0')+' Resume Body').join('\n')+'\nIndependentRightTail'
independent.expected.markers=['IndependentlyRight000','IndependentRightTail']
independent.expected.columns={IndependentlyRight000:'right',IndependentRightTail:'right'}
samples['personal-both-lanes']=independent
const severe=cloneHistorical({showPhoto:false})
severe.saved.state.data.personal.fullName='PersonalFlowMarker'.repeat(84)+'ThreePageNameEnd'
severe.expected={...severe.expected,markers:['ThreePageNameEnd'],manyPersonalPages:3}
samples['personal-three-pages']=severe

const stackedSevere=cloneHistorical({layout:'stacked'})
stackedSevere.saved.state.data.personal.fullName='PersonalStackMarker'.repeat(90)+'StackedPersonalTail'
stackedSevere.expected={...stackedSevere.expected,markers:['StackedPersonalTail'],personalOverflow:true}
samples['personal-stacked-overflow']=stackedSevere
const rareName=clone(samples['zh-stacked'].saved)
rareName.state.data.personal.fullName='鄭𠮷𡚴𰻞 Rūta Łukasz İnanç José'
rareName.state.data.personal.photo=photo
rareName.state.data.intro=Array.from({length:64},(_,i)=>'稀字姓名驗證 '+(i+1)+' Normal mixed body').join('\n')
samples['rare-name-c2']={saved:rareName,expected:{multi:true,photos:1,markers:['鄭𠮷𡚴𰻞 Rūta Łukasz İnanç José']}}
const badName=clone(samples['zh-stacked'])
badName.saved.state.data.personal.fullName='姓名\u{31350}'
badName.expected={error:'PDF_FONT_UNSUPPORTED'}
samples['unsupported-name-c2']=badName

const edge=cloneHistorical({showPhoto:true})
edge.saved.state.data.personal.fullName='EdgeName'.repeat(39)+'EdgePersonalTail'
edge.saved.state.data.personal.email='edge@example.test'
edge.saved.state.data.personal.phone='001122334455667788990011'
edge.saved.state.data.personal.city='Edge City'
edge.saved.state.data.work=[]
edge.saved.state.data.project=[]
edge.saved.state.data.evaluation=''
edge.saved.state.data.skills=[]
for(const [id,n,scale,contacts,jobs] of [
  ['personal-edge-fit',17,1.05,2,2],['personal-edge-over',9,1.3,1,2],
]){
  const boundary=clone(edge)
  boundary.saved.state.fontScale=scale
  boundary.saved.state.data.personal.fullName='EdgeName'.repeat(n)+'EdgePersonalTail'
  boundary.saved.state.data.personal.city='Edge City '.repeat(contacts*3).trim()
  boundary.saved.state.data.personal.jobIntention='Test role '.repeat(jobs*3).trim()
  boundary.expected={photos:1,markers:['EdgePersonalTail'],personalMaxPages:id.endsWith('fit')?1:undefined,personalOverflow:id.endsWith('over')}
  samples[id]=boundary
}

const unicode=clone(samples.rules)
unicode.saved.state.data.intro='Composed Ë é / Decomposed E\u0308 e\u0301 / Multiple e\u0308\u0301 中文｜繁體𠮷𡚴𰻞 Ａ A ① 1 – ± **literal** <tag>\n'
  + ('X'.repeat(51)+' e\u0308\u0301 BoldCombiningTail ').repeat(7)
const begin=unicode.saved.state.data.intro.indexOf('Multiple')
unicode.saved.state.data.introBold=[{start:begin,end:unicode.saved.state.data.intro.length}]
unicode.expected.markers=unicode.expected.markers.filter(marker=>marker!=='LineGapTail').concat('BoldCombiningTail','①')
samples['unicode-c2']=unicode
const plain=sample({layout:'stacked',lang:'zh',data:tr.zh.fixture()})
Object.assign(plain.state.data.personal,{fullName:'',jobIntention:''})
plain.state.data.intro='普通中文與繁體中文'
plain.state.data.education=[];plain.state.data.work=[];plain.state.data.internship=[]
plain.state.data.project=[];plain.state.data.campus=[];plain.state.data.skills=[];plain.state.data.awards=[];plain.state.data.evaluation=''
plain.state.sections.find(entry=>entry.type==='intro').title={visible:false,zh:'',en:''}
samples['regular-only']={saved:plain,expected:{pages:1,markers:['普通中文與繁體中文']}}
const withBold=clone(plain)
withBold.state.data.introBold=[{start:0,end:4}]
samples['regular-plus-bold']={saved:withBold,expected:samples['regular-only'].expected}
samples['emoji-single'].expected={markers:['😀','EmojiOrUncovered']}
const skin=clone(samples.emoji)
skin.saved.state.data.intro='Skin modifier 👍🏽'
samples['emoji-skin']=skin


const zeroWidth = clone(samples['en-stacked'])
zeroWidth.saved.state.data.intro = 'VisibleStart\u200bVisibleTail'
zeroWidth.expected = {error:'PDF_FONT_UNSUPPORTED',codePoint:'U+200B'}
samples['zero-width-format'] = zeroWidth
