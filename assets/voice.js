// Speaks translations. Shared by index.html and call.html.
// Uses Google's human-sounding Chirp 3 HD voices when the owner has saved a Google key on this device,
// otherwise the most natural voice the device offers.
const PhoneScribeVoice=(()=>{
  // Robotic and joke voices that Apple devices list next to the good ones, and eSpeak.
  // Names from https://github.com/readium/speech (json/filters).
  const ROBOTIC=/^(eddy|flo|grandma|grandpa|jacques|reed|rocko|sandy|shelley|fred|junior|kathy|ralph|albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox)\b|espeak/i;
  const ALIAS={no:"nb",iw:"he",in:"id",cmn:"zh"};   // older or alternative codes some devices use
  const SAMPLE={en:"Hello, it's nice to talk with you.",es:"Hola, me alegra hablar contigo.",zh:"你好，很高兴和你交谈。",hi:"नमस्ते, आपसे बात करके अच्छा लगा।",ar:"مرحبًا، يسعدني التحدث معك.",fr:"Bonjour, ravi de vous parler.",pt:"Olá, é um prazer falar com você.",ru:"Здравствуйте, приятно с вами поговорить.",ja:"こんにちは。お話しできてうれしいです。",de:"Hallo, schön, mit Ihnen zu sprechen.",ko:"안녕하세요, 이야기하게 되어 반갑습니다.",vi:"Xin chào, rất vui được nói chuyện với bạn.",tr:"Merhaba, sizinle konuşmak çok güzel.",it:"Ciao, è un piacere parlare con te.",th:"สวัสดี ยินดีที่ได้คุยกับคุณ",pl:"Dzień dobry, miło mi z tobą rozmawiać.",uk:"Вітаю, приємно з вами поговорити.",nl:"Hallo, leuk om met je te praten.",id:"Halo, senang berbicara dengan Anda.",ro:"Bună ziua, mă bucur să vorbesc cu tine.",el:"Γεια σας, χαίρομαι που μιλάμε.",cs:"Dobrý den, rád s vámi mluvím.",sv:"Hej, trevligt att prata med dig.",he:"שלום, נעים לדבר איתך.",hu:"Jó napot, örülök, hogy beszélünk.",da:"Hej, det er rart at tale med dig.",fi:"Hei, mukava jutella kanssasi.",nb:"Hei, det er hyggelig å snakke med deg.",ms:"Helo, gembira bercakap dengan anda.",ca:"Hola, m'alegra parlar amb tu."};
  // Best English voices first, following Readium's recommended order (json/en.json).
  const ENGLISH=[/Emma.*Natural/,/Ava.*Natural/,/Jenny.*Natural/,/^Ava\b/,/^Zoe\b/,/^Allison\b/,/^Nicky\b/,/^Samantha\b/,/^Joelle\b/,/^Evan\b/,/^Nathan\b/,/^Tom\b/,/^Alex\b/,/^Aaron\b/];
  const englishRank=v=>{const i=ENGLISH.findIndex(x=>x.test(v.name));return i<0?0:1-i/ENGLISH.length};
  const supported="speechSynthesis" in window;
  const tag=l=>{const [b,...rest]=l.replace(/_/g,"-").split("-");return [ALIAS[b.toLowerCase()]||b.toLowerCase(),...rest].join("-")};
  const base=l=>tag(l).split("-")[0];
  const key=code=>"ps-voice-"+base(code);
  const id=v=>v.voiceURI+"|"+v.name;
  const score=(v,code)=>(/natural|neural/i.test(v.name)?8:/premium|enhanced|siri/i.test(v.name+v.voiceURI)?7:/google/i.test(v.name)?5:0)
    +(tag(v.lang).toLowerCase()===code.toLowerCase()?2:0)+(base(code)==="en"?englishRank(v):0)
    -(/super-compact/i.test(v.voiceURI)?1:0);

  // Voices for a language, best first. Robotic ones appear only when there is nothing else.
  function list(code){
    if(!supported)return [];
    const seen=new Set();
    const all=speechSynthesis.getVoices().filter(v=>base(v.lang)===base(code)
      &&!/^zh-HK/i.test(tag(v.lang))                    // Cantonese, not Mandarin
      &&!seen.has(id(v))&&seen.add(id(v)));
    const good=all.filter(v=>!ROBOTIC.test(v.name));
    return (good.length?good:all).sort((a,b)=>score(b,code)-score(a,code));
  }
  function best(code){
    let saved=null;try{saved=localStorage.getItem(key(code))}catch{}
    const vs=list(code);
    return vs.find(v=>id(v)===saved)||vs[0];
  }
  const remember=(code,value)=>{try{localStorage.setItem(key(code),value)}catch{}};
  function utterance(text,code){
    const u=new SpeechSynthesisUtterance(text),v=best(code);
    u.lang=v?v.lang.replace(/_/g,"-"):code;if(v)u.voice=v;
    u.rate=.95;                                          // a touch slower sounds calmer and is easier to follow
    return u;
  }
  // True only when the device has told us its voices and none speak this language.
  const missing=code=>supported&&speechSynthesis.getVoices().length>0&&!list(code).length;
  if(supported)speechSynthesis.getVoices();              // starts loading the list

  // ---------- human-sounding voices (Google Cloud Text-to-Speech, Chirp 3 HD) ----------
  // The key stays in this browser. It is never put in the page, the invite link or the call.
  const HUMAN_VOICES=[["Sulafat","woman"],["Aoede","woman"],["Kore","woman"],["Achird","man"],["Charon","man"],["Puck","man"]];
  const HUMAN_LANG={ar:"ar-XA",zh:"cmn-CN"},NOT_HUMAN=["ca","ms"];   // no Chirp 3 HD voice for Catalan or Malay
  const FREE_LIMIT=900000;                                // Google gives 1,000,000 free characters a month; stop short of it
  const get=k=>{try{return localStorage.getItem(k)||""}catch{return ""}};
  const put=(k,v)=>{try{v?localStorage.setItem(k,v):localStorage.removeItem(k)}catch{}};
  const month=()=>"ps-human-used-"+new Date().toISOString().slice(0,7);
  const human={
    voices:HUMAN_VOICES,limit:FREE_LIMIT,error:"",
    get key(){return get("ps-google-key")},set key(v){put("ps-google-key",v.trim());human.error=""},
    get voice(){const v=get("ps-human-voice");return HUMAN_VOICES.some(x=>x[0]===v)?v:HUMAN_VOICES[0][0]},set voice(v){put("ps-human-voice",v)},
    get used(){return Number(get(month()))||0},
    ready:code=>Boolean(human.key)&&!NOT_HUMAN.includes(base(code)),
    // Returns MP3 audio as base64, or null when the device voice should be used instead.
    async make(text,code,voice=human.voice){
      if(!human.ready(code)||!text)return null;
      if(human.used+text.length>FREE_LIMIT){human.error="This month's free allowance is used up, so the phone's own voice is speaking.";return null}
      const lang=HUMAN_LANG[base(code)]||code;
      try{
        const res=await fetch("https://texttospeech.googleapis.com/v1/text:synthesize",{
          method:"POST",headers:{"content-type":"application/json","x-goog-api-key":human.key},signal:AbortSignal.timeout(6000),
          body:JSON.stringify({input:{text},voice:{languageCode:lang,name:`${lang}-Chirp3-HD-${voice}`},audioConfig:{audioEncoding:"MP3",speakingRate:.95}})});
        const data=await res.json();
        if(!res.ok)throw new Error(data.error?.message||"error "+res.status);
        put(month(),String(human.used+text.length));
        human.error="";
        return data.audioContent||null;
      }catch(e){human.error="Google voice problem, so the phone's own voice is speaking: "+e.message;return null}
    },
  };

  // ---------- playing, one phrase at a time ----------
  const player=new Audio();
  let unlocked=false,voiceUnlocked=false,current=null,line=Promise.resolve(),turn=0,stopCurrent=null;
  // Phones only let a page make sound after a tap, so play silence once from inside one.
  // `audio:false` skips the MP3 player when only the phone's own voice will be used.
  function unlock({audio=true}={}){
    if(audio&&!unlocked)try{unlocked=true;
      // 0.05 s of silence as a WAV file
      player.src="data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YSADAAAA"+"A".repeat(1066)+"==";player.play().catch(()=>{})}catch{}
    if(supported&&!voiceUnlocked)try{voiceUnlocked=true;const u=new SpeechSynthesisUtterance(" ");u.volume=0;speechSynthesis.speak(u)}catch{}
  }
  const playAudio=b64=>new Promise((res,rej)=>{
    let over=false;
    // If the phone pauses the sound (a call, a notification) "ended" never comes, so watch for that too.
    const watch=setInterval(()=>{if(player.paused)end(res)()},1000);
    const end=f=>v=>{if(over)return;over=true;clearInterval(watch);player.onended=player.onerror=stopCurrent=null;f(v)};
    stopCurrent=()=>{player.pause();end(res)()};
    player.onended=end(res);player.onerror=end(rej);
    player.src="data:audio/mpeg;base64,"+b64;
    player.play().catch(end(rej));
  });
  const playDevice=(text,code)=>new Promise(res=>{
    if(!supported)return res();
    const u=current=utterance(text,code);let timer,over=false;
    const end=()=>{if(over)return;over=true;clearInterval(timer);stopCurrent=null;res()};
    stopCurrent=()=>{end();speechSynthesis.cancel()};
    u.onend=u.onerror=end;
    // Some browsers never report the end.
    setTimeout(()=>{if(!over)timer=setInterval(()=>{if(!speechSynthesis.speaking)end()},500)},Math.max(5000,text.length*130));
    speechSynthesis.speak(u);
  });
  // A quiet, very short word in the phone's own voice. See listen() in index.html for why iPhones need it.
  const cue=()=>new Promise(res=>{
    if(!supported)return res();
    const u=current=utterance("OK","en-US");u.volume=.2;u.rate=1.2;
    const t=setTimeout(res,2500);
    u.onend=u.onerror=()=>{clearTimeout(t);res()};
    speechSynthesis.speak(u);
  });
  // Speaks after anything already queued. `audio` is ready-made MP3 from the other side of a call,
  // `voice` one of human.voices. Resolves to "device" when the phone's own voice spoke last.
  function speak(text,code,{audio=null,device=false,voice}={}){
    const mine=turn,ready=audio?Promise.resolve(audio):device?Promise.resolve(null):human.make(text,code,voice);
    return line=line.then(async()=>{
      const mp3=await ready;
      if(mine!==turn)return;
      if(mp3)try{return await playAudio(mp3)}catch{}
      if(mine===turn){await playDevice(text,code);return "device"}
    });
  }
  function hush(){turn++;if(stopCurrent)stopCurrent();if(supported)speechSynthesis.cancel()}
  return {list,best,id,remember,missing,human,unlock,cue,speak,hush,sample:code=>SAMPLE[base(code)]||SAMPLE.en};
})();
