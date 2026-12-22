import {useEffect, useState} from 'react';
import {BookOpen} from 'lucide-react';
import {api,describe,fmt,type Dashboard} from './coach/model';
import RichText from './RichText';
import {ensureLearningLibrary} from './learningLibraryAccess';
import './learning-profile.css';
import {libraryRequest,StudyButton} from './study';
import StudentMemory from './StudentMemory';

type Evidence = {diagnosis?:{source?:string;hypothesis?:string;evidence?:string;confidence?:string;error_type:string;diagnostic_question:string;prerequisite_id?:string;prerequisite_title?:string;suggested_lesson?:string};assisted:boolean;repeat:boolean;status:string;id: string; assessed_at: string | null; question: string; answer: string; observation: string};
type Count={total:number;correct:number};
type Topic = {
  elapsed_seconds:number|null;repeated_error_count:number;classified_errors:number;
  next_action:string;next_review_at:string|null;confidence:string;due:boolean;
  distinct_count:number;independent_count:number;assisted_count:number;hint_count:number;
  dimensions:Record<string,Count&{label:string}>;
  subject: string; title: string; graph_id: string | null; point_id: string | null;
  status: string; status_label: string; attempt_count: number; assessed_at: string | null;
  recent_evidence: Evidence[];
};
type StudySession = {
  id: string; title: string; total_nodes: number; confirmed_nodes: number; current_node: string;
};

function date(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {dateStyle: 'medium', timeStyle: 'short'}).format(new Date(value));
}

export default function LearningProfile() {
  const [analyzing,setAnalyzing]=useState(''),[diagnosticError,setDiagnosticError]=useState('');
  async function diagnose(id:string){
    setAnalyzing(id);setDiagnosticError('');
    try{await libraryRequest('diagnose/'+encodeURIComponent(id),{});setRetry(i=>i+1);}
    catch(e){setDiagnosticError((e as Error).message);}finally{setAnalyzing('');}
  }
  const [java,setJava]=useState<Dashboard>();
  const [metrics,setMetrics]=useState<Record<string, Count>>({});
  const [topics, setTopics] = useState<Topic[] | null>(null);
  const [sessions, setSessions] = useState<StudySession[]>([]);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [subject, setSubject] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const {token} = await ensureLearningLibrary();
        void api<Dashboard>(token,'/dashboard').then(d=>{if(!controller.signal.aborted)setJava(d);}).catch(()=>{});
        const response = await fetch('/api/learning-library/profile', {
          headers: {Authorization: `Bearer ${token}`}, signal: controller.signal,
        });
        if (!response.ok) throw new Error('暂时无法读取学习档案。');
        const data = await response.json();
        if (!controller.signal.aborted) {
          setTopics(data.topics);
          setMetrics(data.metrics??{});
          setSessions(data.recent_sessions ?? []);
        }
      } catch {
        if (!controller.signal.aborted) setError('暂时无法读取学习档案。');
      }
    })();
    return () => controller.abort();
  }, [retry]);

  useEffect(()=>{if(topics&&location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();},[topics]);
  const subjects = [...new Set(topics?.map(topic => topic.subject))];
  const visible = topics?.filter(topic => !subject || topic.subject === subject) ?? [];

  return <main className="learning-profile">
    <header><p>查看课堂进度、作答记录和测评反馈。</p></header>
    <StudentMemory/>
    {error && <p role="alert">{error} <button onClick={() => {setError(''); setRetry(attempt => attempt + 1);}}>重试</button></p>}
    {!error && !topics && <p role="status">正在读取学习档案…</p>}
    {java&&java.attempts>0&&<section className="learning-profile-progress">
      <h2><a href="/java-practice">Java 面试陪练</a> · {java.passed}/100 自报通过</h2>
      <p>{java.attempts} 次练习 · <a href="/java-practice?due=1">{java.due} 题待复习</a></p>
      <ul>{java.recent.map(r=><li key={r.id}><a href={'/java-practice?round='+r.id}>{r.title}</a>
        <span>{describe(r)} · {fmt(r.seconds)} · 提示 {r.hints} 次</span></li>)}</ul>
    </section>}
    {sessions.length > 0 && <section className="learning-profile-progress" aria-labelledby="learning-progress-title">
      <h2 id="learning-progress-title">近期课堂进度</h2>
      <ul>{sessions.map(session => <li key={session.id}>
        <strong>{session.title}</strong>
        <span>{session.total_nodes ? `已确认理解 ${session.confirmed_nodes}/${session.total_nodes} 节` : '已开始课堂'}
          {session.current_node && ` · 当前小节：${session.current_node}`}</span>
      </li>)}</ul>
    </section>}
    {topics?.length === 0 && <div className="learning-profile-empty">
      <BookOpen size={25} aria-hidden="true"/>
      <h2>{java?.attempts?'还没有课堂测评记录':'还没有测评记录'}</h2>
      <p>在课堂或白板上提交作答，测评完成后结果会出现在这里。</p>
      <a className="ui-primary" href="/?home">去学习</a>
    </div>}
    {!!topics?.length && <>
      <div className="study-scores">{Object.entries({independent:'首次独立作答',after_error:'出错后新题',delayed:'到期复测',seven_day:'间隔至少七天',transfer:'迁移练习'}).map(([k,label])=>
        <div key={k}>{label}<strong>{metrics[k]?.total?metrics[k].correct+' / '+metrics[k].total:'未测'}</strong></div>)}</div>
      <p>分数表示答对题数与有效作答数。提示、重复题和不确定的判分不计入独立作答。</p>
      {diagnosticError&&<p role="alert">{diagnosticError}</p>}
      <label className="learning-profile-filter">学科或课程
        <select value={subject} onChange={event => setSubject(event.target.value)}>
          <option value="">全部</option>
          {subjects.map(name => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      <div className="learning-profile-topics">{visible.map(topic => <article id={topic.point_id||undefined} key={topic.recent_evidence[0].id}>
        <header>
          <div><p>{topic.subject}</p><h2>{topic.title}</h2></div>
          <span className="learning-profile-status" data-status={topic.status}>{topic.status_label}</span>
        </header>
        <p>{topic.attempt_count} 次测评{topic.assessed_at && ` · 最近 ${date(topic.assessed_at)}`}</p>
        <p>{topic.distinct_count} 道不同题目 · {topic.independent_count} 次独立作答 · {topic.assisted_count} 次提示或重试</p>
        <p>证据可信度 {topic.confidence} · {topic.due?'现在可复测':topic.next_review_at?'下次复习 '+date(topic.next_review_at):'待安排'}</p>
        {!!topic.classified_errors&&<p>疑似同类错误重复 {topic.repeated_error_count} 次 / {topic.classified_errors} 次已分类错误</p>}
        {topic.elapsed_seconds!=null&&<p>已记录作答耗时 {topic.elapsed_seconds} 秒</p>}
        {topic.recent_evidence[0].diagnosis&&<div className="study-diagnosis">
          <strong>{topic.recent_evidence[0].diagnosis.error_type==='待确认'?'还需要确认解题过程':'待验证的错因 · '+topic.recent_evidence[0].diagnosis.error_type}</strong>
          <p>{topic.recent_evidence[0].diagnosis.diagnostic_question}</p>
          {topic.recent_evidence[0].diagnosis.source==='ai'?<>
            <p>可能原因　{topic.recent_evidence[0].diagnosis.hypothesis}</p>
            <p>依据　{topic.recent_evidence[0].diagnosis.evidence}</p>
            <p>补讲建议　{topic.recent_evidence[0].diagnosis.suggested_lesson}</p>
            {topic.graph_id&&topic.recent_evidence[0].diagnosis.prerequisite_title&&<StudyButton
              goals={[{mode:'diagnostic',graph_id:topic.graph_id,point_id:topic.recent_evidence[0].diagnosis.prerequisite_id}]}
              label={'先检查 '+topic.recent_evidence[0].diagnosis.prerequisite_title}/>}
          </>:<button disabled={!!analyzing} onClick={()=>diagnose(topic.recent_evidence[0].id)}>
            {analyzing===topic.recent_evidence[0].id?'分析中…':'用 AI 进一步诊断'}</button>}
        </div>}
        <div className="study-tools">
          <StudyButton goals={[{evidence_id:topic.recent_evidence[0].id,mode:'review'}]} label={topic.next_action}/>
          {topic.point_id&&<StudyButton goals={[{evidence_id:topic.recent_evidence[0].id,mode:'lesson'}]} label="补讲"/>}
        </div>
        <details><summary>各项能力证据</summary>
          {Object.values(topic.dimensions||{}).map(d=><div key={d.label} className="study-dimension"><span>{d.label}</span><span>{d.total?d.correct+' / '+d.total:'未测'}</span></div>)}
        </details>
        {topic.point_id && topic.graph_id && <a href={`/knowledge-graph/${topic.graph_id}#${topic.point_id}`}>查看图谱节点</a>}
        <details><summary>查看最近作答与反馈</summary>
          {topic.recent_evidence.map(item => <div className="learning-profile-evidence" key={item.id}>
            {item.assessed_at && <time dateTime={item.assessed_at}>{date(item.assessed_at)}</time>}
            <p>{item.repeat?'重复练习':item.assisted?'有提示':item.status==='uncertain'?'待确认':'独立作答'} · {item.status==='needs_practice'?'需练习':item.status==='uncertain'?'待复测':'答对'}</p>
            {item.question && <p><strong>题目 </strong><RichText text={item.question}/></p>}
            <p><strong>作答 </strong><RichText text={item.answer}/></p>
            {item.observation && <p><strong>反馈 </strong><RichText text={item.observation}/></p>}
          </div>)}
        </details>
      </article>)}</div>
    </>}
  </main>;
}
