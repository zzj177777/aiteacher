"""Configure only the local pilot. Never pass the key on the command line."""
from getpass import getpass
from pathlib import Path
from tempfile import NamedTemporaryFile
import os
import sys

def save(path, key):
    if not key.isascii() or not key.isprintable() or any(c in key for c in " '\""):
        raise ValueError('请只粘贴 API Key，不要附带变量名或引号。')
    lines=path.read_text(encoding='utf-8-sig').splitlines() if path.exists() else []
    lines=[line for line in lines if line.partition('=')[0].strip()!='DOUBAO_ASR_API_KEY']
    if key:
        lines.append('DOUBAO_ASR_API_KEY='+key)
    with NamedTemporaryFile('w',dir=path.parent,encoding='utf-8',delete=False) as tmp:
        tmp.write('\n'.join(lines)+'\n')
    os.replace(tmp.name,path)

if __name__=='__main__':
    if not sys.stdin.isatty():
        sys.exit('请在本机终端运行。')
    print('仅修改实时课堂。开启麦克风后音频会发给豆包识别，可能产生费用。')
    key=getpass('粘贴豆包语音 API Key（输入隐藏），输入 - 切回浏览器，直接回车取消：').strip()
    if not key:
        sys.exit('已取消。')
    try:
        save(Path(__file__).with_name('.env'),'' if key=='-' else key)
    except ValueError as e:
        sys.exit(str(e))
    print('已保存本机设置，正在重新打开实时课堂。')
