from os import environ
from pathlib import Path
from PIL import Image, ImageOps, ImageDraw, ImageFont
import fitz
evidence = Path(environ.get('CV_AUDIT_OUTPUT', Path(__file__).parent / 'artifacts')).resolve()
render = evidence / 'rendered'
for f in sorted((evidence/'office').glob('*.pdf')):
    with fitz.open(f) as doc:
        for i,p in enumerate(doc,1):
            p.get_pixmap(matrix=fitz.Matrix(.28,.28),alpha=False).save(render/f'{f.stem}-office-{i:02}.png')
sets={
 'pdf-overview':[p for p in sorted(render.glob('*-print-*.png')) if '04-long' not in p.name],
 'pdf-long':sorted(render.glob('04-long-print-*.png')),
 'pptx-overview':sorted(render.glob('*-office-*.png'))
}
for name,files in sets.items():
    if not files: continue
    cols=4
    w,h=310,450
    img=Image.new('RGB',(cols*w,((len(files)+cols-1)//cols)*h),'#ebedf0')
    d=ImageDraw.Draw(img)
    for i,f in enumerate(files):
        p=Image.open(f).convert('RGB')
        p.thumbnail((w-18,h-46))
        x,y=(i%cols)*w,(i//cols)*h
        img.paste(p,(x+(w-p.width)//2,y+26))
        d.text((x+10,y+8),f.stem,fill='#17212b',font_size=14)
    img.save(evidence/f'{name}.png')
