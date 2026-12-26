import {useEffect, useRef, useState} from 'react';
import {ArrowLeft, Download, FileText, ScanText, Trash2, Upload, ZoomIn, ZoomOut, Sparkles, CheckCircle2} from 'lucide-react';
import './exam-analysis.css';
import ExamBank from './ExamBank';
import RichText from './RichText';
import {ensureLearningLibrary} from './learningLibraryAccess';
import {StudyButton,type StudyGoal} from './study';

type TeachingSupport = {
  planning: {objective: string; prerequisites: string[]};
  lesson: {outline: string[]; common_pitfalls: string[]; checkpoint: string};
  assessment: {variation: string; rubric: string[]};
};

type Question = {
  number: string | null;
  stem: string;
  choices: {label: string; text: string}[];
  figure: string | null;
  main_skill: string | null;
  supporting_skills: string[];
  key_step: string | null;
  solution_steps: string[];
  answer: string | null;
  missing_information: string[];
  teaching_support: TeachingSupport | null;
};
type Mode = 'transcribe' | 'analyze';
type Page = {
  id: string; name: string; mime: string; mode: Mode | null; transcript: string | null;
  page_notes: string[]; items: {id: string; mark: string; question: Question}[];
};
type Paper = {id: string; title: string; created_at: string; pages: Page[]};
type Summary = Omit<Paper, 'pages'> & {pages: number; done: number; questions: number};

async function request(path: string, options: RequestInit = {}) {
  const {token} = await ensureLearningLibrary();
  const result = await fetch('/api/exam-papers' + path, {...options, headers: {...options.headers, Authorization: 'Bearer ' + token}});
  if (!result.ok) {
    const data = await result.json().catch(() => null);
    throw new Error(typeof data?.detail === 'string' ? data.detail : '操作失败，请稍后重试。');
  }
  return result;
}
async function paperRequest(path: string, options?: RequestInit): Promise<Paper> {
  return (await request(path, options)).json();
}
function failureMessage(reason: unknown) {
  return reason instanceof Error && !(reason instanceof TypeError) ? reason.message : '无法连接本地服务，请稍后重试。';
}
function download(blob: Blob, name: string) {
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(blob);
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}

function TeachingBrief({support}: {support: TeachingSupport}) {
  return <details className="exam-teaching-brief">
    <summary>查看教学与测评建议</summary>
    <section>
      <h4>教学安排</h4>
      <p><strong>学习目标 </strong><RichText text={support.planning.objective}/></p>
      {support.planning.prerequisites.length > 0 && <p><strong>先备知识 </strong>
        <RichText text={support.planning.prerequisites.join('、')}/></p>}
    </section>
    <section>
      <h4>授课</h4>
      <ol>{support.lesson.outline.map((step, i) => <li key={i}><RichText text={step}/></li>)}</ol>
      {support.lesson.common_pitfalls.length > 0 && <>
        <p><strong>常见误区</strong></p>
        <ul>{support.lesson.common_pitfalls.map((item, i) => <li key={i}><RichText text={item}/></li>)}</ul>
      </>}
      <p><strong>随堂提问 </strong><RichText text={support.lesson.checkpoint}/></p>
    </section>
    <section>
      <h4>课后测评</h4>
      <p><strong>变式题方向 </strong><RichText text={support.assessment.variation}/></p>
      <p><strong>达标依据</strong></p>
      <ul>{support.assessment.rubric.map((item, i) => <li key={i}><RichText text={item}/></li>)}</ul>
    </section>
  </details>;
}

function QuestionCard({bankLink,question, index,mark,onMark, printed, disabled}: {bankLink:string; question: Question; index: number; printed:boolean; disabled:boolean; mark:string;onMark:(v:string)=>void}) {
  return <article className="exam-question">
    <header>
      <h3>{question.number || `可见题目 ${index + 1}`}</h3>
      <span className={(!printed && !question.answer || question.missing_information.length) ? 'exam-review' : 'exam-tag'}>{question.missing_information.length || (!printed && !question.answer) ? '待核对' : printed ? '已转录' : '已分析'}</span>
    </header>
    <div className="exam-question-body">
      {question.teaching_support&&<label className="study-tools">考试时的情况
        <select disabled={disabled} value={mark} onChange={e=>onMark(e.target.value)}>
          <option value="">暂不标记</option><option value="known">我会</option>
          <option value="wrong">做错了</option><option value="guess">蒙对了</option><option value="unknown">完全不会</option>
        </select></label>}
      <p><RichText text={question.stem}/></p>
      {question.choices.length > 0 && <ul className="exam-choices">{question.choices.map((choice, i) =>
        <li key={i}><strong>{choice.label}</strong> <RichText text={choice.text}/></li>)}</ul>}
      {question.figure && <p><strong>图表条件 </strong><RichText text={question.figure}/></p>}
      {question.main_skill && <p><strong>主考点 </strong>{question.main_skill}</p>}
      {question.supporting_skills.length > 0 && <p><strong>辅助知识 </strong>{question.supporting_skills.join('、')}</p>}
      {question.key_step && <p><strong>关键一步 </strong><RichText text={question.key_step}/></p>}
      {question.missing_information.length > 0 && <ul className="exam-review">{question.missing_information.map((item, i) =>
        <li key={i}><RichText text={item}/></li>)}</ul>}
      {question.answer !== null && <p className="exam-answer"><strong>参考答案 </strong><RichText text={question.answer}/></p>}
      {question.solution_steps.length > 0 && <details><summary>查看解题步骤</summary>
        <ol>{question.solution_steps.map((step, i) => <li key={i}><RichText text={step}/></li>)}</ol>
      </details>}
      <a className="eb-link" href={bankLink}>到题库查看分析与讲题小课 →</a>
      {question.teaching_support && <TeachingBrief support={question.teaching_support}/>}
    </div>
  </article>;
}

function Preview({path, index}: {path: string; index: number}) {
  const [src, setSrc] = useState('');
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let url = '';
    request(path, {signal: controller.signal}).then(res => res.blob()).then(blob => {
      if (!controller.signal.aborted) {
        url = URL.createObjectURL(blob);
        setSrc(url);
      }
    }).catch(e => {if (!controller.signal.aborted) setError(failureMessage(e));});
    return () => {controller.abort(); if (url) URL.revokeObjectURL(url);};
  }, [path]);
  return <section className="exam-analysis-panel exam-source">
    <header><h2>第 {index + 1} 页原图</h2>
      <button onClick={() => setZoom(!zoom)}>{zoom ? <ZoomOut size={16}/> : <ZoomIn size={16}/>}{zoom ? '适应宽度' : '放大'}</button>
    </header>
    <div className="exam-analysis-preview">{src
      ? <img style={{width:zoom ? '200%' : '100%', maxWidth:'none'}} src={src} alt={`试卷第 ${index + 1} 页原图`}/>
      : <p>{error || '正在读取原件…'}</p>}</div>
  </section>;
}

export default function ExamAnalysis() {
  return new URLSearchParams(location.search).has('bank') ? <ExamBank/> : <Archive/>;
}

function Archive() {
  const [history, setHistory] = useState<Summary[]>([]);
  const [paper, setPaper] = useState<Paper>();
  const [selected, setSelected] = useState('');
  const [working, setWorking] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [failures, setFailures] = useState<Record<string,string>>({});
  const [tab, setTab] = useState<'text'|'questions'>('questions');
  const input = useRef<HTMLInputElement>(null);
  const stop = useRef(false);
  const pages = paper?.pages ?? [];
  const index = Math.max(0, pages.findIndex(p => p.id === selected));
  const active = pages[index];
  const pdf = active?.mime === 'application/pdf';
  const root = '/' + paper?.id;
  const filePath = root + '/pages/' + active?.id + '/file';
  const pending = pages.filter(p => !p.mode);
  const unsolved = pages.filter(p => p.mode !== 'analyze');
  const completed = pages.length - pending.length;
  const count = pages.reduce((sum, p) => sum + p.items.length, 0);
  const goals: StudyGoal[] = pages.flatMap(p => p.items.flatMap(({question, mark}) =>
    mark && mark !== 'known' && question.teaching_support ? [{mode:'exam' as const, question, self_report:mark}] : []));

  function show(next?: Paper) {
    setPaper(next);
    setSelected(next?.pages[0].id ?? '');
    setFailures({});
    setTab('questions');
    window.history.replaceState(null, '', location.pathname + (next ? '?paper=' + next.id : ''));
  }
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {await action();}
    catch (reason) {setError(failureMessage(reason));}
    finally {setBusy(false); setWorking('');}
  }
  async function list() {
    setHistory(await (await request('')).json());
  }
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('paper');
    void run(async () => {
      await list();
      if (id) {
        const page=Number(new URLSearchParams(location.search).get('page'));
        const restored=await paperRequest('/'+encodeURIComponent(id));
        show(restored);
        if(restored.pages[page-1])setSelected(restored.pages[page-1].id);
      }
    });
    return () => {stop.current = true;};
  }, []);

  function upload(files: File[]) {
    if (busy || !files.length) return;
    void run(async () => {
      if (files.length + pages.length > 30 || files.reduce((s,f) => s+f.size, 0) > 40*1024*1024)
        throw new Error('每份试卷最多 30 页、40 MB。');
      const form = new FormData();
      for (const f of files) form.append('files', f);
      const next = await paperRequest(paper ? root + '/images' : '', {method:'POST',body:form});
      if (paper) {setPaper(next); setSelected(next.pages[pages.length].id);}
      else show(next);
    });
  }
  function process(targets: Page[], mode: Mode) {
    if (busy || !targets.length) return;
    if (targets.some(p => p.items.length) && !confirm('成功后会更新本页题目。发生变化的题目及其自评、逐题分析历史将被替换，是否继续？')) return;
    stop.current = false;
    setTab(mode === 'transcribe' ? 'text' : 'questions');
    void run(async () => {
      let firstFailed = '';
      for (const page of targets) {
        if (stop.current) break;
        setSelected(page.id);
        setWorking(page.id);
        setFailures(old => ({...old,[page.id]:''}));
        try {
          const next = await paperRequest(root + '/pages/' + page.id + '?mode=' + mode, {method:'POST'});
          setPaper(next);
        } catch (e) {
          firstFailed ||= page.id;
          setFailures(old => ({...old,[page.id]:failureMessage(e)}));
          // Avoid repeated charges or a string of errors when a service is unavailable.
          break;
        }
      }
      if (firstFailed) setSelected(firstFailed);
    });
  }
  function remove(id: string, page?: Page) {
    if (!confirm(page ? '移除此页原图、题目、自评和相关分析版本？' : '从本地删除这份试卷及其所有原件、题目、自评、分析版本及练习卷？')) return;
    void run(async () => {
      if (page) {
        const next = await paperRequest('/' + id + '?page_id=' + page.id, {method:'DELETE'});
        setPaper(next);
        setSelected(next.pages[Math.min(index, next.pages.length-1)].id);
      } else {
        await request('/' + id, {method:'DELETE'});
        setHistory(old => old.filter(item => item.id !== id));
      }
    });
  }
  function exportPaper(format: 'txt'|'json') {
    if (!paper) return;
    const result = pages.map((p,i) => ({page:i+1,file:p.name,mode:p.mode,transcript:p.transcript,
      page_notes:p.page_notes, questions:p.items.map(item => item.question), marks:p.items.map(item => item.mark)}));
    const text = format === 'json' ? JSON.stringify({title:paper.title,pages:result},null,2)
      : result.map(p => '第 ' + p.page + ' 页\n\n' + (p.transcript ?? '【尚未转录】')).join('\n\n');
    download(new Blob([text],{type: format === 'json' ? 'application/json' : 'text/plain;charset=utf-8'}), paper.title + '.' + format);
  }

  return <main className="exam-analysis">
    <input ref={input} type="file" multiple hidden accept={(paper ? '' : '.pdf,application/pdf,') + 'image/jpeg,image/png,image/webp'}
      onChange={event => {upload(Array.from(event.target.files ?? [])); event.target.value = '';}}/>
    {error && <p role="alert" className="exam-analysis-error">{error}</p>}
    {!paper ? <>
      <section className="exam-analysis-upload" onDragOver={e => e.preventDefault()}
        onDrop={e => {e.preventDefault(); upload(Array.from(e.dataTransfer.files));}}>
        <FileText aria-hidden size={36} strokeWidth={1.5}/>
        <h2>上传试卷，逐题整理</h2>
        <p>拖入一份 PDF 或多张图片，按页核对原文、考点和解题步骤。</p>
        <button className="exam-analysis-primary" disabled={busy} onClick={() => input.current?.click()}>
          <Upload size={17}/>{busy ? '正在读取…' : '选择 PDF 或图片'}</button>
        <small>每份最多 30 页、40 MB，单张 JPG、PNG 或 WebP 不超过 12 MB。</small>
        <small>上传后原件保存在本机。点击转录或分析后才会将页面发送给 DeepSeek，请提前遮挡姓名和考号。</small>
      </section>
      <section className="exam-history">
        <div className="eb-tools"><h2>本地试卷 <span>{history.length}</span></h2><a className="eb-link" href="/exam-analysis?bank">真题研究 · 题型库与历年统计 →</a></div>
        {!history.length && !busy && <p>保存的原卷、转录和逐题结果会显示在这里。</p>}
        {history.map(item => <article key={item.id}>
          <button className="exam-open" disabled={busy} onClick={() => void run(async () => show(await paperRequest('/'+item.id)))}>
            <FileText size={22}/><span><strong>{item.title}</strong>
              <small>{new Date(item.created_at).toLocaleDateString('zh-CN')} · 已转录 {item.done}/{item.pages} 页 · {item.questions} 条原始记录</small>
            </span><b>{item.done < item.pages ? '继续处理' : '查看试卷'}</b>
          </button>
          <button disabled={busy} aria-label={'删除试卷 '+item.title} onClick={() => remove(item.id)}><Trash2 size={16}/></button>
        </article>)}
      </section>
    </> : <>
      <header className="exam-paper-title">
        <button disabled={busy} onClick={() => void run(async () => {await list(); show();})}><ArrowLeft size={15}/>本地试卷</button>
        <h2>{paper.title}</h2>{!!completed&&<a className="eb-link" href={"/exam-analysis?bank="+paper.id}>真题研究 · 逐题分析与组卷 →</a>}
        <span><CheckCircle2 size={15}/>已保存到本地</span>
      </header>
      <div className="exam-analysis-toolbar">
        <button className="exam-analysis-primary" disabled={busy || !pending.length} onClick={() => process(pending,'transcribe')}>
          <ScanText size={17}/>{completed ? '转录剩余页' : '转录整卷'}</button>
        <button disabled={busy || !unsolved.length} onClick={() => process(unsolved,'analyze')}>
          <Sparkles size={16}/>{completed ? '按页补充分析' : '转录并分析'}</button>
        {working && <button onClick={() => {stop.current = true; setError('完成当前页后停止，已保存的结果可以稍后继续。');}}>本页后停止</button>}
        <span role="status">已转录 {completed}/{pages.length} 页 · 按页分析 {pages.length-unsolved.length} 页 · {count} 条原始记录</span>
      </div>
      <p className="exam-analysis-note">按页分析会将图片发送给 DeepSeek。跨页合并、知识点分析和验算请进入「真题研究」。</p>
      <div className="exam-analysis-toolbar exam-files">
        <button onClick={() => void run(async () => download(await (await request(filePath+'?original=true')).blob(),active.name))} disabled={busy}>
          <Download size={15}/>{pdf ? '下载原卷' : '下载本页原图'}</button>
        <button disabled={!completed} onClick={() => exportPaper('txt')}>导出原文 TXT</button>
        <button disabled={!completed} onClick={() => exportPaper('json')}>下载分析 JSON</button>
        {!pdf && <>
          <button disabled={busy || pages.length >= 30} onClick={() => input.current?.click()}>添加图片</button>
          {pages.length > 1 && <button disabled={busy} onClick={() => remove(paper.id,active)}>移除当前页</button>}
        </>}
      </div>
      {pages.some(p => p.items.some(item => item.question.teaching_support)) && <div className="study-tools">
        <StudyButton goals={goals} label={'安排专项诊断 · '+goals.length+' 题'}/>
        <small>标记做错、蒙对或不会的题，安排专项诊断。自评不计分。</small>
      </div>}
      <nav className="exam-analysis-pages" aria-label="试卷页码">{pages.map((p,i) =>
        <button key={p.id} aria-pressed={active.id === p.id} onClick={() => setSelected(p.id)}>
          第 {i+1} 页{working === p.id ? ' · 处理中' : failures[p.id] ? ' · 待重试' : p.mode === 'analyze' ? ' · 已分析' : p.mode ? ' · 已转录' : ''}
        </button>)}</nav>
      <div className="exam-analysis-grid">
        <Preview key={active.id} path={filePath} index={index}/>
        <section className="exam-analysis-panel">
          <header>
            <div className="exam-tabs">
              <button aria-pressed={tab==='questions'} onClick={() => setTab('questions')}>逐题结果 · {active.items.length}</button>
              <button aria-pressed={tab==='text'} onClick={() => setTab('text')}>转录原文</button>
            </div>
            <button disabled={busy} onClick={() => process([active],'analyze')}>{active.mode==='analyze' ? '重新分析本页' : '分析本页'}</button>
          </header>
          <div className="exam-analysis-results">
            {failures[active.id] && <p role="alert" className="exam-analysis-error">{failures[active.id]} 已保留原件和上次成功的结果。</p>}
            {working === active.id && <p role="status">正在读取第 {index+1} 页，请保持页面打开…</p>}
            {!!active.page_notes.length && <ul className="exam-review">{active.page_notes.map((note,i)=><li key={i}>{note}</li>)}</ul>}
            {!active.mode ? <div className="exam-empty">
              <ScanText size={28}/><p>对照左侧原件，确认页码和清晰度后开始转录。</p>
              <button disabled={busy} onClick={() => process([active],'transcribe')}>仅转录本页</button>
            </div> : tab==='text' ? <div className="exam-transcript">
              <RichText text={active.transcript || '本页没有可转录的印刷内容。'}/>
              {active.mode === 'transcribe' && <button disabled={busy} onClick={() => process([active],'transcribe')}>重新转录本页</button>}
            </div> : active.items.length ? active.items.map(({question,mark,id},i) =>
              <QuestionCard key={id} bankLink={'/exam-analysis?'+new URLSearchParams({bank:paper.id,question:id})} question={question} index={i} mark={mark} disabled={busy} printed={active.mode==='transcribe'}
                onMark={value => void run(async () => setPaper(await paperRequest(root+'/questions/'+id, {
                  method:'PATCH', headers:{'Content-Type':'application/json'}, body:JSON.stringify({mark:value}),
                })))}/>) : <p>本页没有可拆分的题目，请核对原图。</p>}
          </div>
        </section>
      </div>
    </>}
  </main>;
}
