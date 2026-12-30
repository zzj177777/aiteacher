"""Agent-independent actions. Retrieval and learner-specific capabilities are injected."""
from ..answer_engine import TYPES, prepare
from .registry import Tool, parameters

QUERY = {'type':'string','maxLength':80}
CHECKS = sorted(TYPES-{'explain'})


def verify(args, service):
    board = args['board']
    if not board or not all(isinstance(s,str) and 0<len(s)<=240 for s in board):
        raise ValueError('缺少可验证的板书')
    rule = prepare(args['query'],tuple(board),args['check'])
    return dict(result=rule.expected if rule else None)


def install(registry):
    registry.register(Tool('verify','依据板书独立验算客观题',parameters(
        dict(query=QUERY,check=dict(type='string',enum=CHECKS),
             board=dict(type='array',minItems=1,maxItems=2,items=dict(type='string',maxLength=240))),
        ['query','check','board']),verify))
    for name,description in (
        ('lookup','查阅当前课程可用资料'),
        ('recall','按概念检索学生学习记忆'),
        ('outcomes','查询讲法与后续独立作答的关联'),
        ('observe','提交最近的学生原话供记忆引擎核实')):
        registry.register(Tool(name,description,parameters({'query':QUERY},['query']),
            lambda args, service: service(args['query']),service=name))
