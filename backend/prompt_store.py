"""Allowlisted source prompt files, live reads, optimistic edits and durable undo."""
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
import threading
from uuid import uuid4

BASE=Path(__file__).parent/'prompts'
CATALOG={item['id']:item for item in json.loads((BASE/'catalog.json').read_text('utf-8'))}
LOCK=threading.RLock()
MAX_CHARACTERS=200000


class PromptError(ValueError):
    def __init__(self,message,status=422):super().__init__(message);self.status=status


def configured_root(environment,key,default):
    value=os.getenv(environment)
    if not value:
        configuration=BASE.parent.parent/'data/prompt_editor.json'
        if configuration.is_file():
            try:value=json.loads(configuration.read_text('utf-8')).get(key)
            except (OSError,ValueError,AttributeError):raise PromptError('提示词编辑目录配置无法读取，请检查 data/prompt_editor.json。',500) from None
    return Path(value or default).resolve()


def source_root():return configured_root('AITEACHER_PROMPT_SOURCE_DIR','source_directory',BASE)
def mirror_root():return configured_root('AITEACHER_PROMPT_MIRROR_DIR','mirror_directory',BASE)
def history_root():return Path(os.getenv('AITEACHER_PROMPT_HISTORY_DIR') or BASE.parent.parent/'data/prompt_history').resolve()


def entry(identifier):
    if identifier not in CATALOG:raise PromptError('这个提示词不存在。',404)
    return CATALOG[identifier]


def checked_path(root,identifier):
    target=(root/entry(identifier)['file']).resolve()
    if not target.is_relative_to(root):raise PromptError('提示词路径不在允许目录内。',422)
    return target


def text(identifier):
    with LOCK:return checked_path(source_root(),identifier).read_text('utf-8')


def revision(content):return hashlib.sha256(content.encode('utf-8')).hexdigest()


def history(identifier):
    folder=history_root()/entry(identifier)['id']
    if not folder.exists():return []
    records=[]
    for file in folder.glob('*.json'):
        try:
            item=json.loads(file.read_text('utf-8'))
            records.append({key:item[key] for key in ('id','at','note','before_revision','after_revision')})
        except (OSError,ValueError,KeyError):continue
    return sorted(records,key=lambda item:(item['at'],item['id']),reverse=True)[:30]


def detail(identifier):
    with LOCK:
        item=entry(identifier);content=text(identifier)
        return {**item,'content':content,'revision':revision(content),
                'source_path':str(checked_path(source_root(),identifier)),
                'history':history(identifier)}


def catalog():
    with LOCK:
        return {'prompts':[{**item,'revision':revision(text(identifier))} for identifier,item in CATALOG.items()],
                'source_directory':str(source_root()),'live_reload':True}


def atomic_write(path,data):
    path.parent.mkdir(parents=True,exist_ok=True)
    descriptor,temporary=tempfile.mkstemp(prefix='.prompt-',dir=path.parent)
    try:
        with os.fdopen(descriptor,'wb') as stream:stream.write(data);stream.flush();os.fsync(stream.fileno())
        os.replace(temporary,path)
    finally:
        if os.path.exists(temporary):os.unlink(temporary)


def save(identifier,content,expected_revision,note=''):
    if not isinstance(content,str) or not content.strip():raise PromptError('提示词不能为空。')
    if len(content)>MAX_CHARACTERS:raise PromptError('提示词输入过长，请控制在20万字符以内。')
    if '\0' in content:raise PromptError('提示词不能包含空字符。')
    with LOCK:
        primary=checked_path(source_root(),identifier);before=text(identifier)
        if revision(before)!=expected_revision:raise PromptError('文件已被其他窗口或代码修改，请重新读取后再保存。',409)
        if content==before:return {**detail(identifier),'changed':False}
        record={'id':uuid4().hex,'at':datetime.now(timezone.utc).isoformat(),'note':note,
                'before_revision':revision(before),'after_revision':revision(content),'before':before,'after':content}
        record_path=history_root()/identifier/(record['id']+'.json')
        paths=list(dict.fromkeys([primary,checked_path(mirror_root(),identifier)]))
        originals={path:path.read_bytes() if path.exists() else None for path in paths}
        atomic_write(record_path,json.dumps(record,ensure_ascii=False,indent=2).encode('utf-8'))
        written=[]
        try:
            for path in paths:atomic_write(path,content.encode('utf-8'));written.append(path)
        except OSError:
            rollback_failed=False
            for path in reversed(written):
                try:
                    if originals[path] is not None:atomic_write(path,originals[path])
                    else:path.unlink(missing_ok=True)
                except OSError:rollback_failed=True
            if rollback_failed:raise PromptError('文件写入失败，回滚未完整完成。请检查源码与运行目录；保存前备份仍保留。',500) from None
            record_path.unlink(missing_ok=True)
            raise PromptError('提示词文件未能完整写入，已保留原版本，请检查目录写入权限。',500) from None
        return {**detail(identifier),'changed':True}


def restore(identifier,history_id,expected_revision):
    entry(identifier)
    if not re.fullmatch('[0-9a-f]{32}',history_id):raise PromptError('备份编号无效。',404)
    with LOCK:
        path=history_root()/identifier/(history_id+'.json')
        if not path.is_file():raise PromptError('这份备份不存在。',404)
        record=json.loads(path.read_text('utf-8'))
        return save(identifier,record['before'],expected_revision,'恢复到 '+record['at']+' 保存前的版本')
