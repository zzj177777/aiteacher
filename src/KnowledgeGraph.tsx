import {useEffect, useRef, useState} from 'react';
import {ArrowLeft, ArrowRight, BookOpen, ChevronRight, CircleHelp, Focus, GitFork, Grid3X3, List, Orbit, Route} from 'lucide-react';
import MathExperiment from './MathExperiment';
import RichText from './RichText';
import ElasticKnowledgeGraph from './ElasticKnowledgeGraph';
import {LearningRoute, PrerequisiteMatrix, RelationFocus} from './KnowledgeGraphViews';
import './quadratic-knowledge.css';
import {colors,libraryRequest,StudyButton} from './study';

const nodeWidth = 168;
const nodeHeight = 56;
const columnWidth = 206;
const viewModes = [
  {id: 'graph', label: '图谱', Icon: GitFork},
  {id: 'radial', label: '弹性图', Icon: Orbit},
  {id: 'list', label: '列表', Icon: List},
  {id: 'route', label: '学习路线', Icon: Route},
  {id: 'focus', label: '关系焦点', Icon: Focus},
  {id: 'matrix', label: '先修矩阵', Icon: Grid3X3},
] as const;
type ViewMode = typeof viewModes[number]['id'];

type KnowledgePoint = {
  group: string;
  title: string;
  subtitle: string;
  requires: readonly string[];
  concept: string;
  mistake: string;
  practice: string;
  answer: string;
};

type GraphConfig = {
  groups: readonly {id: string; label: string}[];
  points: Readonly<Record<string, KnowledgePoint>>;
  defaultPoint: string;
  title: string;
  subject: string;
  description: string;
  source?: string;
};

export function createKnowledgeGraph({groups, points, defaultPoint, title, subject, description, source}: GraphConfig) {
  const graphWidth = 840 + (groups.length - 4) * columnWidth;
  const pointIds = Object.keys(points);
  const columns = groups.map(group => ({
    ...group,
    points: pointIds.filter(id => points[id].group === group.id),
  }));
  const layout = new Map(columns.flatMap((group, column) => group.points.map((id, row) => {
    return [id, {column, x: 26 + columnWidth * column, y: 58 + 88 * row}] as const;
  })));

  const edges = pointIds.flatMap(target => points[target].requires.map(source => ({
    source, target,
  })));

  const lastNodeBottom = 58 + (Math.max(...columns.map(group => group.points.length)) - 1) * 88 + nodeHeight;
  const firstLane = lastNodeBottom + 12;
  const longEdges = edges.filter(({source, target}) => layout.get(target)!.column - layout.get(source)!.column > 1);
  const graphHeight = Math.max(420, firstLane + longEdges.length * 13);

  function edgePath(source: string, target: string) {
    const from = layout.get(source)!;
    const to = layout.get(target)!;
    if (from.column === to.column) {
      if (to.y - from.y === 88) return `M ${from.x + nodeWidth / 2} ${from.y + nodeHeight} V ${to.y - 5}`;
      const right = from.x + nodeWidth;
      const startY = from.y + nodeHeight / 2;
      const endY = to.y + nodeHeight / 2;
      return `M ${right} ${startY} H ${right + 12} V ${endY} H ${right + 4}`;
    }

    const start = from.x + nodeWidth;
    const end = to.x - 5;
    const startY = from.y + nodeHeight / 2;
    const endY = to.y + nodeHeight / 2;
    if (to.column - from.column > 1) {
      const lane = firstLane + longEdges.findIndex(edge => edge.source === source && edge.target === target) * 13;
      return `M ${start} ${startY} C ${start + 16} ${startY} ${start + 16} ${lane} ${start + 30} ${lane}
        H ${end - 24} C ${end - 10} ${lane} ${end - 18} ${endY} ${end} ${endY}`;
    }
    const mid = (start + end) / 2;
    return `M ${start} ${startY} C ${mid} ${startY} ${mid} ${endY} ${end} ${endY}`;
  }

  function initialPoint(): string {
    const id = window.location.hash.slice(1);
    return pointIds.find(pointId => pointId === id) ?? defaultPoint;
  }

  return function KnowledgeGraph() {
    const graphId=window.location.pathname.split('/').pop()!;
    type Progress={point_id:string;graph_id:string;status:string;status_label:string;attempt_count:number};
    const [progress,setProgress]=useState<Record<string,Progress>>({});
    const [profileError,setProfileError]=useState(false);
    useEffect(()=>{let live=true;libraryRequest<{topics:Progress[]}>('profile').then(({topics})=>{
      if(live)setProgress(Object.fromEntries(topics.filter(t=>t.graph_id===graphId&&t.point_id).map(t=>[t.point_id,t])));
    }).catch(()=>{if(live)setProfileError(true);});return()=>{live=false;};},[graphId]);
    const [selected, setSelected] = useState(initialPoint);
    const [mode, setMode] = useState<ViewMode>(() => {
      const view = new URLSearchParams(window.location.search).get('view');
      return viewModes.find(item => item.id === view)?.id ?? 'graph';
    });
    const mapHeading = useRef<HTMLHeadingElement>(null);
    const detailHeading = useRef<HTMLHeadingElement>(null);
    const graphScroll = useRef<HTMLDivElement>(null);

    useEffect(() => {
      const syncPoint = () => setSelected(initialPoint());
      window.addEventListener('hashchange', syncPoint);
      return () => window.removeEventListener('hashchange', syncPoint);
    }, []);

    useEffect(() => {
      const scroller = graphScroll.current;
      const {x} = layout.get(selected)!;
      if (columns.length <= 4 || !scroller) return;
      if (x < scroller.scrollLeft || x + nodeWidth > scroller.scrollLeft + scroller.clientWidth) {
        scroller.scrollLeft = x - 26;
      }
    }, [selected, mode]);

    const point = points[selected];
    const prerequisites = edges.filter(edge => edge.target === selected).map(edge => edge.source);
    const next = edges.filter(edge => edge.source === selected).map(edge => edge.target);
    const neighbors = new Set([...prerequisites, ...next]);

    function select(id: string) {
      setSelected(id);
      window.history.replaceState(window.history.state, '', '#' + id);
    }

    function selectFromMap(id: string) {
      select(id);
      if (window.matchMedia('(max-width: 1070px)').matches) {
        detailHeading.current?.focus();
      }
    }

    function node(id: string) {
      const {title, subtitle, group} = points[id];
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
        <span className="qkg-node-dot" style={{background:colors[progress[id]?.status]||"#a7b3b1"}} aria-hidden="true" />
        <span className="qkg-node-label"><strong>{title}</strong><small>{progress[id]?.status_label||subtitle}</small></span>
      </button>;
    }

    function relationList(title: string, ids: string[]) {
      return <div className="qkg-relations">
        <h3>{title}</h3>
        {ids.length ? <ul>{ids.map(id => <li key={id}><button type="button" onClick={() => select(id)}>
          {points[id].title}<ChevronRight size={15} aria-hidden="true" />
        </button></li>)}</ul> : <p>{title === '先修知识点' ? '本专题的起点' : '本专题到此节点为止'}</p>}
      </div>;
    }

    const pointView = {groups: columns, points, selected, onSelect: select, onOpen: selectFromMap};
    return <main className="qkg">
      <header className="qkg-header">
        <a href="/?home" className="qkg-back"><ArrowLeft size={17} aria-hidden="true" />课程中心</a>
        <span><BookOpen size={17} aria-hidden="true" />{subject}</span>
      </header>
      <div className="qkg-content">
        <section className="qkg-intro" aria-labelledby="qkg-title">
          <div>
            <h1 id="qkg-title">{title}</h1>
            <p>{description}</p>
          </div>
          {source && <a className="qkg-source" href={source} target="_blank" rel="noreferrer">
            参考课程标准 <ArrowRight size={15} aria-hidden="true" />
          </a>}
        </section>
        <div className="qkg-workspace">
          <section className="qkg-map" aria-labelledby="qkg-map-title">
            <div className="qkg-map-heading">
              <div><h2 id="qkg-map-title" ref={mapHeading} tabIndex={-1}>知识点关系</h2><p>{pointIds.length} 个知识点 · {edges.length} 条先修关系</p></div>
              <div className="qkg-modes" role="group" aria-label="显示方式">
                {viewModes.map(({id, label, Icon}) => <button key={id} type="button"
                  aria-pressed={mode === id} onClick={() => setMode(id)}><Icon size={15} aria-hidden="true"/>{label}</button>)}
              </div>
            </div>
            {mode === 'graph' && columns.length > 4 && <nav className="qkg-chapters" aria-label="章节定位">
              {columns.map((group, column) => <button key={group.id} type="button"
                onClick={() => {if (graphScroll.current) graphScroll.current.scrollLeft = column * columnWidth;}}>
                {group.label}
              </button>)}
            </nav>}
            {mode === 'graph' ? <div ref={graphScroll} className="qkg-scroll" role="region" aria-label="可横向滚动的知识图谱" tabIndex={0}>
              <div className="qkg-canvas" style={{width: graphWidth, height: graphHeight}}>
                {columns.map((group, column) => <h3 className="qkg-column-title" data-group={group.id} key={group.id} style={{left: 26 + column * columnWidth}}>{group.label}</h3>)}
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
                {pointIds.map(node)}
              </div>
            </div> : mode === 'list' && <div className="qkg-list">
              {columns.map(group => <section key={group.id}><h3 data-group={group.id}>{group.label}</h3>{group.points.map(node)}</section>)}
            </div>}
            {mode === 'route' && <LearningRoute {...pointView}/>}
            {mode === 'focus' && <RelationFocus {...pointView} {...{prerequisites, next}}/>}
            {mode === 'matrix' && <PrerequisiteMatrix groups={columns} points={points} edges={edges} onOpen={selectFromMap}/>}
            {mode === 'radial' && <ElasticKnowledgeGraph progress={progress} groups={columns} points={points} edges={edges} selected={selected}
              onOpen={selectFromMap} title={title.replace(/知识图谱$/, '')}/>}
            {(mode === 'graph' || mode === 'list') &&
              <div className="qkg-map-note"><ArrowRight size={17} aria-hidden="true" />{mode === 'graph'
                ? '箭头从先修知识指向后续知识。点击节点查看详情。' : '点击节点查看详情。'}</div>}
          </section>

          <section className="qkg-detail" aria-labelledby="qkg-point-title">
            <div className="qkg-detail-heading" data-group={point.group}>
              <button className="qkg-back-to-map" type="button" onClick={() => mapHeading.current?.focus()}><ArrowLeft size={14} aria-hidden="true" />返回知识点</button>
              <p>{groups.find(group => group.id === point.group)?.label}</p>
              <h2 id="qkg-point-title" ref={detailHeading} tabIndex={-1} aria-live="polite">{point.title}</h2>
            </div>
            <div className="qkg-detail-content">
              <p>{profileError?'档案暂时不可用':progress[selected]?progress[selected].status_label+' · '+progress[selected].attempt_count+' 次作答':'尚无测评记录'}</p>
              <div className="study-tools">
                <StudyButton goals={[{graph_id:graphId,point_id:selected,mode:'diagnostic'}]} label="独立练习"/>
                <StudyButton goals={[{graph_id:graphId,point_id:selected,mode:'lesson'}]} label="针对性补课"/>
                {progress[selected]&&<a href={'/learning-profile#'+selected}>作答记录</a>}
              </div>
              <p className="qkg-concept"><RichText text={point.concept} /></p>
              <MathExperiment key={selected} point={selected}/>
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
  };
}
