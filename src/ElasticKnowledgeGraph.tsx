import {forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY} from 'd3-force';
import {Minus, Plus, RotateCcw} from 'lucide-react';
import {useEffect, useId, useMemo, useRef, useState, type PointerEvent} from 'react';
import './elastic-knowledge-graph.css';
import {colors} from './study';

type Group = {id: string; label: string; points: readonly string[]};
type Point = {title: string; group: string};
type Edge = {source: string; target: string};
type Props = {
  progress:Record<string,{status:string;status_label:string}>;
  groups: readonly Group[];
  points: Readonly<Record<string, Point>>;
  edges: readonly Edge[];
  selected: string;
  onOpen: (id: string) => void;
  title: string;
};

type Node = {
  id: string; label: string; group: string; kind: 'root' | 'chapter' | 'point';
  x: number; y: number; anchorX: number; anchorY: number; fx?: number | null; fy?: number | null;
};
type Link = {source: Node; target: Node; kind: 'branch' | 'prerequisite'};
type Position = {x: number; y: number};

const width = 1500;
const height = 1080;
const center = {x: width / 2, y: height / 2};
const fullView = {x: 0, y: 0, width, height};

function createScene(groups: readonly Group[], points: Props['points'], edges: readonly Edge[], title: string) {
  const root: Node = {id: 'root', label: title, group: '', kind: 'root', ...center,
    anchorX: center.x, anchorY: center.y, fx: center.x, fy: center.y};
  const nodes = [root];
  const links: Link[] = [];

  groups.forEach((group, i) => {
    const angle = i / groups.length * 2 * Math.PI - Math.PI / 2;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const anchorX = center.x + dx * 290;
    const anchorY = center.y + dy * 205;
    const chapter: Node = {id: 'chapter:' + group.id, label: group.label, group: group.id, kind: 'chapter',
      x: anchorX, y: anchorY, anchorX, anchorY};
    nodes.push(chapter);
    links.push({source: root, target: chapter, kind: 'branch'});

    group.points.forEach((id, j) => {
      const offset = (j - (group.points.length - 1) / 2) * 92;
      const distance = 128 + (j % 2) * 76;
      const x = anchorX + dx * distance - dy * offset;
      const y = anchorY + dy * distance + dx * offset;
      const point: Node = {id, label: points[id].title, group: group.id, kind: 'point', x, y, anchorX: x, anchorY: y};
      nodes.push(point);
      links.push({source: chapter, target: point, kind: 'branch'});
    });
  });

  const byId = new Map(nodes.map(node => [node.id, node]));
  links.push(...edges.map(({source, target}): Link => ({
    source: byId.get(source)!, target: byId.get(target)!, kind: 'prerequisite',
  })));
  return {nodes, links, byId};
}

type Scene = ReturnType<typeof createScene>;

function makeSimulation({nodes, links}: Scene) {
  const simulation = forceSimulation(nodes).stop()
    .force('charge', forceManyBody<Node>().strength(-95))
    .force('spacing', forceCollide<Node>(73).strength(.8).iterations(2))
    .force('x', forceX<Node>(node => node.anchorX).strength(.14))
    .force('y', forceY<Node>(node => node.anchorY).strength(.17))
    .force('links', forceLink<Node, Link>(links)
      .distance(link => link.kind === 'prerequisite' ? 195 : link.source.kind === 'root' ? 235 : 160)
      .strength(link => link.kind === 'prerequisite' ? .075 : .27))
    .velocityDecay(.42);
  return simulation;
}

function dimensions(node: Node) {
  if (node.kind === 'root') return {w: 166, h: 62};
  if (node.kind === 'chapter') return {w: 170, h: 56};
  return {w: 136, h: 42};
}

function edgeEnd(target: Node, source: Node) {
  const {w, h} = dimensions(target);
  const x = source.x - target.x;
  const y = source.y - target.y;
  const scale = Math.max(Math.abs(x) / (w / 2 + 3), Math.abs(y) / (h / 2 + 3), 1);
  return {x: target.x + x / scale, y: target.y + y / scale};
}

type Gesture = {pointer: number; start: Position; last: Position; node?: Node; moved: boolean};

export default function ElasticKnowledgeGraph({progress,groups, points, edges, selected, onOpen, title}: Props) {
  const scene = useMemo(() => createScene(groups, points, edges, title), [groups, points, edges, title]);
  const [focusGroup, setFocusGroup] = useState<string | null>(null);
  const [view, setView] = useState(fullView);
  const [, draw] = useState(0);
  const svg = useRef<SVGSVGElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const simulation = useRef<ReturnType<typeof makeSimulation> | null>(null);
  const arrow = useId();

  useEffect(() => {
    const engine = makeSimulation(scene);
    engine.tick(185).on('tick', () => draw(value => value + 1));
    simulation.current = engine;
    draw(value => value + 1);
    return () => {engine.stop(); simulation.current = null; gesture.current = null;};
  }, [scene]);

  function world(client: Position) {
    const matrix = svg.current?.getScreenCTM();
    return matrix ? new DOMPoint(client.x, client.y).matrixTransform(matrix.inverse()) : client;
  }

  function activate(node: Node) {
    if (node.kind === 'point') {
      setFocusGroup(null);
      onOpen(node.id);
    } else {
      setFocusGroup(current => node.kind === 'root' || current === node.group ? null : node.group);
    }
  }

  function pointerDown(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || gesture.current) return;
    const id = (event.target as Element).closest('[data-force-node]')?.getAttribute('data-force-node');
    const position = {x: event.clientX, y: event.clientY};
    gesture.current = {pointer: event.pointerId, start: position, last: position,
      node: id ? scene.byId.get(id) : undefined, moved: false};
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function pointerMove(event: PointerEvent<SVGSVGElement>) {
    const drag = gesture.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    const client = {x: event.clientX, y: event.clientY};
    if (!drag.moved && Math.hypot(client.x - drag.start.x, client.y - drag.start.y) < 5) return;
    const firstMove = !drag.moved;
    drag.moved = true;
    const current = world(client);
    if (drag.node) {
      if (firstMove) simulation.current?.alphaTarget(.24).restart();
      drag.node.fx = Math.max(88, Math.min(width - 88, current.x));
      drag.node.fy = Math.max(38, Math.min(height - 38, current.y));
    } else {
      const last = world(drag.last);
      setView(old => ({...old, x: old.x + last.x - current.x, y: old.y + last.y - current.y}));
    }
    drag.last = client;
  }

  function pointerEnd(event: PointerEvent<SVGSVGElement>, cancelled = false) {
    const drag = gesture.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    gesture.current = null;
    if (drag.node && drag.moved) {
      drag.node.fx = drag.node.kind === 'root' ? center.x : null;
      drag.node.fy = drag.node.kind === 'root' ? center.y : null;
      simulation.current?.alphaTarget(0);
    }
    if (!cancelled && drag.node && !drag.moved) activate(drag.node);
  }

  function zoom(factor: number) {
    setView(old => {
      const nextWidth = Math.max(width / 3, Math.min(width * 1.35, old.width * factor));
      const nextHeight = nextWidth * height / width;
      return {width: nextWidth, height: nextHeight, x: old.x + (old.width - nextWidth) / 2,
        y: old.y + (old.height - nextHeight) / 2};
    });
  }

  return <section className="qkg-elastic" aria-label="弹性知识图谱">
    <div className="qkg-elastic-toolbar">
      <p>拖动节点看关联节点移动。拖动空白处平移，点击知识点看详情。</p>
      <div role="group" aria-label="视图缩放">
        <button type="button" aria-label="缩小" onClick={() => zoom(1.25)}><Minus size={16} aria-hidden="true"/></button>
        <button type="button" aria-label="放大" onClick={() => zoom(.8)}><Plus size={16} aria-hidden="true"/></button>
        <button type="button" aria-label="恢复全图" onClick={() => setView(fullView)}><RotateCcw size={15} aria-hidden="true"/></button>
      </div>
    </div>
    <svg ref={svg} className="qkg-elastic-canvas" role="group" aria-label="全部知识节点"
      viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
      onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerEnd}
      onPointerCancel={event => pointerEnd(event, true)} onLostPointerCapture={event => pointerEnd(event, true)}>
      <defs><marker id={arrow} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto">
        <path d="M0 0 L8 4 L0 8Z" fill="context-stroke"/>
      </marker></defs>
      {scene.links.map(({source, target, kind}) => {
        const active = kind === 'prerequisite' && (source.id === selected || target.id === selected);
        const end = kind === 'prerequisite' ? edgeEnd(target, source) : target;
        return <line key={kind + source.id + ':' + target.id} aria-hidden="true"
          className={`qkg-elastic-${kind}${active ? ' active' : ''}`} data-group={target.group}
          x1={source.x} y1={source.y} x2={end.x} y2={end.y}
          markerEnd={kind === 'prerequisite' ? 'url(#' + arrow + ')' : undefined}/>;
      })}
      {scene.nodes.map(node => {
        const {w, h} = dimensions(node);
        const active = node.kind === 'chapter' ? node.group === focusGroup : node.id === selected;
        return <g key={node.id} data-force-node={node.id} data-group={node.group} data-kind={node.kind}
          data-selected={active || undefined} data-muted={!!focusGroup && !!node.group && node.group !== focusGroup || undefined}
          transform={`translate(${node.x},${node.y})`} role="button" aria-label={node.label} tabIndex={0}
          onClick={event => {if (event.detail === 0) activate(node);}}
          onKeyDown={event => {if (event.key === 'Enter' || event.key === ' ') {event.preventDefault(); activate(node);}}}>
          <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={node.kind === 'point' ? 12 : 17}/>
          {node.kind==='point'&&<circle cx={w/2-4} cy={-h/2+4} r={6} fill={colors[progress[node.id]?.status]||'#a7b3b1'} stroke="white"><title>{progress[node.id]?.status_label||'尚未测评'}</title></circle>}
          <text textAnchor="middle" dominantBaseline="central">{node.label}</text>
        </g>;
      })}
    </svg>
    <p className="qkg-elastic-legend">实线是章节归属，虚线箭头是先修关系。灰色未测，红色需练习，黄色有辅助，蓝色需复测，绿色有多题独立证据。</p>
  </section>;
}
