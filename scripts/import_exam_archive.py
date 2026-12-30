"""Verify bundled papers in memory, or copy them into one existing learning library."""
import argparse
import hashlib
import json
from pathlib import Path
import sqlite3
import sys
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend import exam_bank, exam_organize, exam_papers
from backend.session_store import connect, now

ARCHIVE = ROOT / 'exam_archive' / 'btbu-linear-algebra'


def encode(data):
    return json.dumps(data, ensure_ascii=False)


def restore(db, owner):
    for path in sorted(ARCHIVE.glob('*.json')):
        data = json.loads(path.read_text(encoding='utf-8'))
        title = data['title']
        if db.execute('SELECT 1 FROM exam_papers WHERE library_id=? AND title=?', (owner, title)).fetchone():
            print(f'已跳过同名试卷 {title}')
            continue
        pdf = path.with_suffix('.pdf').read_bytes()
        if data['format'] != 1 or hashlib.sha256(pdf).hexdigest() != data['pdf_sha256']:
            raise ValueError(f'格式或 PDF 校验失败 {path.name}')
        with exam_papers.pdfium.PdfDocument(pdf) as doc:
            if len(doc) != len(data['pages']):
                raise ValueError(f'试卷页数不一致 {title}')
        pid, fid = str(uuid4()), str(uuid4())
        db.execute('INSERT INTO exam_papers VALUES(?,?,?,?)', (pid, owner, title, now()))
        db.execute('INSERT INTO exam_files VALUES(?,?,?,?,?)',
                   (fid, pid, title+'.pdf', 'application/pdf', pdf))
        refs = {}
        for pos, page in enumerate(data['pages']):
            page_id = str(uuid4())
            db.execute('INSERT INTO exam_pages VALUES(?,?,?,?,?,?,?,?)',
                       (page_id,pid,pos,fid,pos,page['mode'],page['transcript'],encode(page['notes'])))
            for ordinal, entry in enumerate(page['items']):
                qid = str(uuid4())
                if entry['ref'] in refs:
                    raise ValueError('重复题目标识')
                refs[entry['ref']] = qid
                db.execute('INSERT INTO exam_questions(id,page_id,ordinal,question) VALUES(?,?,?,?)',
                           (qid,page_id,ordinal,encode(entry['question'])))
        items = {q['id']:q for q in exam_bank.view(db,owner,pid)['items']}
        for v in data['versions']:
            item = items[refs[v['ref']]]
            record = v['record']
            sources = [refs[k] for k in record['sources']]
            if sources != item['sources']:
                raise ValueError(f'题目分组不一致 {title} {v["ref"]}')
            saved = exam_bank.save(db,pid,{**item,**record,'sources':sources})
            if saved['revision'] != v['revision']:
                raise ValueError(f'版本顺序不一致 {title} {v["ref"]}')
        result = exam_bank.view(db,owner,pid)
        analyzed = sum(bool(q['analysis']) for q in result['items'])
        print(f'{title}  {result["pages"]} 页，{len(items)} 题，{analyzed} 题有分析，{len(data["versions"])} 个版本')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--library-id',help='目标学习空间的 library_id。省略时仅在内存中验证。')
    args = parser.parse_args()
    if not args.library_id:
        with sqlite3.connect(':memory:') as db:
            db.row_factory = sqlite3.Row
            exam_papers.initialize(db)
            exam_bank.initialize(db)
            restore(db,'verification')
        print('验证完成，未写入课堂数据库。')
        return
    with connect() as db:
        db.execute('BEGIN IMMEDIATE')
        if not db.execute('SELECT 1 FROM learning_libraries WHERE id=?',(args.library_id,)).fetchone():
            parser.error('找不到目标学习空间，请先打开学习档案。')
        restore(db,args.library_id)


if __name__=='__main__':
    main()
