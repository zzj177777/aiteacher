"""Build logical questions without modifying the original transcriptions."""
import hashlib
import json
import re
from . import knowledge_graph as kg


def digest(value):
    return hashlib.sha256(json.dumps(value,ensure_ascii=False,sort_keys=True).encode()).hexdigest()


def sections(text):
    result = {}
    start = 1
    for line in text.splitlines():
        line = re.sub(r'[\s*#]','',line)
        m = re.match(r'^[一二三四五六七八九十]+[、.．]([^（(，,]{1,18})',line)
        if not m:
            continue
        count = re.search(r'共(\d+)小?题',line)
        each = re.search(r'每(?:小?题|空)(\d+(?:\.\d+)?)分',line)
        totals = re.findall(r'(?:共|满分)(\d+(?:\.\d+)?)分(?!钟)',line)
        n = int(count[1]) if count else (1 if '满分' in line else 0)
        if not 1 <= n <= 300:
            continue
        score = float(each[1]) if each else (float(totals[-1]) if totals and n==1 else None)
        if totals and score and abs(score*n-float(totals[-1])) > .001:
            score = None
        for num in range(start,start+n):
            result[num] = (m[1],score)
        start += n
    return result


def organize(paper):
    text = '\n'.join(p['transcript'] or '' for p in paper['pages'])
    heading = paper['title']+'\n'+text[:500]
    graph = kg.find({'course':{'title':paper['title']}}, text[:1500])
    gid = graph['id'] if graph else ''
    subject = graph['title'] if graph else next(iter(re.findall('《([^》]+)》',heading)),'其他')
    school = re.search(r'([\u4e00-\u9fff]{2,15}(?:大学|学院|中学|小学))',heading)
    year = re.search(r'20\d{2}[-—–至]20\d{2}',heading)
    scores = sections(text)
    records = []
    for i,page in enumerate(paper['pages'],1):
        for j,entry in enumerate(page['items']):
            q = entry['question']
            label = (q['number'] or '').strip()
            match = re.match(r'^(?:第\s*)?(\d{1,4})(?!\d)',label)
            number = int(match[1]) if match else None
            section,score = scores.get(number,('',None))
            prev = records[-1] if records else None
            continuation = (prev and j==0 and not label and prev['pages'][-1]==i-1 and
                            any(re.search('跨页|截断|下页|下一页|续题|前页',note) for note in prev['missing']))
            sub = (prev and number and prev['num']==number and re.search(r'[(（]\d+[）)]',label))
            if continuation or sub:
                prev['stem'] += ('\n'+label+' ' if sub else '\n')+q['stem']
                prev['sources'].append(entry['id'])
                prev['choices'].extend(q['choices'])
                if q['figure']:
                    prev['figure'] = (prev['figure'] or '')+'\n'+q['figure']
                if i not in prev['pages']:
                    prev['pages'].append(i)
                if continuation:
                    prev['flags'].append('跨页合并，请对照原图')
                    prev['missing'] = [s for s in prev['missing']+q['missing_information'] if not re.search('跨页|截断|下页|下一页|续题|前页|前置题干',s)]
                else:
                    prev['label'] = str(number)
                    prev['flags'].append('小问合并计分')
                    prev['missing'].extend(q['missing_information'])
                continue
            records.append(dict(id=entry['id'], sources=[entry['id']],pages=[i],num=number,label=label,
                score=score,section=section,stem=(label+' ' if re.search(r'[(（]\d+[）)]',label) else '')+q['stem'],
                choices=list(q['choices']),figure=q['figure'],graph=gid,subject=subject,
                missing=[s for s in q['missing_information'] if not (section and '标题' in s and '题干' not in s)],
                flags=[],mark=entry['mark']))
    from collections import Counter
    nums = Counter(r['num'] for r in records)
    for r in records:
        if r['num'] and nums[r['num']]>1:
            r['score']=None
        if '选择' in r['section'] and len(r['choices'])<2:
            r['missing'].append('请核对选择题选项')
        r['raw_key'] = digest(r['sources'])
    expected = re.search(r'(?:总分|满分)\s*[:：为]?\s*(\d{2,3})\s*分',text[:400])
    return dict(id=paper['id'],title=paper['title'],school=school[1] if school else '',year=year[0] if year else '',
                subject=subject, graph=gid, expected=float(expected[1]) if expected else None,
                expected_count=len(scores),pages=len(paper['pages']),done=sum(bool(p['mode']) for p in paper['pages']),
                raw_count=sum(len(p['items']) for p in paper['pages']),items=records)
