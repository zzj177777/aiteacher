import {useEffect, useRef, useState, type ReactNode} from 'react';
import {
  GraduationCap, PencilLine, User, BookOpen, Bot, CalendarDays, ChartNoAxesColumn, ChevronDown, ChevronRight,
  CodeXml, FileScan, FolderOpen, House, Menu, Network, PanelLeftClose, PanelLeftOpen, X,
} from 'lucide-react';
import {ensureLearningLibrary} from './learningLibraryAccess';

interface ShellProps {
  children: ReactNode;
  title: string;
  actions?: ReactNode;
  onHome?: () => void;
  onCourses?: () => void;
  onMaterials?: () => void;
  courses?: boolean;
}

export default function StudentShell({children, title, actions, onHome, onCourses, onMaterials, courses}: ShellProps) {
  const [drawer, setDrawer] = useState(false);
  const [compact, setCompact] = useState(false);
  const [graphs, setGraphs] = useState(false);
  const [username, setUsername] = useState('');
  const menu = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const path = location.pathname;
  const today = new Date();
  useEffect(() => {
    ensureLearningLibrary().then(access => setUsername(access.username || '')).catch(() => {});
  }, []);
  useEffect(() => {
    if (!drawer) return;
    close.current?.focus();
    const dismiss = (e: KeyboardEvent) => { if (e.key === 'Escape') setDrawer(false); };
    const desktop = matchMedia('(min-width: 901px)');
    const resize = () => setDrawer(false);
    desktop.addEventListener('change', resize);
    document.addEventListener('keydown', dismiss);
    return () => {
      document.removeEventListener('keydown', dismiss);
      desktop.removeEventListener('change', resize);
      menu.current?.focus();
    };
  }, [drawer]);

  return <div className={'student-shell'+(drawer?' drawer-open':'')+(compact?' compact-nav':'')}>
    {drawer && <div className="nav-shade" onClick={() => setDrawer(false)}/>}
    <aside className="student-nav" id="student-nav" aria-label="学习空间">
      <div className="nav-brand">
        <a href="/?home" title="AI 私教">
          <svg width="39" height="39" viewBox="0 0 40 40" aria-hidden="true">
            <defs><linearGradient id="brand" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#9682ff"/><stop offset="1" stopColor="#5141e6"/></linearGradient></defs>
            <rect width="40" height="40" rx="12" fill="url(#brand)"/>
            <path fill="white" d="M7 12q6 0 12 4v15q-5-4-12-4zm14 5q3-2 5-2l2 4 3-5 2-1v14q-7 0-12 4z"/>
            <path fill="white" d="M27 4q1.2 5 6 6-5 1-6 6-1-5-6-6 5-1 6-6"/>
          </svg>
          <strong>AI 私教</strong>
        </a>
        <button ref={close} className="mobile-nav-toggle" aria-label="关闭导航" onClick={()=>setDrawer(false)}><X/></button>
      </div>
      <nav aria-label="学习导航">
        <div className="nav-group" onClick={()=>setDrawer(false)}>
          <a title="学习首页" href="/?home" aria-current={path==='/'&&!courses?'page':undefined}
            onClick={e=>{if(onHome){e.preventDefault();onHome();}}}><House/><span>学习首页</span></a>
          <a title="学习中心" href="/learn" aria-current={path==='/learn'?'page':undefined}><GraduationCap/><span>学习中心</span></a>
          <a title="刷题中心" href="/practice" aria-current={path==='/practice'?'page':undefined}><PencilLine/><span>刷题中心</span></a>
          <a title="我的课程"  href="/?home&view=courses" aria-current={courses?'page':undefined}
            onClick={e=>{if(onCourses){e.preventDefault();onCourses();}}}><BookOpen/><span>我的课程</span></a>
          <a title="学习档案" href="/learning-profile" aria-current={path==='/learning-profile'?'page':undefined}><ChartNoAxesColumn/><span>学习档案</span></a>
        </div>
        <div className="nav-group">
          <small>学习工具</small>
          <a title="Java 陪练" href="/java-practice" aria-current={path==='/java-practice'?'page':undefined}><CodeXml/><span>Java 陪练</span></a>
          <a title="试卷分析" href="/exam-analysis" aria-current={path.startsWith('/exam-')?'page':undefined}><FileScan/><span>试卷分析</span></a>
          <button aria-label="知识图谱" title="知识图谱" aria-expanded={graphs} onClick={()=>{setCompact(false);setGraphs(!graphs||compact);}}>
            <Network/><span>知识图谱</span><ChevronDown className="nav-more"/>
          </button>
          {graphs&&<div className="graph-links">
            <a href="/knowledge-graph/linear-algebra">线性代数</a>
            <a href="/knowledge-graph/quadratic-function">二次函数</a>
          </div>}
          <a title="数字人课堂" href="/digital-classroom"><Bot/><span>数字人课堂</span></a>
          {onMaterials?<button title="资料库" onClick={onMaterials}><FolderOpen/><span>资料库</span></button>
            :<a title="资料库" href="/?home&view=materials"><FolderOpen/><span>资料库</span></a>}
        </div>
      </nav>
      <button className="nav-compact" title={compact?'展开侧栏':'收起侧栏'} onClick={()=>{setGraphs(false);setCompact(!compact);}}>
        {compact?<PanelLeftOpen/>:<PanelLeftClose/>}<span>收起侧栏</span>
      </button>
      <a className="nav-account" title="我的账号" href="/account" aria-current={path==='/account'?'page':undefined}>
        <i aria-hidden="true"/><span><b>{username||'我的账号'}</b><small>{username?'账号管理':'登录 / 注册'}</small></span><ChevronRight className="nav-more"/>
      </a>
    </aside>
    <div className="student-content" inert={drawer}>
      <header className="student-top">
        <button className="mobile-nav-toggle" ref={menu} aria-label="打开导航" aria-controls="student-nav" aria-expanded={drawer} onClick={()=>setDrawer(true)}><Menu/></button>
        {path==='/'?<strong>{title}</strong>:<h1>{title}</h1>}
        <time><CalendarDays size={17}/>{today.toLocaleDateString('zh-CN',{month:'long',day:'numeric'})}　{today.toLocaleDateString('zh-CN',{weekday:'long'})}</time>
        {actions}
      </header>
      {children}
      <nav aria-label="快捷导航" className="bottom-dock">
        {([['首页','/?home',House],['学习','/learn',GraduationCap],['刷题','/practice',PencilLine],['学情','/learning-profile',ChartNoAxesColumn],['我的','/account',User]] as const).map(([name,url,Icon])=>
          <a key={name} href={url} aria-current={path===url.split('?')[0]?'page':undefined}><Icon size={21}/>{name}</a>)}
      </nav>
    </div>
  </div>;
}
