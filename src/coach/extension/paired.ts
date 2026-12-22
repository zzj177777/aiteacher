import {site} from '../bridge';
import {api,type Overview,type Round} from '../model';
import type {CoachClient} from './client';

export function pairedClient(token:string):CoachClient{
  return {
    async resume(problem){
      const info=await api<Overview>(token);
      const last=info.history.find(r=>r.number===problem.number&&r.mode==='practice');
      if(last&&!last.finished)return api<Round>(token,'/rounds/'+last.id);
    },
    start:problem=>api<Round>(token,'/rounds',{number:problem.number,mode:'practice'}),
    submit:(round,turn)=>api<Round>(token,'/rounds/'+round.id,turn),
    speech:(id,i)=>api<Blob>(token,'/rounds/'+id+'/speech/'+i),
    workspace:site+'/java-practice'
  };
}
