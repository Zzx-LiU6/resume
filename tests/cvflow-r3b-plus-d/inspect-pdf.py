import collections
import itertools
import json
from pathlib import Path
import subprocess
import sys
import fitz
from PIL import Image, ImageDraw, ImageFont
from unicode_check import compare_text, layout_text, nfc, probes

root=Path(sys.argv[1])
for directory in ['text','rendered','comparison']:(root/directory).mkdir(exist_ok=True,parents=True)
checks={}

def color(hexcode):
    return tuple(int(hexcode[i:i+2],16) for i in [1,3,5])

def draw_manifest(lane):
    return ''.join(run['text'] for atom in lane['draw'] if atom['kind']=='text' for run in atom['runs'])

def comparison(name,layout,paths):
    source=root/'preview'/f'{name}.png'
    if not source.exists():return
    original=Image.open(source).convert('RGB')
    width=round(layout['metrics']['width'])
    height=round(layout['metrics']['height'])
    sidebar=round(layout['metrics']['sidebar']) if layout['sidebar'] else 0
    font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',16)
    for i,path in enumerate(paths[:2]):
        reference=Image.new('RGB',(width,height),color(layout['theme']['paper']))
        if sidebar:reference.paste(color(layout['theme']['tagBg']),(0,0,sidebar,height))
        if i==0:
            reference.paste(original.crop((0,0,width,min(height,original.height))),(0,0))
        else:
            for lane in layout['pages'][i]['lanes']:
                x0,x1={'left':(0,sidebar),'right':(sidebar,width),'single':(0,width)}[lane['label']]
                source_y=round(lane['from'])
                target_y=round(lane['from']+lane['dy'])
                end=min(round(lane['cut'] or original.height),original.height,source_y+height-target_y)
                if end>source_y:reference.paste(original.crop((x0,source_y,x1,end)),(x0,target_y))
        atlas=Image.new('RGB',(width*2+32,height+54),'#e7ebf0')
        atlas.paste(reference,(8,46))
        after=Image.open(path).convert('RGB').resize((width,height))
        atlas.paste(after,(width+24,46))
        draw=ImageDraw.Draw(atlas)
        draw.text((8,13),f'B2 browser preview {"lane crops" if i else ""} | {name}',font=font,fill='#172338')
        draw.text((width+24,13),f'Product PDF {root.name} | Page {i+1}/{len(paths)}',font=font,fill='#172338')
        atlas.save(root/'comparison'/f'{name}-{i+1:02}.png')

for file in sorted((root/'pdf').glob('*.pdf')):
    name=file.stem
    plan=json.loads((root/'plan'/f'{name}.json').read_text())
    layout=plan['layout']
    expected=plan['expected']
    projected=plan['projected']
    doc=fitz.open(file)
    raw=subprocess.check_output(['pdftotext','-raw','-enc','UTF-8',file,'-'],text=True)
    (root/'text'/f'{name}.poppler.txt').write_text(raw)
    (root/'text'/f'{name}.pymupdf.txt').write_text('\f'.join(p.get_text(sort=False) for p in doc))
    fonts=subprocess.check_output(['pdffonts',file],text=True)
    (root/'text'/f'{name}.fonts.txt').write_text(fonts)
    rawpages=raw.split('\f')
    locations=[]
    laneActual=collections.defaultdict(list)
    issues=[]
    for line in fonts.splitlines()[2:]:
        flags=line.split()[-5:-2]
        if flags!=['yes','yes','yes']:
            issues.append({'fontNotEmbeddedSubsetUnicode':line})
    if expected.get('pages') and len(doc)!=expected['pages']:
        issues.append({'expectedPages':expected['pages'],'actual':len(doc)})
    if expected.get('multi') and len(doc)<2:
        issues.append({'expectedMultiplePages':True})
    if any(layout['theme'].get(key)!=value for key,value in expected.get('theme',{}).items()):
        issues.append({'expectedTheme':expected['theme'],'actual':layout['theme']})
    if 'sidebar' in expected and layout['sidebar']!=expected['sidebar']:
        issues.append({'wrongSidebar':layout['sidebar']})
    colors=[]
    photos=[]
    glyph_overlap=[]
    strict=[]
    personal_pages=set()
    contact_pages=collections.defaultdict(set)
    image_paths=[]
    personal_parts=[]
    for i,page in enumerate(doc):
        if i>=len(layout['pages']):
            issues.append({'extraPage':i+1})
            break
        defined=layout['pages'][i]
        traces=[{'font':t['font'],'size':round(t['size'],3),'bbox':[round(v,3) for v in t['bbox']],
                 'text':''.join(chr(c[0]) for c in t['chars']),'rgb':t['color']}
                 for t in page.get_texttrace()]
        trace=''.join(t['text'] for t in traces)
        manifest=''.join(draw_manifest(lane) for lane in defined['lanes'])
        marker=defined['marker']
        if marker:
            manifest+=''.join(run['text'] for key in ['nameRuns','counterRuns'] for run in marker[key])
        results={method:compare_text(manifest,actual) for method,actual in [
            ('pymupdfTrace',trace),('poppler',rawpages[i]),('pymupdf',page.get_text(sort=False))]}
        locations.append({'page':i+1,**results})
        if any(not results[k]['equivalent'] for k in ['pymupdfTrace','poppler']):
            issues.append({'unicode':i+1,**results})
        if any(not r['strict'] for r in results.values()):
            strict.append(i+1)
        offset=0
        actual=nfc(layout_text(rawpages[i]))
        for lane in defined['lanes']:
            drawn=draw_manifest(lane)
            lane_length=len(nfc(layout_text(drawn)))
            laneActual[lane['label']].append(actual[offset:offset+lane_length])
            offset+=lane_length
            for atom in lane['draw']:
                field=atom.get('field','')
                if field.startswith('personal.'):
                    personal_pages.add(i+1)
                    contact_pages[field].add(i+1)
                    if lane['label']=='right':issues.append({'personalInRight':i+1})
                    personal_parts.extend(run['text'] for run in atom['runs'])
                    if i and atom['y']<layout['metrics']['margin']+21.9:
                        issues.append({'personalFooterOverlap':i+1,'field':field})
        if abs(page.rect.width-595.2756)>0.1 or abs(page.rect.height-841.8898)>0.1:
            issues.append({'incorrectSize':i+1,'size':[page.rect.width,page.rect.height]})
        if not traces:issues.append({'blank':i+1})
        if i == 0 and marker:
            issues.append({'firstPageMarker':True})
        if i:
            counter=''.join(run['text'] for run in marker['counterRuns']) if marker else ''
            if counter != f'{i+1}/{len(doc)}' or not page.search_for(counter):
                issues.append({'counterMissing':i+1})
            if not projected['personal']['fullName'] and marker and marker['nameRuns']:
                issues.append({'unexpectedContinuationName':i+1})
        for span in traces:
            x0,y0,x1,y1=span['bbox']
            if min(x0,y0)<0 or x1>page.rect.width+1.1 or y1>page.rect.height+1.1:
                issues.append({'outOfPage':i+1,'span':span})
            if layout['sidebar'] and y0>39 and x0<175.75 and x1>176.85:
                issues.append({'columnCrossed':i+1,'span':span})
        for a,b in itertools.combinations(traces,2):
            x0,y0,x1,y1=a['bbox']
            a0,b0,a1,b1=b['bbox']
            width=min(x1,a1)-max(x0,a0)
            height=min(y1,b1)-max(y0,b0)
            if width>1.5 and height>0.45*min(y1-y0,b1-b0):
                glyph_overlap.append({'page':i+1,'text':[a['text'],b['text']],'pt':[round(width,3),round(height,3)]})
        photo=len(page.get_image_info())
        photos.append(photo)
        if i and photo:issues.append({'photoContinued':i+1,'count':photo})
        pix=page.get_pixmap(matrix=fitz.Matrix(4/3,4/3),alpha=False)
        target=root/'rendered'/f'{name}-{i+1:02}.png'
        pix.save(target)
        image_paths.append(target)
        image=Image.open(target).convert('RGB')
        samples=[('paper',pix.width-3,2),('paper',pix.width-3,pix.height-3)]
        if layout['sidebar']:samples.extend([('tagBg',2,2),('tagBg',2,pix.height-3)])
        for area,x,y in samples:
            observed=image.getpixel((x,y))
            expected_rgb=color(layout['theme'][area])
            colors.append({'page':i+1,'role':area,'actual':observed,'expected':expected_rgb})
            if max(abs(x-y) for x,y in zip(observed,expected_rgb))>2:
                issues.append({'background':i+1,'role':area,'actual':observed,'expected':expected_rgb})
        (root/'text'/f'{name}-{i+1:02}.spans.json').write_text(json.dumps(traces,ensure_ascii=False))
    if len(doc)!=len(layout['pages']):issues.append({'pageNumber':len(doc),'plan':len(layout['pages'])})
    wanted=[projected['personal']['fullName'],projected['personal']['jobIntention'],
        *(entry['text'] for entry in projected['personal']['contacts'])]
    personal=compare_text(''.join(wanted),''.join(personal_parts))
    if not personal['equivalent']:issues.append({'personalMissing':personal})
    if expected.get('photos') is not None and expected['photos']!=sum(photos):issues.append({'photoCount':photos,'expected':expected['photos']})
    if expected.get('manyPersonalPages',0)>len(personal_pages):issues.append({'personalPages':len(personal_pages),'required':expected['manyPersonalPages']})
    if expected.get('personalMaxPages') and len(personal_pages)>expected['personalMaxPages']:
        issues.append({'personalShouldFit':sorted(personal_pages)})
    if expected.get('personalOverflow') and len(personal_pages)<2:issues.append({'personalDidNotContinue':True})
    actualStreams={key:''.join(value) for key,value in laneActual.items()}
    for marker in expected.get('markers',[]):
        normalized=nfc(layout_text(marker))
        if not any(normalized in t for t in actualStreams.values()):
            issues.append({'markerMissing':marker[:80]})
    for marker in expected.get('absent',[]):
        if any(nfc(layout_text(marker)) in val for val in actualStreams.values()):issues.append({'unexpected':marker})
    for marker,lane in expected.get('columns',{}).items():
        if nfc(layout_text(marker)) not in actualStreams.get(lane,''):issues.append({'markerInvalidColumn':marker,'lane':lane})
    if expected.get('bold'):
        spans=[span for page in doc for span in page.get_texttrace()]
        for word in expected['bold']:
            if not any(word in ''.join(chr(c[0]) for c in span['chars']) and
                       'bold' in span['font'].lower() for span in spans):
                issues.append({'expectedBold':word})
    if glyph_overlap:issues.append({'glyphPairs':len(glyph_overlap)})
    comparison(name,layout,image_paths)
    checks[name]={'pages':len(doc),'personalPages':sorted(personal_pages),'personalBottom':layout.get('personalBottom'),
      'personalFields':{field:sorted(pages) for field,pages in contact_pages.items()},'personalFidelityInMeasuredFlow':personal,
      'strictDifferencePages':strict,'issues':issues,'photoPerPage':photos,'background':colors,
      'overlapPairs':glyph_overlap,'textComparisons':locations}
    print(json.dumps({'sample':name,'pages':len(doc),'personalPages':sorted(personal_pages),
       'strictDifference':strict,'issueCount':len(issues),'issueKeys':list({k for value in issues for k in value})},ensure_ascii=False),flush=True)
(root/'inspection.json').write_text(json.dumps(checks,ensure_ascii=False,indent=2))
(root/'unicode-negative-tests.json').write_text(json.dumps(probes(),ensure_ascii=False,indent=2))
if any(v['issues'] for v in checks.values()):sys.exit(1)
