"""Isolated real HTTP/UI fixture: temporary source/mirror and a captured fake model."""
import os
from pathlib import Path
import shutil
import sys
import tempfile
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))

with tempfile.TemporaryDirectory() as temporary:
    folder=Path(temporary)
    for name in ('source','mirror'):shutil.copytree(ROOT/'backend/prompts',folder/name)
    os.environ.update(AITEACHER_PROMPT_SOURCE_DIR=str(folder/'source'),
        AITEACHER_PROMPT_MIRROR_DIR=str(folder/'mirror'),AITEACHER_PROMPT_HISTORY_DIR=str(folder/'history'),
        AITEACHER_DB=str(folder/'classroom.sqlite3'),AITEACHER_USAGE_DB=str(folder/'usage.sqlite3'),
        AI_API_KEY='',AI_API_URL='',AI_MODEL='')
    from backend.app import app
    from backend import prompt_store,chat_classroom as chat

    @app.get('/api/test-prompt-live')
    def captured_model():
        result={'tool':'submit_lecturer_result','arguments':{'message':'讲解','covered':'概念','next_suggestion':'等待','visuals':[],
            'assessment_request':{'objective':'目标','covered':'概念','prerequisites':'未知','reason':'检验'}}}
        with patch.object(chat,'call_tool',return_value=result) as model:
            chat.specialist(chat.new_state(),'lecturer','学习概念')
        return {'system':model.call_args.args[0],
            'source':(folder/'source/lecturer_core.txt').read_text('utf-8'),
            'mirror':(folder/'mirror/lecturer_core.txt').read_text('utf-8')}

    import uvicorn
    uvicorn.run(app,host='127.0.0.1',port=int(sys.argv[1]),log_level='error')
