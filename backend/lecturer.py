"""A scoped teaching agent: accepts explicit tasks, never owns lesson transitions."""
from .prompt_store import text as prompt_text
from uuid import uuid4
from .tutor import configured, complete
from .teaching_session import initialize, unit
from .teaching_content import PLANS
from . import knowledge_graph

TOPICS = {
    "triangular_method": {"title": "用行变换化上三角形", "objective": "理解先消元、再乘对角线、最后恢复原值的方法，准备自己做题。", "outline": ["认出主对角线下的三个目标位置", "用倍加逐个消元，必要时换行", "追踪原值与当前值的关系"], "local": "我们先看方法，再由你动手。上三角形的左下三个位置都是零：第2行第1列、第3行第1列、第3行第2列。通常先用第1行消去第一列下面两个数，再用第2行消去剩下的一个数。\n\n倍加不改变行列式；主元为零时可换行，但要变号。我们用 c 记录关系：原值 = c × 当前行列式。化成上三角形后，三个对角线元素相乘，再乘 c。\n\n接下来请你自己选第一步操作。我不会先替你算出整道题。"},
    "addition": {"title": "倍加与整行缩放的区别", "objective": "区分倍加不变与整行乘数，能判断应如何修正原值。", "outline": ["区分来源行与目标行", "倍加不变，整行缩放改变倍数", "用一个小例子辨析"], "local": "倍加是 R2 ← R2 + kR1：来源行R1保持不变，把它的k倍加到R2，行列式值不变。整行缩放是 R2 ← kR2，它会使行列式也乘k，恢复原值时要除以k。\n\n例如倍加后的目标行，要按每一列分别计算，不能只修改要消成零的那个元素。你可以先说说：给第二行加上第一行的两倍，是否等于把第二行乘二？"},
    "swap": {"title": "换行为什么要处理符号", "objective": "理解换行变号，并用修正系数恢复原行列式。", "outline": ["主元为零时考虑换行", "每交换两行变号一次", "区分原行列式与当前行列式"], "local": "主元为零时，如果下面存在非零元素，可以交换两行后继续消元。每交换一次，当前行列式变号；原值 = c × 当前值，所以 c 同时乘 −1。\n\n比如只交换过一次行，当前三角形的对角线乘积为3，原值就是−3。交换两次则符号恢复。请留意：算对三角形的乘积，还不等于已经恢复原值。"},
    "triangle": {"title": "上三角形行列式如何求值", "objective": "识别上三角结构，用对角线乘积和修正系数求原值。", "outline": ["三个零位于主对角线下方", "对角线元素相乘而非相加", "检查符号与修正系数"], "local": "上三角形要求主对角线下方都是零。它的行列式等于三个主对角线元素的乘积，例如对角线为2、−1、3，当前值就是−6。\n\n如果之前做过换行或缩放，还要乘c恢复原值。倍加不会改变c。计算前，先确认三个零的位置，再检查对角线里的负号。"},
}

AGENTS = {
    "planner": {"name":"教学安排 Agent", "implementation":"llm" if configured() else "local", "label":"DeepSeek" if configured() else "规则回退"},
    "scheduler": {"name": "课堂调度器", "implementation": "state_machine", "label": "状态机"},
    "lecturer": {"name": "授课 Agent", "implementation": "llm" if configured() else "local", "label": "DeepSeek" if configured() else "规则讲稿"},
    "assessment": {"name": "测评模块", "implementation": "deterministic", "label": "程序规则"},
}


def dispatch(state, topic="triangular_method", reason="开始讲解", focus=None):
    if topic not in TOPICS:
        raise ValueError("未知授课知识点。")
    if state["phase"] == "lecture":
        raise ValueError("当前授课任务尚未交回调度器，请先继续课堂。")
    if state["phase"] == "report":
        raise ValueError("课堂已结束，请开始新课堂。")
    if state["phase"] == "independent_assessment" and not state.get("problem_done"):
        state["helped"] = True
    spec = TOPICS[topic]
    task = {"id": str(uuid4()), "from_agent": "scheduler", "to_agent": "lecturer", "topic": topic, "title": spec["title"], "objective": spec["objective"], "outline": spec["outline"], "reason": reason, "focus": focus or [], "return_phase": state["phase"], "constraints": ["每次只讲一个要点", "理解检查后再继续或补讲", "不代做当前整道题", "不判断掌握或修改独立评分"]}
    state.setdefault("teaching_tasks", []).append(task)
    state["active_teaching_task"] = task["id"]
    state["phase"] = "lecture"
    from .lesson import message
    message(state, f"请授课 Agent 讲解「{task['title']}」。目标：{task['objective']}" + (" 本次重点：" + "；".join(task["focus"]) if task["focus"] else ""), agent="scheduler", kind="handoff", to_agent="lecturer", task_id=task["id"])
    initialize(task, state, configured())
    return task


def current_task(state):
    return next((t for t in state.get("teaching_tasks", []) if t["id"] == state.get("active_teaching_task")), None)


def remote_lecture(task, state):
    if task["topic"] not in TOPICS:
        raise ValueError("未知授课知识点。")
    spec = unit(task)
    session = task["session"]
    system = (
        prompt_text('lecturer_remote_lecture_1')
    )
    data = {"task": {k:task[k] for k in ("id", "topic", "title", "objective", "focus", "constraints")}, "current_segment": {"index": session["segment_index"], "title": spec["title"], "objective": spec["objective"], "material": spec["remedy"] if session["generation_mode"] == "remedial" else spec["lesson"], "mode": session["generation_mode"]}, "teaching_session": {"completed_points": session["completed_points"], "latest_check_result": session["latest_check_result"], "open_questions": session["open_questions"], "used_example_ids": session["used_example_ids"]}, "classroom": {"matrix":state.get("matrix"), "factor":state.get("factor"), "recent_errors":state.get("mistakes", [])[-3:]}}
    data.update(knowledge_graph.reference(state, task["title"]))
    return complete(system, data, max_tokens=800)
