import {ArrowRight,BookOpen,Clock3} from 'lucide-react';
import RichText from './RichText';
import './planner-course-result.css';

export type PlannerCourse={id:string;title:string;description:string;goal:string;learning_depth?:string|null;started:boolean;sections:{id:string;position:number;title:string;objective:string;outcomes:string[];estimated_minutes:number;started:boolean}[]};
export type CourseToolResult={operation:string;courses:PlannerCourse[];total?:number};
const depths:Record<string,string>={overview:'快速了解',systematic:'系统理解',application:'学会应用'};
export default function PlannerCourseResult({result,digital=false}:{result:CourseToolResult;digital?:boolean}){
 return <div className="planner-created-courses" aria-label="教学安排 Agent 的课程操作结果">{result.courses.map(course=><section className="planner-created-course" key={course.id} data-course-id={course.id}>
  <header><BookOpen size={19}/><div><h3><RichText text={course.title}/></h3><span>{course.sections.length} 节小课{course.learning_depth?` · ${depths[course.learning_depth]||course.learning_depth}`:''}</span></div><a href={`/?course=${encodeURIComponent(course.id)}`}>课程主页<ArrowRight size={14}/></a></header>
  <p><RichText text={course.goal||course.description||'进入课程查看学习目标。'}/></p>
  <ol>{course.sections.map(section=><li key={section.id}><a href={`${digital?'/digital-classroom':'/'}?course=${encodeURIComponent(course.id)}&section=${encodeURIComponent(section.id)}`}><span className="planner-course-order">{section.position}</span><div><strong><RichText text={section.title}/></strong><p><RichText text={section.objective}/></p><small><Clock3 size={12}/>{section.estimated_minutes} 分钟 · {section.started?'继续本节':'开始本节'}</small></div><ArrowRight size={16}/></a></li>)}</ol>
  {!course.sections.length&&<small>这门课程还没有路线，可以让教学安排 Agent 规划小课。</small>}
 </section>)}</div>;
}
