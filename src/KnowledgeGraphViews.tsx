import {useState} from 'react';
import {ArrowRight, CornerDownRight} from 'lucide-react';

type Point = {title: string; subtitle: string; group: string; requires: readonly string[]};
type Points = Readonly<Record<string, Point>>;
type Group = {id: string; label: string; points: readonly string[]};
type Edge = {source: string; target: string};

type PointViewProps = {
  groups: readonly Group[];
  points: Points;
  selected: string;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
};

function PointPicker({groups, points, selected, onSelect, label}: Omit<PointViewProps, 'onOpen'> & {label: string}) {
  return <label className="qkg-picker">
    {label}
    <select aria-label={label} value={selected} onChange={event => onSelect(event.target.value)}>
      {groups.map(group => <optgroup key={group.id} label={group.label}>
        {group.points.map(id => <option key={id} value={id}>{points[id].title}</option>)}
      </optgroup>)}
    </select>
  </label>;
}

type BranchProps = {
  ids: readonly string[];
  points: Points;
  onOpen: (id: string) => void;
};

function PointCards({ids, points, onOpen}: BranchProps) {
  return <ul className="qkg-view-links">
    {ids.map(id => <li key={id}>
      <button type="button" data-group={points[id].group} onClick={() => onOpen(id)}>
        <strong>{points[id].title}</strong>
        <small>{points[id].subtitle}</small>
      </button>
    </li>)}
  </ul>;
}

export function LearningRoute({groups, points, selected, onSelect, onOpen}: PointViewProps) {
  const [target, setTarget] = useState(selected);
  const depths = new Map<string, number>();
  function depth(id: string): number {
    const saved = depths.get(id);
    if (saved !== undefined) return saved;
    const level = Math.max(-1, ...points[id].requires.map(depth)) + 1;
    depths.set(id, level);
    return level;
  }
  const targetDepth = depth(target);
  const order = Object.keys(points);
  const stages = Array.from({length: targetDepth}, (_, level) => order.filter(id => depths.get(id) === level));

  return <section className="qkg-view-pane qkg-route" aria-label="学习路线">
    <PointPicker {...{groups, points}} selected={target} label="想学什么"
      onSelect={id => {setTarget(id); onSelect(id);}}/>
    {!stages.length && <p className="qkg-empty">这个知识点可以直接开始。</p>}
    <ol className="qkg-route-steps">
      {stages.map((ids, i) => <li key={i}>
        <div className="qkg-route-stage">
          <span className="qkg-route-number" aria-hidden="true">{i + 1}</span>
          <div><h3>第 {i + 1} 步</h3><PointCards {...{ids, points, onOpen}}/></div>
        </div>
      </li>)}
      <li className="qkg-route-target">
        <div className="qkg-route-stage">
          <span className="qkg-route-number"><CornerDownRight size={16} aria-hidden="true"/></span>
          <div><h3>学习目标</h3><PointCards ids={[target]} {...{points, onOpen}}/></div>
        </div>
      </li>
    </ol>
  </section>;
}

export function RelationFocus({groups, points, selected, onSelect, onOpen, prerequisites, next}: PointViewProps & {
  prerequisites: string[];
  next: string[];
}) {
  const point = points[selected];
  return <section className="qkg-view-pane qkg-focus" aria-label="关系焦点">
    <PointPicker {...{groups, points, selected, onSelect}} label="定位知识点"/>
    <div className="qkg-focus-network">
      <section className="qkg-focus-branch">
        <h3>先修</h3>
        {prerequisites.length ? <PointCards ids={prerequisites} {...{points, onOpen}}/> : <p className="qkg-empty">可以直接开始</p>}
      </section>
      <div className="qkg-focus-center" data-group={point.group}>
        {prerequisites.length > 0 && <ArrowRight className="qkg-focus-in" size={20} aria-hidden="true"/>}
        <strong>{point.title}</strong>
        <small>{point.subtitle}</small>
        {next.length > 0 && <ArrowRight className="qkg-focus-out" size={20} aria-hidden="true"/>}
      </div>
      <section className="qkg-focus-branch">
        <h3>后续</h3>
        {next.length ? <PointCards ids={next} {...{points, onOpen}}/> : <p className="qkg-empty">本专题暂无后续节点</p>}
      </section>
    </div>
  </section>;
}

export function PrerequisiteMatrix({groups, points, edges, onOpen}: {
  groups: readonly Group[];
  points: Points;
  edges: readonly Edge[];
  onOpen: (id: string) => void;
}) {
  const [activePair, setActivePair] = useState<string | null>(null);
  const pairs = new Map<string, Edge[]>();
  for (const edge of edges) {
    const key = points[edge.source].group + ':' + points[edge.target].group;
    const items = pairs.get(key);
    if (items) items.push(edge);
    else pairs.set(key, [edge]);
  }
  const selectedPair = activePair ?? pairs.keys().next().value;
  const relations = selectedPair ? pairs.get(selectedPair) : undefined;
  const [from, to] = selectedPair?.split(':') ?? [];
  const fromLabel = groups.find(group => group.id === from)?.label;
  const toLabel = groups.find(group => group.id === to)?.label;

  return <section className="qkg-view-pane qkg-matrix" aria-label="先修矩阵">
    <p>从左侧行读到上方列。数字是两组之间的直接先修关系数。</p>
    <div className="qkg-matrix-scroll" role="region" aria-label="可横向滚动的章节关系列表" tabIndex={0}>
      <table>
        <thead><tr><th scope="col">先修 ↓　后续 →</th>
          {groups.map(group => <th key={group.id} scope="col">{group.label}</th>)}
        </tr></thead>
        <tbody>{groups.map(source => <tr key={source.id}>
          <th scope="row">{source.label}</th>
          {groups.map(target => {
            const key = source.id + ':' + target.id;
            const count = pairs.get(key)?.length;
            return <td key={target.id}>{count
              ? <button type="button" aria-pressed={selectedPair === key}
                  aria-label={`${source.label}到${target.label}，${count} 条关系`}
                  onClick={() => setActivePair(key)}>{count}</button>
              : <span aria-label="没有直接先修关系">—</span>}</td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
    {relations && <div className="qkg-matrix-relations">
      <h3>{fromLabel} <ArrowRight size={14} aria-hidden="true"/> {toLabel}</h3>
      <ul>{relations.map(({source, target}) => <li key={source + ':' + target}>
        <button type="button" onClick={() => onOpen(source)}>{points[source].title}</button>
        <ArrowRight size={14} aria-hidden="true"/>
        <button type="button" onClick={() => onOpen(target)}>{points[target].title}</button>
      </li>)}</ul>
    </div>}
  </section>;
}
