import {Component, type ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import TeachingDrawing,{type DrawingSpec} from './TeachingDrawing';

class Fallback extends Component<{children: ReactNode}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true}}
  render(){return this.state.failed?<p role="status">演示暂不可用，可以继续听讲。</p>:this.props.children}
}

export function mount(host:HTMLElement,spec:DrawingSpec,onDraft?:(text:string)=>boolean){
  const root=createRoot(host);
  root.render(<Fallback><TeachingDrawing spec={spec} onDraft={onDraft}/></Fallback>);
  return ()=>root.unmount();
}
