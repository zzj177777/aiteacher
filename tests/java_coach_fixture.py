"""Disposable Java coach for browser checks. No provider calls or student data."""
import os
import sys
import tempfile
from pathlib import Path

import uvicorn

if __name__=='__main__':
    sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
    with tempfile.TemporaryDirectory() as temp:
        os.environ.update(AITEACHER_DB=str(Path(temp)/'test.sqlite3'),AI_API_KEY='fixture',
            AI_API_URL='http://127.0.0.1:8058/disabled',AI_MODEL='fixture',DOUBAO_TTS_API_KEY='')
        from backend.app import app
        from backend import java_coach
        def local(system,data,tools,**kwargs):
            reply='请手推 abba，左指针能回退吗？'
            if '先聊聊思路' in system: reply='思路可行，最优思路可以用哈希表。'
            if '循序渐进' in system: reply='先用一个小例子来理解。'
            if '假设学生已正确提交' in system:
                assert 'java' not in data
                assert all(m['track']==data['track'] for m in data['history'])
                if data['track']=='algorithm':
                    reply='如何证明不会重复使用同一个下标？'
                elif data['track']=='java':
                    reply='HashMap 扩容时如何重新分配桶？' if 'HashMap' in data['technologies'] else '假如使用数组，Java 数组越界时会发生什么？'
                else:
                    reply='为什么最坏情况可能退化？' if data['focus']=='java' else '哈希查找的平均时间复杂度是多少？'
            if '讲讲原理' in system:
                assert 'java' not in data
                assert all(m['kind']=='concept' for m in data['history'])
                if '装箱' in data['text']:
                    reply='### 装箱与拆箱\n把 `int` 的值转换为 `Integer` 引用，叫作**装箱**。反过来取出基本类型的值，就是拆箱。\n\n```java\nInteger n = 3;\nint x = n;\n```'
                elif '为什么最坏情况可能退化' in data['text'] and '哈希查找' in data['text']:
                    reply='先看两个键落入同一个桶时会发生什么。'
                elif data['history']:
                    reply='我们沿着刚才的例子再走一步。'
                else:
                    reply='哈希表会根据键的哈希值定位桶。'
            if '仅分析这次' in system: reply='正在检查 '+data['java'][:100]
            if '复盘这轮' in system: reply='复盘完成。下次请解释边界。'
            return {'tool':'coach','arguments':{'reply':reply}}
        java_coach.tutor.call_tool=local
        uvicorn.run(app,host='127.0.0.1',port=8058)
