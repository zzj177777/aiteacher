import React, {lazy, Suspense} from 'react';
import {createRoot} from 'react-dom/client';
import CourseLibrary from './CourseLibrary';
import 'katex/dist/katex.min.css';
import './rich-text.css';
import {quadraticGraphPath} from './quadraticKnowledge';

const QuadraticKnowledgeGraph = lazy(() => import('./QuadraticKnowledgeGraph'));
const LinearAlgebraKnowledgeGraph = lazy(() => import('./LinearAlgebraKnowledgeGraph'));
const LearningProfile = lazy(() => import('./LearningProfile'));
const ExamAnalysis = lazy(() => import('./ExamAnalysis'));
const DigitalClassroom = lazy(() => import('./DigitalClassroom'));
const PromptWorkbench = lazy(() => import('./PromptWorkbench'));

const pages = {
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
      <page.Component />
    </Suspense> : <CourseLibrary />}
  </React.StrictMode>,
);
