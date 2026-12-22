// Picks and plays the most natural voice this device offers. Shared by index.html and call.html.
const PhoneScribeVoice=(()=>{
  // Robotic and joke voices that Apple devices list next to the good ones, and eSpeak.
  // Names from https://github.com/readium/speech (json/filters).
  const ROBOTIC=/^(eddy|flo|grandma|grandpa|jacques|reed|rocko|sandy|shelley|fred|junior|kathy|ralph|albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox)\b|espeak/i;
  const ALIAS={no:"nb",iw:"he",in:"id",cmn:"zh"};   // older or alternative codes some devices use
  const SAMPLE={en:"Hello, it's nice to talk with you.",es:"Hola, me alegra hablar contigo.",zh:"你好，很高兴和你交谈。",hi:"नमस्ते, आपसे बात करके अच्छा लगा।",ar:"مرحبًا، يسعدني التحدث معك.",fr:"Bonjour, ravi de vous parler.",pt:"Olá, é um prazer falar com você.",ru:"Здравствуйте, приятно с вами поговорить.",ja:"こんにちは。お話しできてうれしいです。",de:"Hallo, schön, mit Ihnen zu sprechen.",ko:"안녕하세요, 이야기하게 되어 반갑습니다.",vi:"Xin chào, rất vui được nói chuyện với bạn.",tr:"Merhaba, sizinle konuşmak çok güzel.",it:"Ciao, è un piacere parlare con te.",th:"สวัสดี ยินดีที่ได้คุยกับคุณ",pl:"Dzień dobry, miło mi z tobą rozmawiać.",uk:"Вітаю, приємно з вами поговорити.",nl:"Hallo, leuk om met je te praten.",id:"Halo, senang berbicara dengan Anda.",ro:"Bună ziua, mă bucur să vorbesc cu tine.",el:"Γεια σας, χαίρομαι που μιλάμε.",cs:"Dobrý den, rád s vámi mluvím.",sv:"Hej, trevligt att prata med dig.",he:"שלום, נעים לדבר איתך.",hu:"Jó napot, örülök, hogy beszélünk.",da:"Hej, det er rart at tale med dig.",fi:"Hei, mukava jutella kanssasi.",nb:"Hei, det er hyggelig å snakke med deg.",ms:"Helo, gembira bercakap dengan anda.",ca:"Hola, m'alegra parlar amb tu."};
  const supported="speechSynthesis" in window;
  const tag=l=>{const [b,...rest]=l.replace(/_/g,"-").split("-");return [ALIAS[b.toLowerCase()]||b.toLowerCase(),...rest].join("-")};
  const base=l=>tag(l).split("-")[0];
  const key=code=>"ps-voice-"+base(code);
  const id=v=>v.voiceURI+"|"+v.name;
  const score=(v,code)=>(/natural|neural/i.test(v.name)?8:/premium|enhanced|siri/i.test(v.name+v.voiceURI)?7:/google/i.test(v.name)?5:0)
    +(tag(v.lang).toLowerCase()===code.toLowerCase()?2:0)-(/super-compact/i.test(v.voiceURI)?1:0);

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
  return {list,best,id,remember,utterance,missing,sample:code=>SAMPLE[base(code)]||SAMPLE.en};
})();
