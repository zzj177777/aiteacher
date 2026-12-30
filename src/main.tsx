import React, {lazy, Suspense} from 'react';
import {createRoot} from 'react-dom/client';
import CourseLibrary from './CourseLibrary';
import 'katex/dist/katex.min.css';
import './rich-text.css';
import StudentShell from './StudentShell';
import './workspace.css';
import './hub.css';
import {quadraticGraphPath} from './quadraticKnowledge';

const QuadraticKnowledgeGraph = lazy(() => import('./QuadraticKnowledgeGraph'));
const LinearAlgebraKnowledgeGraph = lazy(() => import('./LinearAlgebraKnowledgeGraph'));
const LearningProfile = lazy(() => import('./LearningProfile'));
const ExamAnalysis = lazy(() => import('./ExamAnalysis'));
const DigitalClassroom = lazy(() => import('./DigitalClassroom'));
const PromptWorkbench = lazy(() => import('./PromptWorkbench'));

const JavaCoach=lazy(()=>import('./coach/JavaCoach'));
const Account=lazy(()=>import('./Account'));
const Admin=lazy(()=>import('./Admin'));

import Hub from './ContentHub';
const pages = {
  '/learn': {title:'学习中心',Component:Hub},
  '/practice': {title:'刷题中心',Component:Hub},
  '/ops': {title:'运营管理',Component:lazy(()=>import('./Operations'))},
  '/java-practice': {title:'Java 面试陪练',Component:JavaCoach},
  '/account': {title:'我的账号',Component:Account},
  '/admin': {title:'教学管理',Component:Admin},
  [quadraticGraphPath]: {title: '二次函数知识图谱', Component: QuadraticKnowledgeGraph},
  '/knowledge-graph/linear-algebra': {title: '线性代数知识图谱', Component: LinearAlgebraKnowledgeGraph},
  '/learning-profile': {title: '我的学习档案', Component: LearningProfile},
  '/exam-analysis': {title: '试卷分析', Component: ExamAnalysis},
  '/exam-ocr': {title: '试卷分析', Component: ExamAnalysis},
  '/digital-classroom': {title: '数字人课堂', Component: DigitalClassroom},
  '/prompt-debug': {title: '提示词工作台', Component: PromptWorkbench},
};

const page = pages[window.location.pathname as keyof typeof pages];
if (page) document.title = `${page.title} · AI 私教`;

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {page ? <Suspense fallback={<p>正在打开{page.title}…</p>}>
      {['/learn','/practice','/java-practice','/account','/learning-profile','/exam-analysis','/exam-ocr'].includes(location.pathname)
        ? <StudentShell title={page.title}><page.Component /></StudentShell>
        : <page.Component />}
    </Suspense> : <CourseLibrary />}
  </React.StrictMode>,
);
