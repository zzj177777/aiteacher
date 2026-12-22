import type {Problem,Round,Track} from '../model';

export type CoachAction='idea'|'guide'|'analyze'|'interview'|'concept';
export type CoachTurn={
  revision:number; seconds:number; action:CoachAction|'save'; text:string; code?:string; track?:Track;
};
export type CoachClient={
  resume:(problem:Problem)=>Promise<Round|undefined>;
  start:(problem:Problem)=>Promise<Round>;
  submit:(round:Round,turn:CoachTurn)=>Promise<Round>;
  speech?:(id:string,index:number)=>Promise<Blob>;
  workspace?:string;
};
