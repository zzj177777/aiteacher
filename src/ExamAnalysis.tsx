import {useEffect, useRef, useState, type ChangeEvent} from 'react';
import {Download, FileImage, ScanText, Trash2, Upload} from 'lucide-react';
import RichText from './RichText';
import './exam-analysis.css';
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
type PageAnalysis = {questions: Question[]; page_notes: string[]};
type Page = {id: string; file: File; analysis?: PageAnalysis; error?: string};

const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
const maxBytes = 12 * 1024 * 1024;
const maxPages = 12;

async function analyzeImage(file: File, signal: AbortSignal): Promise<PageAnalysis> {
  const {token}=await ensureLearningLibrary();
  const response = await fetch('/api/exam-analysis', {
    method: 'POST', headers: {'Content-Type': file.type,Authorization:'Bearer '+token}, body: file, signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(data?.questions) || !Array.isArray(data?.page_notes)) {
    throw new Error(typeof data?.detail === 'string' ? data.detail : '这页未能完成分析，请重试。');
  }
  return data;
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

function QuestionCard({question, index,mark,onMark}: {question: Question; index: number;mark:string;onMark:(v:string)=>void}) {
  return <article className="exam-question">
    <header>
      <h3>{question.number || `可见题目 ${index + 1}`}</h3>
      <span className={question.answer === null ? 'exam-review' : 'exam-tag'}>{question.answer === null ? '待核对' : '已分析'}</span>
    </header>
    <div className="exam-question-body">
      {question.teaching_support&&<label className="study-tools">考试时的情况
        <select value={mark} onChange={e=>onMark(e.target.value)}>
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
      {question.teaching_support && <TeachingBrief support={question.teaching_support}/>}
    </div>
  </article>;
}

export default function ExamAnalysis() {
  const [pages, setPages] = useState<Page[]>([]);
  const [marks,setMarks]=useState<Record<string,string>>({});
  const goals:StudyGoal[]=pages.flatMap(p=>(p.analysis?.questions??[]).flatMap((q,i)=>{
    const mark=marks[p.id+'-'+i];
    return mark&&mark!=='known'&&q.teaching_support?[{mode:'exam' as const,question:q,self_report:mark}]:[];
  }));
  const [selected, setSelected] = useState('');
  const [workingOn, setWorkingOn] = useState('');
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const running = useRef<AbortController | null>(null);
  const activeIndex = pages.findIndex(page => page.id === selected);
  const active = pages[activeIndex];
  const file = active?.file;
  const pending = pages.filter(page => !page.analysis);
  const completed = pages.length - pending.length;

  useEffect(() => {
    if (!file) { setPreview(''); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => () => running.current?.abort(), []);

  function addFiles(files: File[]) {
    if (running.current) return;
    const valid = files.filter(item => imageTypes.includes(item.type) && item.size > 0 && item.size <= maxBytes);
    const added = valid.slice(0, maxPages - pages.length).map(file => ({id: crypto.randomUUID(), file}));
    setError(valid.length !== files.length
      ? '有图片未添加。请选择 12 MB 以内的 JPG、PNG 或 WebP。'
      : added.length < valid.length ? '一次最多添加 12 张图片。' : '');
    if (!added.length) return;
    setPages(current => [...current, ...added]);
    if (!active) setSelected(added[0].id);
  }

  function onChoose(event: ChangeEvent<HTMLInputElement>) {
    addFiles(Array.from(event.target.files ?? []));
    event.target.value = '';
  }

  function removePage() {
    if (!active || running.current) return;
    const remaining = pages.filter(page => page.id !== active.id);
    setSelected(remaining[Math.min(activeIndex, remaining.length - 1)]?.id ?? '');
    setPages(remaining);
  }

  function updatePage(id: string, patch: Pick<Page, 'analysis' | 'error'>) {
    setPages(current => current.map(page => page.id === id ? {...page, ...patch} : page));
  }

  async function analyze(targets: Page[]) {
    if (running.current || !targets.length) return;
    const controller = new AbortController();
    running.current = controller;
    setError('');
    try {
      for (const page of targets) {
        setWorkingOn(page.id);
        updatePage(page.id, {error: undefined});
        try {
          const analysis = await analyzeImage(page.file, controller.signal);
          setMarks(m=>Object.fromEntries(Object.entries(m).filter(([k])=>!k.startsWith(page.id+'-'))));
          updatePage(page.id, {analysis, error: undefined});
        } catch (failure) {
          if (controller.signal.aborted) break;
          updatePage(page.id, {error: failure instanceof TypeError
            ? '无法连接分析服务，请重试。'
            : failure instanceof Error ? failure.message : '分析失败，请重试。'});
        }
      }
    } finally {
      running.current = null;
      if (!controller.signal.aborted) setWorkingOn('');
    }
  }

  function downloadAnalysis() {
    const result = pages.flatMap((page, index) => page.analysis
      ? [{page: index + 1, file: page.file.name, ...page.analysis}] : []);
    const url = URL.createObjectURL(new Blob([JSON.stringify({pages: result}, null, 2)], {type: 'application/json'}));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = '试卷逐题分析.json';
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <main className="exam-analysis">
    <header className="exam-analysis-heading">
      <p>上传试卷原图，逐题查看题意、考点、解题步骤和参考答案。</p>
    </header>
    <input ref={input} type="file" accept={imageTypes.join(',')} multiple hidden onChange={onChoose}/>
    {!pages.length ? <section className="exam-analysis-upload"
      onDragOver={event => event.preventDefault()}
      onDrop={event => {event.preventDefault(); addFiles(Array.from(event.dataTransfer.files));}}>
      <FileImage aria-hidden="true" size={36} strokeWidth={1.4}/>
      <h2>添加试卷图片</h2>
      <p>可拖入 JPG、PNG 或 WebP。每张最多 12 MB，跨页题可先合成一张图片。</p>
      <button className="exam-analysis-primary" onClick={() => input.current?.click()}><Upload size={16}/>选择图片</button>
      <small>点击分析后，原图将发送至 DeepSeek。请先遮挡姓名、考号等个人信息。</small>
    </section> : <>
      <div className="exam-analysis-toolbar">
        <button disabled={!!workingOn || pages.length >= maxPages} onClick={() => input.current?.click()}><Upload size={16}/>添加图片</button>
        <button className="exam-analysis-primary" disabled={!!workingOn || !pending.length}
          onClick={() => void analyze(pending)}><ScanText size={17}/>{workingOn ? '分析中…' : '分析未完成页'}</button>
        <button disabled={!!workingOn || completed === 0} onClick={downloadAnalysis}><Download size={16}/>下载分析 JSON</button>
        <span role="status">已分析 {completed} / {pages.length} 页</span>
      </div>
      <p className="exam-analysis-note">开始分析后，原图会发送至 DeepSeek。分析以印刷题目为准。</p>
      {!!completed&&<div className="study-tools">
        <StudyButton goals={goals} label={'安排专项诊断 · '+goals.length+' 题'}/>
        <small>标记错题、蒙对和不会的题目。安排后保存所选题目和教学建议，进入第一节，其余可在首页继续。自评不计分。</small>
      </div>}
      <nav className="exam-analysis-pages" aria-label="试卷页码">
        {pages.map((page, i) => <button key={page.id} aria-pressed={page.id === selected} title={page.file.name}
          onClick={() => setSelected(page.id)}>第 {i + 1} 页{page.error ? ' · 待重试' : ''}</button>)}
      </nav>
      {active && <div className="exam-analysis-grid">
        <section className="exam-analysis-panel" aria-labelledby="exam-image-title">
          <header><h2 id="exam-image-title">第 {activeIndex + 1} 页原图</h2>
            <button aria-label="移除当前页" disabled={!!workingOn} onClick={removePage}><Trash2 size={16}/></button>
          </header>
          <div className="exam-analysis-preview">{preview && <img src={preview} alt={`试卷第 ${activeIndex + 1} 页原图`}/>}</div>
        </section>
        <section className="exam-analysis-panel" aria-labelledby="exam-results-title">
          <header><h2 id="exam-results-title">逐题分析{active.analysis ? ` · ${active.analysis.questions.length} 条` : ''}</h2>
            <button disabled={!!workingOn} onClick={() => void analyze([active])}>
              {active.error ? '重试本页' : active.analysis ? '重新分析本页' : '分析本页'}
            </button>
          </header>
          <div className="exam-analysis-results">
            {active.error && <p className="exam-analysis-error" role="alert">{active.error}</p>}
            {workingOn === active.id && <p role="status">正在读取题目并推导答案…</p>}
            {active.analysis ? <>
              {active.analysis.page_notes.length > 0 && <ul className="exam-review" aria-label="页面核对提示">
                {active.analysis.page_notes.map((item, i) => <li key={i}>{item}</li>)}
              </ul>}
              {active.analysis.questions.length ? active.analysis.questions.map((question, i) =>
                <QuestionCard key={`${active.id}-${i}`} question={question} index={i} mark={marks[active.id+'-'+i]||''} onMark={v=>setMarks(m=>({...m,[active.id+'-'+i]:v}))}/>) : <p>本页没有可分析的题目。</p>}
            </> : !active.error && workingOn !== active.id && <p>点击「分析本页」查看逐题结果。</p>}
          </div>
        </section>
      </div>}
    </>}
    {error && <p className="exam-analysis-error" role="alert">{error}</p>}
  </main>;
}
