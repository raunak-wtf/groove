export type Sound = { fade:number; bass:number; mid:number; treble:number; level:boolean; saver:boolean; repeatAll:boolean; gapless:boolean; haptics:boolean; theme:string };
export const defaults:Sound={fade:0,bass:0,mid:0,treble:0,level:false,saver:false,repeatAll:false,gapless:true,haptics:true,theme:"indigo"};

// Attach only on user interaction. The normal HTML audio path stays available
// on browsers that don't support Web Audio.
export class AudioDesk {
  private ctx?:AudioContext;
  private filters:BiquadFilterNode[]=[];
  private compressor?:DynamicsCompressorNode;
  private attached=new WeakSet<HTMLAudioElement>();
  private fading?:HTMLAudioElement;
  private timer?:number;
  prepared?:HTMLAudioElement;
  configure(audio:HTMLAudioElement,s:Sound){
    if(typeof AudioContext==="undefined"||(!this.ctx&&!s.level&&!s.bass&&!s.mid&&!s.treble))return;
    if(!this.ctx){
      const ctx=this.ctx=new AudioContext();
      this.filters=[120,1100,7000].map((hz,i)=>{
        const filter=ctx.createBiquadFilter();
        filter.type=i===0?"lowshelf":i===2?"highshelf":"peaking";
        filter.frequency.value=hz;return filter;
      });
      const compressor=this.compressor=ctx.createDynamicsCompressor();
      this.filters[0].connect(this.filters[1]).connect(this.filters[2]).connect(compressor).connect(ctx.destination);
    }
    if(!this.attached.has(audio)){
      this.ctx.createMediaElementSource(audio).connect(this.filters[0]);
      this.attached.add(audio);
    }
    void this.ctx.resume().catch(()=>{});
    this.filters.forEach((filter,i)=>filter.gain.setTargetAtTime([s.bass,s.mid,s.treble][i],this.ctx!.currentTime,.025));
    this.compressor!.threshold.value=s.level?-20:0;
    this.compressor!.ratio.value=s.level?4:1;
  }
  prepare(src:string){
    if(this.prepared?.getAttribute("src")===src)return;
    this.discard();
    const a=this.prepared=new Audio();
    a.preload="auto";a.src=src;
  }
  discard(){
    if(this.prepared){this.prepared.removeAttribute("src");this.prepared.load();this.prepared=undefined;}
  }
  stopFade(){
    clearInterval(this.timer);
    this.fading?.pause();this.fading=undefined;
  }
  advance(old:HTMLAudioElement,src:string,seconds:number,volume:number){
    this.stopFade();
    const a=this.prepared;
    if(!a||a.getAttribute("src")!==src||a.error){this.discard();old.volume=volume;return old;}
    this.prepared=undefined;
    a.muted=old.muted;
    a.volume=volume;
    if(!seconds||old.paused){old.pause();return a;}
    this.fading=old;
    a.volume=0;
    const start=performance.now();
    this.timer=window.setInterval(()=>{
      const t=Math.min(1,(performance.now()-start)/(1000*seconds));
      old.volume=volume*(1-t);
      a.volume=volume*t;
      if(t===1||a.paused){this.stopFade();a.volume=volume;}
    },35);
    return a;
  }
  dispose(){this.stopFade();this.discard();void this.ctx?.close();this.ctx=undefined;this.attached=new WeakSet();}
}
