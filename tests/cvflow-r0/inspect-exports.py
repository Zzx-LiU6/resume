from os import environ
from pathlib import Path
from zipfile import ZipFile
from lxml import etree
import fitz
import json

evidence = Path(environ.get('CV_AUDIT_OUTPUT', Path(__file__).parent / 'artifacts')).resolve()
if not any(evidence.glob('0*.pdf')) and not any(evidence.glob('*.pptx')):
    raise SystemExit('No PDF or PPTX samples found in ' + str(evidence))
render_dir = evidence / 'rendered'
render_dir.mkdir(exist_ok=True)
ns = {'p':'http://schemas.openxmlformats.org/presentationml/2006/main','a':'http://schemas.openxmlformats.org/drawingml/2006/main'}
marks = ['合成姓名','Synthetic Name','合成 Alice','合成简介','Synthetic Intro','合成 Intro & <tag>','DescriptionOnlyMarker','ProjectOnlyMarker','HiddenWorkMarker','DeletedInternMarker','SkillDetailMarker','LastSectionMarker','ENTRY001','ENTRY045','LINE001','LINE048','LINKEND','ENDNAME','999','现居城市','Self Introduction','自我介绍','Jan','Feb','Present','至今','Outcomes Marker','Synthetic JD','1999','example.test','Bullet & <angle>']
results={}
for file in sorted(evidence.glob('0*.pdf')):
    d=fitz.open(file)
    pages=[]
    for i,p in enumerate(d,1):
        content=p.get_text()
        spans=[s for b in p.get_text('dict')['blocks'] if 'lines' in b for l in b['lines'] for s in l['spans']]
        whites=[s for s in spans if s['color']>=0xf0f0f0 and s['text'].strip()]
        images=p.get_image_info()
        pages.append({
          'size_pt':[round(p.rect.width,2),round(p.rect.height,2)],
          'chars':len(content.strip()),
          'images':len(images),
          'image_bounds':[list(im['bbox']) for im in images],
          'near_white_spans':[s['text'][:50] for s in whites][:8],
          'entries':__import__('re').findall(r'ENTRY\d{3}',content),
          'markers':[m for m in marks if m in content],
          'max_span_right_pt':round(max([s['bbox'][2] for s in spans] or [0]),2),
          'headings':[x for x in content.splitlines() if x.strip() in {'自我介绍','教育背景','工作经历','实习经历','项目经历','校园经历','专业技能','荣誉奖项','自我评价','SELF INTRODUCTION','EDUCATION','WORK EXPERIENCE','INTERNSHIP EXPERIENCE','PROJECT EXPERIENCE','CAMPUS EXPERIENCE','PROFESSIONAL SKILLS','HONORS & AWARDS','SELF EVALUATION'}],
        })
        suffix='-print' if file.parent==evidence else ''
        p.get_pixmap(matrix=fitz.Matrix(.62,.62),alpha=False).save(render_dir/f'{file.stem}{suffix}-{i:02}.png')
    results[file.name]={'pages':len(d),'page_data':pages}
for file in sorted(evidence.glob('*.pptx')):
    with ZipFile(file) as z:
        corrupt=z.testzip()
        p=etree.fromstring(z.read('ppt/presentation.xml'))
        s=p.find('p:sldSz',ns)
        cx,cy=int(s.get('cx')),int(s.get('cy'))
        slides=[name for name in z.namelist() if __import__('re').fullmatch(r'ppt/slides/slide\d+.xml',name)]
        page_data=[]
        for name in slides:
            root=etree.fromstring(z.read(name))
            boxes=[]
            for shape in root.xpath('//p:sp',namespaces=ns):
                txt='\n'.join(shape.xpath('.//a:t/text()',namespaces=ns))
                if not txt:
                    continue
                xfrm=shape.find('p:spPr/a:xfrm',ns)
                o,e=xfrm.find('a:off',ns),xfrm.find('a:ext',ns)
                coord=[o.get('x'),o.get('y'),e.get('cx'),e.get('cy')]; xy=[float(v) for v in coord]
                boxes.append((txt,xy,any(not v.lstrip('-').isdigit() for v in coord)))
            text='\n'.join(b[0] for b in boxes)
            off=[b[0][:75] for b in boxes if b[1][1]+b[1][3]>cy or b[1][0]+b[1][2]>cx]
            page_data.append({'editable_boxes':len(boxes),'images':len(root.xpath('//p:pic',namespaces=ns)),
               'off_slide_boxes':len(off),'non_integer_positions':sum(b[2] for b in boxes),'off_slide_first':off[:5],'off_slide_last':off[-5:],
               'markers':[m for m in marks if m in text],'headings':[b[0] for b in boxes if b[0] in ['自我介绍','教育背景','工作经历','实习经历','项目经历','校园经历','专业技能','荣誉奖项','自我评价']],
               'entry_count':len(__import__('re').findall(r'ENTRY\d{3}',text)),'text':text})
        results[file.name]={'slides':len(slides),'width_mm':round(cx/36000,2),'height_mm':round(cy/36000,2),'damaged_member':corrupt,'media':[n for n in z.namelist() if n.startswith('ppt/media/') and not n.endswith('/')],'pages':page_data}
(evidence/'export-inspection.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
for k,v in results.items():
 if k.endswith('pptx'):
  print(k,v['width_mm'],v['height_mm'],v['slides'],[(p['editable_boxes'],p['off_slide_boxes'],p['images'],p['markers']) for p in v['pages']])
 else:
  print(k,v['pages'],[(p['chars'],p['images'],len(p['entries']),p['markers']) for p in v['page_data']])
