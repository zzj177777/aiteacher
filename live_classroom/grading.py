"""Translate a standalone verdict to classroom feedback without re-grading it."""
import os
import re
from typing import Annotated
from pydantic import BaseModel, Field
from backend.answer_engine import TYPES, prepare, grade, parse_matrix, Verdict
from backend.answer_review import review
from . import billing


class Question(BaseModel):
    prompt: str = Field(min_length=1,max_length=240)
    board: list[Annotated[str, Field(min_length=1,max_length=240)]] = Field(min_length=1,max_length=4)
    kind: str = Field(default='auto',max_length=24)
    criterion: str = Field(default='',max_length=180)
    size: list[Annotated[int, Field(ge=2,le=4)]] | None = Field(default=None,min_length=2,max_length=2)


def attach(step,raw):
    if step['action']!='提问':
        return step
    kind=raw.get('check')
    if not isinstance(kind,str) or kind not in TYPES:
        kind='auto'
    criterion=raw.get('criterion')
    q=Question(prompt=step['speech'],board=step['board'],kind=kind,
               criterion=criterion[:180] if isinstance(criterion,str) else '',size=step['matrix_size'])
    rule=prepare(q.prompt,tuple(q.board),q.kind)
    if rule and isinstance(rule.expected,list):
        q.size=step['matrix_size']=[len(rule.expected),len(rule.expected[0])]
    step['question']=q.model_dump()
    return step


def feedback(ctx,q,rule,verdict):
    status=verdict.status
    correct=status=='correct'
    title={'correct':'回答正确','incorrect':'再核对一步','uncertain':'待确认','hint':'给你一个提示'}[status]
    source={'exact':'本地验算','semantic':'独立评阅','unavailable':'未判分'}[verdict.source]
    board=q.board[:]
    size=q.size
    lab=None
    if rule and isinstance(rule.expected,list):
        size=[len(rule.expected),len(rule.expected[0])]
        if correct:
            entries=r'\\'.join('&'.join(str(x) for x in row) for row in rule.expected)
            rendered=r'$\begin{pmatrix}'+entries+r'\end{pmatrix}$'
            if len(rendered)<=240:
                board=board[:3]+[rendered]
            if rule.coefficients and all(v.denominator==1 and abs(v)<=12 for v in rule.coefficients):
                lab=dict(kind='form',values=list(map(int,rule.coefficients)))
    memory=ctx.memory
    if status in ('correct','incorrect'):
        note='本次回答正确，继续时不要重判。' if correct else '本次待订正。'
        memory=(memory+'\n'+q.prompt+' '+note+verdict.detail)[-500:]
    return dict(title=title,speech=verdict.detail,board=board,memory=memory,frames=[],
                action='答疑' if correct else '提问',lab=lab,sources=[source],readings=[],
                checked=True,verdict=status,method=verdict.source,
                question=None if correct else q.model_dump(),matrix_size=None if correct else size)


async def assess(ctx):
    if not ctx.history or ctx.history[-1].role!='学生':
        return None
    answer=ctx.history[-1].text.strip()
    if ctx.focus and re.search('为什么|怎么|解释|哪一步|没懂|讲讲|如何|哪里来', answer):
        return None
    if re.search('换个|换种|换一道|换个讲法|下课|结束这节课|总结一下|出题考我|跳过|看解答|直接讲|不做了|再讲一遍|请结合我的练习记录|我在实验中|回到第',answer):
        return None
    q=ctx.question
    if q is None:
        # Previous-version sessions did not save a question snapshot.
        if ctx.question_bound or len(ctx.history)<2 or not ctx.board:
            return None
        prev=ctx.history[-2]
        if prev.role not in ('老师','被打断') or len(prev.text)>180:
            return None
        if not re.search('请|写出|给出|填|多少|求|[？?]',prev.text):
            return None
        q=Question(prompt=prev.text,board=ctx.board)
    if q.board!=ctx.board:
        return feedback(ctx,q,None,Verdict('uncertain','板书还没有全部展示。请看完整题目后再确认一次。','unavailable'))
    rule=prepare(q.prompt,tuple(q.board),q.kind)
    if rule:
        result=grade(rule,answer)
        if result.status=='uncertain' and re.search('为什么|怎么|解释|如何|不理解|没听懂',answer):
            result=grade(rule,'提示')
    elif ctx.question is None:
        return None
    elif q.kind not in ('auto','explain') and not re.search('为什么|解释一下|说明理由',q.prompt):
        result=Verdict('uncertain','还不能从板书唯一确定要计算的式子。请确认题目，或说“换一道题”。','unavailable')
    else:
        with billing.call('review') as meter:
            result=await review(meter=meter,url=os.environ['AI_API_URL'],key=os.environ['AI_API_KEY'],model=os.environ['AI_MODEL'],
                                question=q.prompt,board=q.board,criterion=q.criterion,answer=answer)
    return feedback(ctx,q,rule,result)
