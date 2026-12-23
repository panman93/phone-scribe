// Hands-free two-way translation for index.html, using Google's Gemini Live Translate.
// https://ai.google.dev/gemini-api/docs/live-api/live-translate
//
// The microphone stays open and goes to two connections at once: one translates everything into B's language,
// the other into A's. Each stays silent when it hears its own target language, so whoever speaks, exactly one
// answers, and nobody has to say whose turn it is.
const PhoneScribeFlow=(()=>{
  const URL="wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=";
  const MODEL="models/gemini-4-live-translate",VOICE="Kore";
  const PAUSE=900;        // ms of quiet before a translation is spoken, so it doesn't talk over the person
  const STALE=1500;       // speak anyway this long after the translation is complete, in case the room is noisy
  const TAIL=.4;          // s to keep ignoring the mic after the phone stops speaking
  const TARGET={"zh-CN":"zh-Hans","pt-BR":"pt-BR"},SAME={cmn:"zh",iw:"he",no:"nb"};
  const target=code=>TARGET[code]||code.split("-")[0];
  const base=code=>{const b=code.toLowerCase().split("-")[0];return SAME[b]||b};
  const SILENCE=btoa("\0".repeat(3200));
  const encode=pcm=>btoa(String.fromCharCode(...new Uint8Array(pcm.buffer,pcm.byteOffset,pcm.byteLength)));
  const supported=Boolean(window.AudioWorkletNode&&window.WebSocket&&navigator.mediaDevices?.getUserMedia);

  let run=null;           // the conversation in progress

  // Opens one connection. onReady, onContent and onClose are never called after close().
  function connect(key,code,{onReady,onContent,onLeaving,onClose}){
    const ws=new WebSocket(URL+encodeURIComponent(key));
    ws.binaryType="arraybuffer";
    let live=true,ready=false;
    const slow=setTimeout(()=>finish("The connection to Google timed out."),12000);
    function finish(reason){if(!live)return;close();onClose(reason)}
    function close(){live=false;clearTimeout(slow);try{ws.close(1000)}catch{}}
    ws.onopen=()=>ws.send(JSON.stringify({setup:{
      model:MODEL,inputAudioTranscription:{},outputAudioTranscription:{},
      generationConfig:{responseModalities:["AUDIO"],
        speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:VOICE}}},
        translationConfig:{targetLanguageCode:target(code),echoTargetLanguage:false}},
    }}));
    ws.onmessage=e=>{
      if(!live)return;
      const m=JSON.parse(typeof e.data==="string"?e.data:new TextDecoder().decode(e.data));
      if(m.setupComplete){ready=true;clearTimeout(slow);onReady?.()}
      if(m.serverContent)onContent?.(m.serverContent);
      if(m.goAway)onLeaving?.();
    };
    ws.onclose=e=>finish(e.reason||`Connection closed (${e.code}).`);
    return {close,get ready(){return ready},send(data){
      if(live&&ready&&ws.readyState===1)ws.send(JSON.stringify({realtimeInput:{audio:{data,mimeType:"audio/pcm;rate=16000"}}}));
    }};
  }

  // What to tell the person, or null when it is worth simply connecting again.
  function explain(reason){
    if(/api.?key|permission|unauthenticated|forbidden/i.test(reason))return "Google didn't accept the key. Check it under Natural conversation below.";
    if(/quota|exhausted|rate.?limit|billing/i.test(reason))return "Google's free limit is reached for now. Wait a minute and press Start again.";
    return null;
  }

  // Resolves to "" when the key works, otherwise to the problem.
  const check=key=>new Promise(res=>{
    const c=connect(key,"en-US",{onReady:()=>{c.close();res("")},onClose:r=>res(explain(r)||r)});
  });

  // ui: status(text), live(text), card(side) -> {said(text),out(text)}, stopped(message)
  // Call from a tap, because phones only allow sound that starts from one.
  async function start({key,langA,langB,ui}){
    stop();
    const session=navigator.audioSession;
    if(session)try{session.type="play-and-record"}catch{}
    const ctx=new (window.AudioContext||window.webkitAudioContext)();
    const me=run={ctx,stream:null,sides:[],sources:new Set()};
    const fail=message=>{if(run===me){stop();ui.stopped(message)}};
    ctx.resume();
    ui.status("Starting the microphone…");
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}});
      if(run!==me){stream.getTracks().forEach(t=>t.stop());return}
      me.stream=stream;
      stream.getAudioTracks()[0].onended=()=>fail("The microphone was turned off. Press Start to go on.");
      await ctx.audioWorklet.addModule("assets/mic-worklet.js");
      if(ctx.state!=="running")ctx.resume();
    }catch(e){
      fail(e.name==="NotAllowedError"?"The microphone is blocked for this site. On iPhone, tap the page menu in the address bar > Website Settings > Microphone > Allow, then reload."
        :`Couldn't start the microphone: ${e.message||e.name}`);
      return;
    }
    if(run!==me)return;

    let queue=[],playEnd=-1,lastLoud=0,lastChunk=0,floor=.01,talking=false,shown="";
    const say=text=>{if(text!==shown)ui.status(shown=text)};
    const speaking=()=>ctx.currentTime<playEnd+TAIL;

    // from: who is speaking when this connection answers. code: the language it translates into.
    function side(from,code){
      const s={from,code,heard:"",card:null,said:"",out:"",conn:null,leaving:false,tries:0};
      s.open=()=>{
        s.conn?.close();s.leaving=false;
        let since=0;
        s.conn=connect(key,code,{
          onReady:()=>{since=performance.now()},
          onContent:c=>content(s,c),
          onLeaving:()=>{s.leaving=true},      // Google ends a connection after an hour; swap at a quiet moment
          onClose:reason=>{
            if(run!==me)return;
            const problem=explain(reason);
            if(since&&performance.now()-since>20000)s.tries=0;
            if(problem||++s.tries>3){fail(problem||`Lost the connection to Google. ${reason} Press Start to try again.`);return}
            setTimeout(()=>{if(run===me)s.open()},s.tries*700);
          },
        });
      };
      return s;
    }
    function content(s,c){
      const input=c.inputTranscription,output=c.outputTranscription;
      // Words already in this connection's own language belong to the other person.
      if(input?.text&&!(input.languageCode&&base(input.languageCode)===base(s.code))){
        if(s.card)s.card.said(s.said+=input.text);
        else ui.live((s.heard+=input.text).trim());
      }
      if(output?.text){
        if(!s.card){
          s.card=ui.card(s.from);s.said=s.heard;s.out="";
          s.card.said(s.said);
          for(const x of me.sides)x.heard="";
          ui.live("");
        }
        s.card.out(s.out+=output.text);
      }
      for(const part of c.modelTurn?.parts||[])if(part.inlineData?.data){queue.push(part.inlineData.data);lastChunk=performance.now()}
      if(c.turnComplete)s.card=null;
    }
    function play(){
      for(const data of queue){
        const bytes=Uint8Array.from(atob(data),x=>x.charCodeAt(0)),view=new DataView(bytes.buffer),n=bytes.length>>1;
        if(!n)continue;
        const buffer=ctx.createBuffer(1,n,24000),samples=buffer.getChannelData(0);
        for(let i=0;i<n;i++)samples[i]=view.getInt16(i*2,true)/32768;
        const source=ctx.createBufferSource();
        source.buffer=buffer;source.connect(ctx.destination);
        const at=Math.max(playEnd,ctx.currentTime+.05);
        source.start(at);playEnd=at+buffer.duration;
        me.sources.add(source);source.onended=()=>me.sources.delete(source);
      }
      queue=[];
    }

    me.sides=[side("A",langB),side("B",langA)];
    for(const s of me.sides)s.open();

    const mic=ctx.createMediaStreamSource(me.stream),node=new AudioWorkletNode(ctx,"mic",{numberOfOutputs:0});
    mic.connect(node);
    // Runs every 100 ms.
    node.port.onmessage=({data:{pcm,level}})=>{
      if(run!==me)return;
      const now=performance.now();
      const busy=speaking();
      if(!busy){
        floor=Math.max(.0005,Math.min(level,floor*1.02));
        if(level>Math.max(.008,floor*3))lastLoud=now;
        if(talking){                             // the phone just finished: whatever comes next is a new turn
          talking=false;
          for(const s of me.sides){s.card=null;s.heard=""}
        }
      }
      // While the phone speaks, silence is sent instead, or it would translate its own voice back again.
      const data=busy?SILENCE:encode(pcm);
      for(const s of me.sides)s.conn.send(data);
      if(queue.length&&(busy||now-lastLoud>PAUSE||now-lastChunk>STALE)){play();talking=true}
      const quiet=!busy&&!queue.length&&now-lastLoud>PAUSE;
      for(const s of me.sides)if(s.leaving&&quiet)s.open();
      say(!me.sides.every(s=>s.conn.ready)?"Connecting…"
        :talking?"Speaking the translation…"
        :"Listening. Either of you can talk. Pause to hear the translation.");
    };
    // A phone call or Siri pauses the page's sound.
    me.wake=()=>{if(run===me&&document.visibilityState==="visible"&&ctx.state!=="running")ctx.resume().catch(()=>{})};
    document.addEventListener("visibilitychange",me.wake);
    ctx.onstatechange=me.wake;
  }

  function stop(){
    const me=run;run=null;
    if(!me)return;
    document.removeEventListener("visibilitychange",me.wake);
    me.ctx.onstatechange=null;
    for(const s of me.sides)s.conn?.close();
    for(const s of me.sources)try{s.stop()}catch{}
    me.stream?.getTracks().forEach(t=>{t.onended=null;t.stop()});
    me.ctx.close().catch(()=>{});
    if(navigator.audioSession)try{navigator.audioSession.type="auto"}catch{}
  }
  return {supported,start,stop,check};
})();
