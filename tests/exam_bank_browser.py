"""After building dist, run python -m tests.exam_bank_browser with Playwright and Chrome installed."""
import hashlib
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
from urllib.request import urlopen


def initialize_fixture():
    from tests.test_exam_bank import analysis, fixture, bank, check, store, study
    from tests.test_exam_papers import sample
    if store.DB_PATH.exists() or 'bank-fixture' not in str(store.DB_PATH):
        raise RuntimeError('Expected a new temporary database')
    store.initialize()
    with store.connect() as db:
        study.initialize(db)
        db.execute('INSERT INTO learning_libraries VALUES(?,?,?)',
                   ('demo', hashlib.sha256(b'exam-browser-test').hexdigest(),store.now()))
        for n in range(2):
            p=fixture(db,'p'+str(n),'demo')
            db.execute('UPDATE exam_papers SET title=? WHERE id=?',
                       (f'示例大学《线性代数》{2023+n}-{2024+n} 学年',p['id']))
            db.execute('UPDATE exam_files SET content=? WHERE paper_id=?',(sample(),p['id']))
            i=p['items'][0]
            i.update(**analysis(),origin='测试',check=check.verify(i,analysis()['analysis']))
            bank.save(db,p['id'],i)


if __name__=='__main__':
    with tempfile.TemporaryDirectory(prefix='bank-fixture-') as tmp:
        for name in ('DB','USAGE_DB','MODEL_DEBUG_DB','PLAIN_LANGUAGE_DB'):
            os.environ['AITEACHER_'+name]=str(Path(tmp)/(name+'.sqlite3'))
        initialize_fixture()
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0))
            port=sock.getsockname()[1]
        base=f'http://127.0.0.1:{port}'
        with subprocess.Popen([sys.executable,'-m','uvicorn','backend.app:app','--host','127.0.0.1',
                               '--port',str(port),'--no-access-log']) as server:
            try:
                for _ in range(100):
                    if server.poll() is not None:
                        raise RuntimeError('Could not start the test server')
                    try:
                        with urlopen(base+'/api/health',timeout=1):
                            break
                    except OSError:
                        time.sleep(.1)
                else:
                    raise RuntimeError('Server not ready')
                subprocess.run(['node','tests/exam_bank_browser.cjs',base],check=True)
            finally:
                server.terminate()
