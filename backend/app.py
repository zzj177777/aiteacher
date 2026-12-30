from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import chat_classroom, courses, curriculum, digital_board, digital_human, materials, model_debug, plain_language, teacher_styles, usage
from . import content_library, operations, study, accounts, quality, java_coach
from .student_memory import service as memory_service
from . import exam_papers, exam_bank
from .exam_analysis import router as exam_analysis_router
from .lesson import public_state
from .prompt_editor import router as prompt_editor_router
from .prompt_store import text as prompt_text
from .session_jobs import recover_interrupted_generations, run_chat, run_plain_language
from .session_service import CreateSession, Event, apply_session_event, create_session as create_classroom_session, envelope, token_value
from .session_store import LOCK, connect, initialize, read_session
from .tutor import ROOT, complete, configured


initialize()

app = FastAPI(title="AI 私教 · 聊天实验室", version="0.2.0")
app.include_router(materials.router)
app.include_router(exam_analysis_router)
app.include_router(exam_papers.router)
app.include_router(exam_bank.router)
app.include_router(prompt_editor_router)


class ExplainSelection(BaseModel):
    message_id: str = Field(min_length=1, max_length=100)
    text: str = Field(min_length=1, max_length=2000)
    board_id: str | None = Field(default=None, min_length=1, max_length=100)
    step_id: str | None = Field(default=None, min_length=1, max_length=100)
    detour_id: str | None = Field(default=None, min_length=1, max_length=100)


class ExplainLecture(BaseModel):
    message_id: str = Field(min_length=1,max_length=100)


class CustomTeacherStyle(BaseModel):
    model_config = {'extra': 'forbid'}
    name: str = Field(min_length=1, max_length=80)
    approach: str = Field(min_length=1, max_length=6000)
    examples: str = Field(min_length=1, max_length=10000)
    idempotency_key: str = Field(min_length=8, max_length=100)


@app.get("/api/health")
def health():
    return {"status": "ok", "teaching_mode": "ai" if configured() else "local"}


@app.get('/api/teacher-styles')
def list_teacher_styles(teacher_style_token: str = Header(default='', alias='X-Teacher-Style-Token')):
    with LOCK, connect() as db:
        return {'default': teacher_styles.DEFAULT, 'styles': teacher_styles.catalog(db, teacher_style_token)}


@app.post('/api/teacher-styles', status_code=201)
def create_teacher_style(body: CustomTeacherStyle, teacher_style_token: str = Header(default='', alias='X-Teacher-Style-Token')):
    with LOCK, connect() as db:
        record = teacher_styles.create(db, teacher_style_token, body.name, body.approach, body.examples, body.idempotency_key)
    return {'style': record}


@app.post("/api/sessions")
def create_session(body: CreateSession = CreateSession(), authorization: str = Header(default=''), teacher_style_token: str = Header(default='', alias='X-Teacher-Style-Token')):
    return create_classroom_session(body, authorization, teacher_style_token)


@app.get("/api/sessions/{sid}")
def get_session(sid: str, token=Depends(token_value)):
    with LOCK, connect() as db:
        return envelope(read_session(db, sid, token))


courses.register_routes(app, connect, LOCK, token_value)
memory_service.register(app, connect, LOCK, token_value)
study.register(app, connect, LOCK, token_value)
study.register_diagnosis(app, connect, LOCK, token_value)
accounts.register(app, connect, LOCK, token_value)
java_coach.register(app, connect, LOCK, token_value)
quality.register(app, connect, LOCK, token_value)
content_library.register(app, connect, LOCK, token_value)
operations.register(app, connect, LOCK)
digital_human.register_routes(app, connect, LOCK, read_session, token_value)
digital_board.register_routes(app, connect, LOCK, read_session, token_value)
curriculum.register_routes(app, connect, LOCK, token_value, read_session, envelope, run_chat)


app.on_event("startup")(recover_interrupted_generations)


@app.post("/api/sessions/{sid}/events")
def event(sid: str, body: Event, background: BackgroundTasks, token=Depends(token_value), teacher_style_token: str = Header(default='', alias='X-Teacher-Style-Token')):
    return apply_session_event(sid, body, token, teacher_style_token, background.add_task)


@app.post('/api/sessions/{sid}/explain')
def explain_selection(sid: str, body: ExplainSelection, token=Depends(token_value)):
    with LOCK, connect() as db:
        state=read_session(db,sid,token)
        if state.get('mode')!='chat': raise HTTPException(422,'选中解释仅用于聊天课堂。')
        source=next((m for m in state['messages'] if m['id']==body.message_id),None)
        if not source: raise HTTPException(422,'原文消息不存在，请重新选择。')
        selected=body.text.strip()
        if not selected: raise HTTPException(422,'请先选择一个词或一句话。')
        if (body.board_id or body.step_id or body.detour_id) and not (body.board_id and body.step_id):
            raise HTTPException(422,'选中白板的来源信息不完整，请重新选择。')
        data={'selected_text':selected,'source_passage':source['text'][:8000],
              'school_context':state.get('school_context'),
              'learning_goal':state['profile']['goal'],
              'current_node':(chat_classroom.current_node(state) or {}).get('title'),
              'nearby_dialogue':[{'agent':m['agent'],'text':m['text'][:1500]} for m in state['messages'][max(0,state['messages'].index(source)-2):state['messages'].index(source)]]}
        if body.board_id:
            data['lecture_context']=data['source_passage']
            data.update(digital_board.selection_context(db,sid,body.message_id,body.board_id,body.step_id,body.detour_id))
    if not configured(): raise HTTPException(503,'大模型暂未配置，无法生成解释。')
    try:
        with usage.scope(session_id=sid,agent='explainer'):
            explanation=complete(prompt_text('app_explain_selection_1'),data,max_tokens=500)
    except Exception:
        raise HTTPException(502,'解释生成暂未成功，请稍后重试。') from None
    # Auxiliary lookup never writes messages, grades, jobs, or progress.
    return {'text':explanation,'source':'ai','selected_text':selected,'message_id':body.message_id}


@app.get('/api/sessions/{sid}/plain-language')
def lecture_explanations(sid: str,token=Depends(token_value)):
    with LOCK,connect() as db:
        state=read_session(db,sid,token)
        if state.get('mode')!='chat':raise HTTPException(422,'通俗讲解仅用于聊天课堂。')
    return plain_language.recent(sid)


@app.post('/api/sessions/{sid}/plain-language')
def request_lecture_explanation(sid: str,body:ExplainLecture,background:BackgroundTasks,token=Depends(token_value)):
    with LOCK,connect() as db:
        state=read_session(db,sid,token)
        if state.get('mode')!='chat':raise HTTPException(422,'通俗讲解仅用于聊天课堂。')
        source=next((m for m in state['messages'] if m['id']==body.message_id and m['agent']=='lecturer' and m.get('status')=='ai' and m.get('kind')!='handoff'),None)
        if not source:raise HTTPException(422,'请选择一条真实的授课内容。')
        record,requested=plain_language.enqueue(sid,source)
        data=plain_language.context(state,source)
    if requested:background.add_task(run_plain_language,sid,record['id'],data)
    return record


@app.get('/api/sessions/{sid}/debug/planner')
def planner_debug(sid: str, token=Depends(token_value)):
    with LOCK, connect() as db:
        state=read_session(db,sid,token)
        if state.get('mode')!='chat':raise HTTPException(422,'安排 Agent 调试仅用于聊天课堂。')
    return model_debug.recent(sid)


@app.get('/api/sessions/{sid}/debug/lecturer')
def lecturer_debug(sid: str, message_id: str, token=Depends(token_value)):
    with LOCK, connect() as db:
        state=read_session(db,sid,token)
        if state.get('mode')!='chat':raise HTTPException(422,'授课 Agent 调试仅用于聊天课堂。')
        source=next((m for m in state.get('messages',[]) if m.get('id')==message_id and m.get('agent')=='lecturer'
                     and m.get('status')=='ai' and m.get('kind')!='handoff'),None)
        if not source:raise HTTPException(404,'当前课堂中没有这条授课消息。')
        trace_id=source.get('debug_trace_id')
    return model_debug.lecturer_trace(sid,trace_id)


@app.get('/api/sessions/{sid}/usage')
def session_usage(sid: str, token=Depends(token_value)):
    with LOCK, connect() as db:read_session(db,sid,token)
    return usage.summary(sid)


@app.get("/api/sessions/{sid}/report")
def report(sid: str, token=Depends(token_value)):
    with LOCK, connect() as db:
        state = read_session(db, sid, token)
        if state["phase"] != "report":
            return {"status": "not_ready"}
        return {"status": "ready", "report": state['report'] if state.get('mode')=='chat' else public_state(state)["report"]}


DIST = ROOT / "dist"
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")


@app.get("/")
@app.get("/digital-classroom")
@app.get("/prompt-debug")
@app.get("/exam-analysis")
@app.get("/learning-profile")
@app.get("/account")
@app.get("/java-practice")
@app.get("/admin")
@app.get("/ops")
@app.get("/learn")
@app.get("/practice")
@app.get("/exam-ocr")
@app.get("/knowledge-graph/quadratic-function")
@app.get("/knowledge-graph/linear-algebra")
def index():
    if not (DIST / "index.html").exists():
        raise HTTPException(503, "请先运行 npm run build，或打开 Vite 开发页面。")
    return FileResponse(DIST / "index.html")
