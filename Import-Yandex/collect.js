(()=>{
  if(!/^music\.yandex\.(ru|com|by|kz|uz|com\.tr)$/i.test(location.hostname)||document.querySelector("#aurix-list-export"))return;
  const host=document.createElement("div");
  host.id="aurix-list-export";
  const ui=host.attachShadow({mode:"closed"});
  ui.innerHTML='<style>:host{position:fixed;bottom:100px;right:16px;z-index:2147483647;font:14px/1.5 system-ui;color:#eeeaff}section{width:260px;max-width:76vw;border:1px solid #55476e;border-radius:18px;background:#171224;padding:18px;box-shadow:0 12px 55px #0007}b{font-size:15px;color:#cfbaff}button{border:0;border-radius:10px;font:600 13px system-ui;padding:10px;cursor:pointer;color:#271842;background:#cfbaff}#x{float:right;padding:0 6px;font-size:18px;background:none;color:white}#auto{background:#403254;color:white}button:disabled{opacity:.5}#last{font-size:12px;color:#c6bfd3;max-height:80px;overflow:auto;overflow-wrap:anywhere;white-space:pre-line}</style><section><button id="x">×</button><b>AURIX · <span id="counter"></span></b><p id="info">Пролистай список сверху вниз или нажми «Прокрутить». Сверь число треков перед сохранением.</p><p id="last"></p><button id="auto">Прокрутить</button> <button id="save">Сохранить</button></section>';
  document.body.appendChild(host);
  const el=id=>ui.getElementById(id);
  const path=location.pathname;
  const entries=new Map();
  const trim=s=>(s||"").replace(/\s+/g," ").trim();
  const main=()=>document.querySelector('main,[role="main"]')||document.body;
  const name=trim(main().querySelector("h1")?.textContent)||document.title.split(/[|•]/)[0]||"Яндекс Музыка";
  let scroll,auto=false,idle=0,stopped=false;
  function parentWithScroll(a){
    for(let n=a.parentElement;n&&n!==document.body;n=n.parentElement)
      if(n.scrollHeight>n.clientHeight+3&&/(auto|scroll)/.test(getComputedStyle(n).overflowY))return n;
    return document.scrollingElement;
  }
  function collect(){
    if(location.pathname!==path){close();return}
    const root=main();
    const candidates=[...root.querySelectorAll('a[href*="/track/"]')].filter(a=>!a.closest('footer,nav,aside,[class*="PlayerBar"],[class*="PlayerDesktop"],[class*="Recommendation"],[class*="Related"]'));
    for(const a of candidates){
      const id=a.pathname.match(/\/track\/(\d+)/)?.[1],title=trim(a.textContent);
      if(!id||!title||!a.getClientRects().length)continue;
      let box=a.parentElement,artist="";
      const row=a.closest('[data-item-index],[role="row"],[class*="HorizontalCardContainer"],li,[data-intersection-property-id]');
      for(let i=0;i<9&&box&&box!==root;i++,box=box.parentElement){
        if([...box.querySelectorAll('a[href*="/track/"]')].some(x=>x.pathname!==a.pathname))break;
        const names=[...box.querySelectorAll('a[href*="/artist/"]')].map(x=>trim(x.textContent)).filter(Boolean);
        if(names.length){artist=[...new Set(names)].join(", ");break}
      }
      if(!row&&!artist)continue;
      if(!artist&&/^\/album\//.test(path))artist=trim(root.querySelector('header a[href*="/artist/"],h1 ~ * a[href*="/artist/"]')?.textContent);
      if(!scroll)scroll=parentWithScroll(a);
      const idx=a.closest('[data-item-index]')?.getAttribute("data-item-index");
      const key=id+":"+(idx||"");
      if(!entries.has(key)){
        entries.set(key,{title,artist,position:(row||a).getBoundingClientRect().top+scroll.scrollTop,idx:idx==null?null:Number(idx)});
      }
    }
    el("counter").textContent="Треков · "+entries.size;
    el("last").textContent=[...entries.values()].slice(-3).map(t=>[t.artist,t.title].filter(Boolean).join(" — ")).join("\n");
    el("save").disabled=!entries.size;
  }
  const timer=setInterval(collect,400);
  function close(){auto=false;stopped=true;clearInterval(timer);host.remove()}
  el("x").onclick=close;
  el("auto").onclick=async()=>{
    if(auto){auto=false;return}
    if(!scroll){el("info").textContent="Открой список треков и прокрути его вручную. Если счётчик пуст, вставь названия в Aurix вручную.";return}
    auto=true;idle=0;el("auto").textContent="Стоп";scroll.scrollTop=0;entries.clear();
    while(auto&&!stopped&&idle<5){
      await new Promise(done=>setTimeout(done,550));
      if(!auto||stopped)break;
      collect();
      if(scroll.scrollTop+scroll.clientHeight>=scroll.scrollHeight-4)idle++;
      else{idle=0;scroll.scrollTop+=Math.max(90,Math.round(scroll.clientHeight*.65))}
    }
    auto=false;el("auto").textContent="Прокрутить";el("info").textContent="Сверь число треков с плейлистом. Если не хватает строк, пролистай пропущенный участок и сохрани список.";
  };
  el("save").onclick=()=>{
    if(path!==location.pathname)return close();
    collect();
    const items=[...entries.values()];
    const indexed=items.every(x=>Number.isFinite(x.idx))&&new Set(items.map(x=>x.idx)).size===items.length;
    const tracks=items.sort((a,b)=>indexed?a.idx-b.idx:a.position-b.position).map(({title,artist})=>({title,artist}));
    const file=URL.createObjectURL(new Blob([JSON.stringify({name,tracks},null,2)],{type:"application/json"}));
    const a=document.createElement("a");a.href=file;a.download="Aurix - "+name.replace(/[<>:"/\\|?*]+/g," ").slice(0,100)+".json";
    a.click();setTimeout(()=>URL.revokeObjectURL(file),20000);
    el("info").textContent="Теперь открой в Aurix «Импорт» и выбери сохранённый JSON.";
  };
  collect();
})();
