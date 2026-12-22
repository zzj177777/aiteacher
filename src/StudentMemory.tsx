import {useEffect, useRef, useState} from 'react';
import {BrainCircuit, ChevronDown, RefreshCw, ShieldCheck} from 'lucide-react';
import {libraryRequest} from './study';
import './student-memory.css';

const kinds = {
  goal:'学习目标', preference:'学习偏好', strategy:'学习方法',
  strength:'优势', difficulty:'难点', misconception:'可能的误解',
};
const sources = {model:'模型归纳', student:'本人更正', evidence:'测评记录'};
type Item = {
  id:string; kind:keyof typeof kinds; subject:string; topic:string; text:string; action:string;
  confidence:'低'|'中'|'高'; source:keyof typeof sources; updated_at:string;
  evidence:{title:string; excerpt:string; at:string}[];
};
type Memory = {
  enabled:boolean; configured:boolean; processing:boolean; pending:number; notice?:string; items:Item[];
};
type Change = {action:'clear'} | {action:'delete'|'correct'; item:Item};
type Command = {action:'refresh'|'clear'} | {action:'configure'; enabled:boolean} |
  {action:'delete'; id:string} | {action:'correct'; id:string; text:string};

function date(value:string) {
  return Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleDateString('zh-CN') : '';
}

function ChangeDialog({change, busy, error, cancel, submit}:{
  change:Change; busy:boolean; error:string; cancel:()=>void; submit:(command:Command)=>void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(change.action === 'correct' ? change.item.text : '');
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  return <dialog className="memory-dialog" ref={dialog} aria-labelledby="memory-confirm-title"
    onCancel={event => {event.preventDefault(); if (!busy) cancel();}}>
    <form onSubmit={event => {
      event.preventDefault();
      if (busy) return;
      if (change.action === 'clear') submit({action:'clear'});
      else if (change.action === 'delete') submit({action:'delete', id:change.item.id});
      else if (text.trim()) submit({action:'correct', id:change.item.id, text:text.trim()});
    }}>
      <h3 id="memory-confirm-title">{{clear:'清空全部学习记忆？', delete:'删除这条记忆？', correct:'更正学习记忆'}[change.action]}</h3>
      {change.action === 'correct' ? <>
        <p>你更正的内容将受到保护，后续整理时不会被自动改写。请勿填写隐私信息。</p>
        <textarea aria-label="更正内容" required maxLength={180} rows={4} value={text} disabled={busy}
          onChange={event => setText(event.target.value)}/>
        <small>{text.length} / 180</small>
      </> : change.action === 'delete' ? <>
        <blockquote>{change.item.text}</blockquote><p>删除后，课堂将不再引用这条记忆。原始学习记录会保留。</p>
      </> : <p>所有学习记忆和你的更正都会被删除，过去的记录也不会再被整理成记忆。已有课程和测评记录会保留。此操作无法撤销。</p>}
      {error && <p role="alert">{error}</p>}
      <footer>
        <button type="button" onClick={cancel} disabled={busy}>取消</button>
        <button className={change.action === 'correct' ? 'memory-save' : 'memory-remove'}
          disabled={busy || (change.action === 'correct' && (!text.trim() || text.length > 180))}>
          {busy ? '正在保存…' : {clear:'确认清空', delete:'确认删除', correct:'保存更正'}[change.action]}
        </button>
      </footer>
    </form>
  </dialog>;
}

const preview = 3;

export default function StudentMemory() {
  const [memory, setMemory] = useState<Memory>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [all, setAll] = useState(false);
  const [query, setQuery] = useState('');
  const [change, setChange] = useState<Change>();
  const sequence = useRef(0);

  async function request(command?:Command) {
    // Ignore an older polling response when a learner edits, clears or pauses memory.
    const id = ++sequence.current;
    setError('');
    if (command) setBusy(true);
    try {
      const data = await libraryRequest<Memory>('memory', command);
      if (id !== sequence.current) return;
      setMemory(data);
      if (command) setChange(undefined);
      if (data.items.length <= preview || command?.action === 'correct') setQuery('');
      if (data.items.length <= preview) setAll(false);
    } catch (e) {
      if (id === sequence.current) setError(command && e instanceof Error && !(e instanceof TypeError || e instanceof SyntaxError)
        ? e.message : '暂时无法同步学习记忆，请稍后重试。');
    } finally {
      if (id === sequence.current) setBusy(false);
    }
  }

  useEffect(() => {
    void request();
    return () => { sequence.current++; };
  }, []);

  useEffect(() => {
    if (!memory?.processing || !memory.configured || !memory.enabled || error || busy || change) return;
    const timer = window.setTimeout(() => void request(), 2500);
    return () => window.clearTimeout(timer);
  }, [memory, error, busy, change]);

  const items = memory?.items ?? [];
  const processing = memory?.configured && memory.processing;
  const visible = all ? items.filter(item => [item.subject, item.topic, kinds[item.kind], item.text]
    .join(' ').toLowerCase().includes(query.trim().toLowerCase())) : items.slice(0, preview);

  return <section className="student-memory" id="student-memory" aria-labelledby="memory-title">
    <div className="memory-heading">
      <h2 id="memory-title"><BrainCircuit size={21} aria-hidden="true"/>学习记忆{items.length > 0 && <small>{items.length} 条</small>}</h2>
      {memory && <button className="memory-switch" role="switch" aria-checked={memory.enabled}
        aria-label="使用学习记忆" disabled={busy} onClick={() => request({action:'configure', enabled:!memory.enabled})}>
        {memory.enabled ? '已开启' : '已暂停'}<span/>
      </button>}
    </div>
    {!memory && !error && <p role="status">正在读取学习记忆…</p>}
    {error && !change && <p role="alert">{error} <button onClick={() => request()}>重新读取</button></p>}
    {memory && <>
      <p className="memory-intro">{!memory.enabled ? '已暂停整理和使用学习记忆，现有记忆仍会保留。'
        : !memory.configured ? '暂未配置文字模型。目前仅根据测评记录整理记忆。'
        : items.length ? '老师会根据当前课程选取相关记忆。展开一条记忆可查看依据或更正。'
        : '还没有学习记忆。老师会从你的课堂发言和测评中整理学习偏好、方法与难点。'}</p>
      {memory.notice && <p className="memory-notice" role="status">{memory.notice}</p>}
      {all && <input className="memory-search" type="search" aria-label="搜索学习记忆"
        placeholder="搜索学科、知识点或记忆内容" value={query} onChange={event => setQuery(event.target.value)}/>}
      {all && !visible.length && <p role="status">没有符合条件的记忆。</p>}
      <div className="memory-list">{visible.map(item => <details key={item.id}>
        <summary>
          <span className="memory-kind" data-kind={item.kind}>{kinds[item.kind]}</span>
          <span className="memory-description">
            <small>{[...new Set([item.subject, item.topic])].join(' · ')}{item.source === 'student' && ' · 已更正'}</small>
            <span>{item.text}</span>
          </span>
          <ChevronDown size={17} aria-hidden="true"/>
        </summary>
        <div className="memory-more">
          {item.action && <p><strong>教学建议</strong>　{item.action}</p>}
          <p>{sources[item.source]} · 可信度 {item.confidence} · {date(item.updated_at)} 更新</p>
          {item.evidence.map((entry, index) => <blockquote key={index}>
            <strong>{entry.title}</strong>　<time>{date(entry.at)}</time>
            <p>{entry.excerpt}</p>
          </blockquote>)}
          <div className="memory-actions">
            <button disabled={busy} onClick={() => setChange({action:'correct', item})}>更正</button>
            <button disabled={busy} className="memory-danger" onClick={() => setChange({action:'delete', item})}>删除</button>
          </div>
        </div>
      </details>)}</div>
      <div className="memory-actions">
        {memory.enabled && <>
          <button disabled={busy || processing} className="memory-refresh" onClick={() => request({action:'refresh'})}>
            <RefreshCw size={15} aria-hidden="true"/>{processing ? '正在整理…' : '整理近期学习'}
          </button>
          {memory.pending > 0 && <span role="status">{memory.pending} 条待整理</span>}
        </>}
        {items.length > preview && <button aria-expanded={all} onClick={() => {setAll(!all); setQuery('');}}>
          {all ? '收起' : '查看全部 '+items.length+' 条'}
        </button>}
        <details className="memory-privacy">
          <summary><ShieldCheck size={16} aria-hidden="true"/>记忆与隐私<ChevronDown size={15} aria-hidden="true"/></summary>
          <p>记忆保存在当前学习空间。共用设备时，请登录各自的账号。</p>
          <p>开启后，系统会自动整理新记录。手动整理时，还可以从近期课堂补充记忆。配置文字模型后，筛选过的发言和测评片段可能会发送给模型服务，产生调用费用。请避免透露敏感信息。</p>
          <p>暂停后，系统停止整理和引用记忆，移除待整理片段，保留已有记忆。暂停或清空记忆都不会删除原始课堂对话和学习档案。</p>
          <button disabled={busy} className="memory-danger" onClick={() => setChange({action:'clear'})}>清空学习记忆</button>
        </details>
      </div>
    </>}
    {change && <ChangeDialog change={change} busy={busy} error={error}
      cancel={() => {setChange(undefined); setError('');}} submit={request}/>}
  </section>;
}
