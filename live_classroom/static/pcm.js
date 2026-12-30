class Capture extends AudioWorkletProcessor {
  constructor(){super();this.buffer=new Int16Array(512);this.index=0}
  process(inputs) {
    for(const value of inputs[0]?.[0]||[]){
      this.buffer[this.index++]=Math.round(Math.max(-1,Math.min(1,value))*32767);
      if(this.index===512){
        this.port.postMessage(this.buffer.buffer);
        this.buffer=new Int16Array(512);this.index=0;
      }
    }
    return true;
  }
}
registerProcessor('capture',Capture);
