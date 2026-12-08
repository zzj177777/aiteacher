import {useEffect, useRef, useState} from 'react';
import {ArrowLeft, ArrowRight, BookOpen, ChevronRight, CircleHelp, GitFork, List} from 'lucide-react';
import RichText from './RichText';
import {quadraticGroups, quadraticPointIds, quadraticPoints, type QuadraticPointId} from './quadraticKnowledge';
import './quadratic-knowledge.css';

const graphWidth = 840;
const graphHeight = 420;
const nodeWidth = 168;
const nodeHeight = 56;
const longEdgeLanes: Partial<Record<QuadraticPointId, number>> = {
  definition: 365,
  square: 379,
  equation: 393,
  properties: 407,
};

const columns = quadraticGroups.map(group => ({
  ...group,
  points: quadraticPointIds.filter(id => quadraticPoints[id].group === group.id),
}));
const layout = new Map(columns.flatMap((group, column) => group.points.map((id, row) => {
  return [id, {column, x: 26 + 206 * column, y: 58 + 88 * row}] as const;
})));

const edges = quadraticPointIds.flatMap(target => quadraticPoints[target].requires.map(source => ({
  source: source as QuadraticPointId, target,
})));

function edgePath(source: QuadraticPointId, target: QuadraticPointId) {
  const from = layout.get(source)!;
  const to = layout.get(target)!;
  if (from.column === to.column) {
    return `M ${from.x + nodeWidth / 2} ${from.y + nodeHeight} V ${to.y - 5}`;
  }

  const start = from.x + nodeWidth;
  const end = to.x - 5;
  const startY = from.y + nodeHeight / 2;
  const endY = to.y + nodeHeight / 2;
  if (to.column - from.column > 1) {
    const lane = longEdgeLanes[source] ?? 407;
    return `M ${start} ${startY} C ${start + 16} ${startY} ${start + 16} ${lane} ${start + 30} ${lane}
      H ${end - 24} C ${end - 10} ${lane} ${end - 18} ${endY} ${end} ${endY}`;
  }
  const mid = (start + end) / 2;
  return `M ${start} ${startY} C ${mid} ${startY} ${mid} ${endY} ${end} ${endY}`;
}

function initialPoint(): QuadraticPointId {
  const id = window.location.hash.slice(1);
  return quadraticPointIds.find(pointId => pointId === id) ?? 'vertex';
}

export default function QuadraticKnowledgeGraph() {
  const [selected, setSelected] = useState(initialPoint);
  const [mode, setMode] = useState<'graph' | 'list'>('graph');
  const mapHeading = useRef<HTMLHeadingElement>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const syncPoint = () => setSelected(initialPoint());
    window.addEventListener('hashchange', syncPoint);
    return () => window.removeEventListener('hashchange', syncPoint);
  }, []);

  const point = quadraticPoints[selected];
  const prerequisites = edges.filter(edge => edge.target === selected).map(edge => edge.source);
  const next = edges.filter(edge => edge.source === selected).map(edge => edge.target);
  const neighbors = new Set([...prerequisites, ...next]);

  function select(id: QuadraticPointId) {
    setSelected(id);
    window.history.replaceState(window.history.state, '', '#' + id);
  }

  function selectFromMap(id: QuadraticPointId) {
    select(id);
    if (window.matchMedia('(max-width: 1070px)').matches) {
      detailHeading.current?.focus();
    }
  }

  function node(id: QuadraticPointId) {
    const {title, subtitle, group} = quadraticPoints[id];
    const position = layout.get(id)!;
    return <button
      key={id}
      type="button"
      className="qkg-node"
      data-group={group}
      data-related={neighbors.has(id) || undefined}
      aria-pressed={selected === id}
      style={mode === 'graph' ? {left: position.x, top: position.y, width: nodeWidth, height: nodeHeight} : undefined}
      onClick={() => selectFromMap(id)}
    >
      <span className="qkg-node-dot" aria-hidden="true" />
      <span className="qkg-node-label"><strong>{title}</strong><small>{subtitle}</small></span>
    </button>;
  }

  function relationList(title: string, ids: QuadraticPointId[]) {
    return <div className="qkg-relations">
      <h3>{title}</h3>
      {ids.length ? <ul>{ids.map(id => <li key={id}><button type="button" onClick={() => select(id)}>
        {quadraticPoints[id].title}<ChevronRight size={15} aria-hidden="true" />
      </button></li>)}</ul> : <p>{title === '先修知识点' ? '本专题的起点' : '本专题到此节点为止'}</p>}
    </div>;
  }

  return <main className="qkg">
    <header className="qkg-header">
      <a href="/" className="qkg-back"><ArrowLeft size={17} aria-hidden="true" />课程中心</a>
      <span><BookOpen size={17} aria-hidden="true" />初中数学</span>
    </header>
    <div className="qkg-content">
      <section className="qkg-intro" aria-labelledby="qkg-title">
        <div>
          <h1 id="qkg-title">二次函数知识图谱</h1>
          <p>从抛物线的形状出发，串起解析式、方程和实际问题。</p>
        </div>
        <a className="qkg-source" href="https://www.moe.gov.cn/srcsite/A26/s8001/202204/W020220510531636118932.pdf#page=64" target="_blank" rel="noreferrer">
          参考课程标准 <ArrowRight size={15} aria-hidden="true" />
        </a>
      </section>
      <div className="qkg-workspace">
        <section className="qkg-map" aria-labelledby="qkg-map-title">
          <div className="qkg-map-heading">
            <div><h2 id="qkg-map-title" ref={mapHeading} tabIndex={-1}>知识点关系</h2><p>{quadraticPointIds.length} 个知识点 · {edges.length} 条先修关系</p></div>
            <div className="qkg-modes" role="group" aria-label="显示方式">
              <button type="button" aria-pressed={mode === 'graph'} onClick={() => setMode('graph')}><GitFork size={15} aria-hidden="true" />图谱</button>
              <button type="button" aria-pressed={mode === 'list'} onClick={() => setMode('list')}><List size={16} aria-hidden="true" />列表</button>
            </div>
          </div>
          {mode === 'graph' ? <div className="qkg-scroll" role="region" aria-label="可横向滚动的知识图谱" tabIndex={0}>
            <div className="qkg-canvas" style={{width: graphWidth, height: graphHeight}}>
              {columns.map((group, column) => <h3 className="qkg-column-title" data-group={group.id} key={group.id} style={{left: 26 + column * 206}}>{group.label}</h3>)}
              <svg className="qkg-lines" width={graphWidth} height={graphHeight} aria-hidden="true">
                <defs>
                  <marker id="qkg-arrow" viewBox="0 0 7 7" refX="6" refY="3.5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 0 L 7 3.5 L 0 7 z" fill="#b5c4bd" /></marker>
                  <marker id="qkg-arrow-active" viewBox="0 0 7 7" refX="6" refY="3.5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 0 L 7 3.5 L 0 7 z" fill="#14765b" /></marker>
                </defs>
                {edges.map(({source, target}) => {
                  const active = source === selected || target === selected;
                  return <path key={`${source}-${target}`} className={active ? 'qkg-edge-active' : undefined}
                    d={edgePath(source, target)} markerEnd={active ? 'url(#qkg-arrow-active)' : 'url(#qkg-arrow)'} />;
                })}
              </svg>
              {quadraticPointIds.map(node)}
            </div>
          </div> : <div className="qkg-list">
            {columns.map(group => <section key={group.id}><h3 data-group={group.id}>{group.label}</h3>{group.points.map(node)}</section>)}
          </div>}
          <div className="qkg-map-note"><ArrowRight size={17} aria-hidden="true" />箭头从先修知识指向后续知识。点击节点查看详情。</div>
        </section>

        <section className="qkg-detail" aria-labelledby="qkg-point-title">
          <div className="qkg-detail-heading" data-group={point.group}>
            <button className="qkg-back-to-map" type="button" onClick={() => mapHeading.current?.focus()}><ArrowLeft size={14} aria-hidden="true" />返回图谱</button>
            <p>{quadraticGroups.find(group => group.id === point.group)?.label}</p>
            <h2 id="qkg-point-title" ref={detailHeading} tabIndex={-1} aria-live="polite">{point.title}</h2>
          </div>
          <div className="qkg-detail-content">
            <p className="qkg-concept"><RichText text={point.concept} /></p>
            <div className="qkg-mistake">
              <h3><CircleHelp size={16} aria-hidden="true" />常见错法</h3>
              <p><RichText text={point.mistake} /></p>
            </div>
            <div className="qkg-practice">
              <h3>随手验一题</h3>
              <p><RichText text={point.practice} /></p>
              <details key={selected}><summary>查看答案</summary><p><RichText text={point.answer} /></p></details>
            </div>
            {relationList('先修知识点', prerequisites)}
            {relationList('后续知识点', next)}
          </div>
        </section>
      </div>
    </div>
  </main>;
}
