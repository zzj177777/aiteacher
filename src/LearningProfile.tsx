import {useEffect, useState} from 'react';
import {ArrowLeft, BookOpen} from 'lucide-react';
import RichText from './RichText';
import {ensureLearningLibrary} from './learningLibraryAccess';
import './learning-profile.css';

type Evidence = {id: string; assessed_at: string | null; question: string; answer: string; observation: string};
type Topic = {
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
        const response = await fetch('/api/learning-library/profile', {
          headers: {Authorization: `Bearer ${token}`}, signal: controller.signal,
        });
        if (!response.ok) throw new Error('暂时无法读取学习档案。');
        const data = await response.json();
        if (!controller.signal.aborted) {
          setTopics(data.topics);
          setSessions(data.recent_sessions ?? []);
        }
      } catch {
        if (!controller.signal.aborted) setError('暂时无法读取学习档案。');
      }
    })();
    return () => controller.abort();
  }, [retry]);

  const subjects = [...new Set(topics?.map(topic => topic.subject))];
  const visible = topics?.filter(topic => !subject || topic.subject === subject) ?? [];

  return <main className="learning-profile">
    <a className="learning-profile-back" href="/"><ArrowLeft size={17} aria-hidden="true"/>课程中心</a>
    <header><h1>我的学习档案</h1><p>查看课堂进度、作答记录和测评反馈。</p></header>
    {error && <p role="alert">{error} <button onClick={() => {setError(''); setRetry(attempt => attempt + 1);}}>重试</button></p>}
    {!error && !topics && <p role="status">正在读取学习档案…</p>}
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
      <h2>还没有测评记录</h2>
      <p>在课堂或白板上提交作答，测评完成后结果会出现在这里。</p>
    </div>}
    {!!topics?.length && <>
      <label className="learning-profile-filter">学科或课程
        <select value={subject} onChange={event => setSubject(event.target.value)}>
          <option value="">全部</option>
          {subjects.map(name => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      <div className="learning-profile-topics">{visible.map(topic => <article key={topic.recent_evidence[0].id}>
        <header>
          <div><p>{topic.subject}</p><h2>{topic.title}</h2></div>
          <span className="learning-profile-status" data-status={topic.status}>{topic.status_label}</span>
        </header>
        <p>{topic.attempt_count} 次测评{topic.assessed_at && ` · 最近 ${date(topic.assessed_at)}`}</p>
        {topic.point_id && topic.graph_id && <a href={`/knowledge-graph/${topic.graph_id}#${topic.point_id}`}>查看图谱节点</a>}
        <details><summary>查看最近作答与反馈</summary>
          {topic.recent_evidence.map(item => <div className="learning-profile-evidence" key={item.id}>
            {item.assessed_at && <time dateTime={item.assessed_at}>{date(item.assessed_at)}</time>}
            {item.question && <p><strong>题目 </strong><RichText text={item.question}/></p>}
            <p><strong>作答 </strong><RichText text={item.answer}/></p>
            {item.observation && <p><strong>反馈 </strong><RichText text={item.observation}/></p>}
          </div>)}
        </details>
      </article>)}</div>
    </>}
  </main>;
}
