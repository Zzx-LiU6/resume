"""PDF extraction fidelity. Normalize canonically after handling layout whitespace."""
from difflib import SequenceMatcher
import re
import unicodedata

def layout_text(text):
    # The B2 award separator uses a non-breaking space only to control wrapping.
    text = re.sub(r'(?<=·)\u00a0', ' ', text)
    return re.sub(r'[ \t\r\n\v\f]', '', text)

def nfc(text):
    return unicodedata.normalize('NFC',text)

def han_identity(text):
    return [char for char in text if 'CJK' in unicodedata.name(char,'') and 'IDEOGRAPH' in unicodedata.name(char,'')]

def points(text):
    return [f'U+{ord(ch):04X}' for ch in text]

def compare_text(original, extracted):
    original=layout_text(original)
    extracted=layout_text(extracted)
    equal=original==extracted
    equivalent=nfc(original)==nfc(extracted) and han_identity(original)==han_identity(extracted)
    diff=[]
    if not equal:
        engine=SequenceMatcher(a=original,b=extracted,autojunk=False)
        for tag,i,j,k,l in engine.get_opcodes():
            if tag=='equal':continue
            before,after=original[i:j],extracted[k:l]
            diff.append({'change':tag,'before':before[:64],'after':after[:64],
                         'rawBefore':points(before[:64]),'rawAfter':points(after[:64]),
                         'nfcBefore':nfc(before[:64]),'nfcAfter':nfc(after[:64]),
                         'at':[i,j,k,l]})
            if len(diff)==20:break
    return {'strict':equal,'equivalent':equivalent,'realChange':not equivalent,
            'originalLength':len(original),'extractedLength':len(extracted),'differences':diff}

def probes():
    pairs=[
        ('e\u0308','ë',True),('e\u0301','é',True),('e\u0308\u0301','ë\u0301',True),
        ('e\u0301','e',False),('臺','台',False),('𠮷','吉',False),('Ａ','A',False),
        ('①','1',False),('ﬁ','fi',False),('A\u3000B','A B',False),('福','福',False),
        ('😀','🙂',False),('🧑🏽','🧑',False),
    ]
    tested=[]
    for a,b,want in pairs:
        actual=compare_text(a,b)
        assert actual['equivalent']==want,(a,b,actual)
        tested.append({'expected':want,**actual})
    return tested

if __name__=='__main__':
    import json
    print(json.dumps(probes(),ensure_ascii=False,indent=2))
