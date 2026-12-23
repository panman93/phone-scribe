// Turns the microphone into 100 ms pieces of 16 kHz, 16-bit sound, which is what flow.js sends.
registerProcessor("mic",class extends AudioWorkletProcessor{
  constructor(){super();this.out=new Int16Array(1600);this.n=0;this.sum=0;this.count=0;this.at=0;this.energy=0}
  process([input]){
    const channel=input[0];
    if(channel)for(const x of channel){
      this.sum+=x;this.count++;this.at+=16000;
      if(this.at<sampleRate)continue;
      this.at-=sampleRate;
      const v=Math.max(-1,Math.min(1,this.sum/this.count));   // average of the samples that make up this one
      this.sum=this.count=0;
      this.energy+=v*v;this.out[this.n++]=v*32767;
      if(this.n===1600){
        this.port.postMessage({pcm:this.out,level:Math.sqrt(this.energy/1600)});
        this.n=0;this.energy=0;
      }
    }
    return true;
  }
});
