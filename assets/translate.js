// Translates text with the free MyMemory service. Shared by index.html and call.html.
const phoneScribeTranslate=(()=>{
  const LIMIT=480;                                       // MyMemory refuses more than 500 characters at once
  const code=x=>x.split("-")[0]==="zh"?"zh-CN":x.split("-")[0];
  // Cuts long text at the end of a sentence, or else at a comma or space. Chinese and Thai may have neither.
  function split(text){
    const parts=[];
    let rest=text.trim();
    while(rest.length>LIMIT){
      const head=rest.slice(0,LIMIT);
      const cut=[/^[\s\S]*(?:[.!?…؟।](?=\s)|[。！？])/,/^[\s\S]*[,;:，、；،]/,/^[\s\S]*\s/]
        .map(x=>head.match(x)?.[0].length||0).find(n=>n>LIMIT/4)||LIMIT;
      parts.push(rest.slice(0,cut).trim());rest=rest.slice(cut).trim();
    }
    if(rest)parts.push(rest);
    return parts;
  }
  async function one(text,src,tgt){
    // mtonly: translate the sentence itself. Without it MyMemory may answer with a similar sentence someone else once translated.
    const r=await fetch("https://api.mymemory.translated.net/get?q="+encodeURIComponent(text)+"&mtonly=1&langpair="+code(src)+"|"+code(tgt),{signal:AbortSignal.timeout(12000)})
      .catch(e=>{throw new Error(e.name==="TimeoutError"?"the translator took too long to answer":"the translator can't be reached, check your internet connection")});
    if(r.status===429)throw Object.assign(new Error("The free translator's daily limit is used up on this internet connection. It resets within 24 hours."),{limit:true});
    if(!r.ok)throw new Error("translator error "+r.status);
    const d=await r.json();
    if(Number(d.responseStatus)!==200)throw new Error(d.responseDetails||"translator error");
    const t=document.createElement("textarea");t.innerHTML=d.responseData.translatedText;return t.value;
  }
  return async(text,src,tgt)=>(await Promise.all(split(text).map(p=>one(p,src,tgt)))).join(/^(zh|ja|th)/.test(tgt)?"":" ");
})();
