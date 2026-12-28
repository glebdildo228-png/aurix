(() => {
  function telegram(){
    try{window.Telegram?.WebApp?.ready();window.Telegram?.WebApp?.expand()}catch{}
  }
  telegram();document.querySelector("script[src*=telegram]")?.addEventListener("load",telegram);
  const storage={
    getItem(k){try{return window.localStorage.getItem(k)}catch{return null}},
    setItem(k,v){try{window.localStorage.setItem(k,v)}catch{notify("Не удалось сохранить настройки на устройстве")}}
  };
  window.addEventListener("unhandledrejection",e=>notify(e.reason?.name==="QuotaExceededError"?"Недостаточно места для сохранения":"Операция не выполнена. Проверь доступ к хранилищу."));
  const $ = id => document.getElementById(id);
  let audio = $("audio");
  let directAudioMode = false;
  const DB_NAME = "aurix_music_db", STORE = "tracks";
  const JAMENDO_CLIENT_ID = "ec2048db";
  const JAMENDO_API = "https://api.jamendo.com/v3.0/tracks/";
  const AUDIUS_API = "https://api.audius.co/v1";
  const AUDIUS_KEY_STORAGE = "aurix_audius_api_key_v1";
  let audiusApiKey = storage.getItem(AUDIUS_KEY_STORAGE) || "";
  let db, tracks = [], remoteTracks = [], listenedTracks = [], currentId = null, currentObjectUrl = null;
  let activeTab = "all", shuffle = false, repeat = false, activePlaylist = null;
  let searchTimer = null, searchRequest = 0, remoteStatus = "idle";
  const PLAYLIST_KEY = "aurix_playlists_v1";
  const HISTORY_KEY = "aurix_listened_v1";
  const AUDIO_SETTINGS_KEY = "aurix_audio_settings_v1";
  let audioContext=null, mediaSource=null, eqFilters=[], outputGain=null;
  let audioSettings={volume:0.8,enabled:true,bands:[0,0,0,0,0]};
  try{audioSettings={...audioSettings,...JSON.parse(storage.getItem(AUDIO_SETTINGS_KEY)||"{}")};}catch{}
  if(!Array.isArray(audioSettings.bands)||audioSettings.bands.length!==5||!audioSettings.bands.every(Number.isFinite))audioSettings.bands=[0,0,0,0,0];
  if(!Number.isFinite(audioSettings.volume))audioSettings.volume=.8;
  const EQ_FREQUENCIES=[60,230,910,3600,14000];
  const EQ_PRESETS={flat:[0,0,0,0,0],bass:[6,4,0,-1,-2],vocal:[-2,1,4,4,1],treble:[-2,-1,0,4,6],rock:[4,2,-1,3,5]};
  function saveAudioSettings(){storage.setItem(AUDIO_SETTINGS_KEY,JSON.stringify(audioSettings));}
  function initAudioGraph(){if(directAudioMode||audioContext||(!window.AudioContext&&!window.webkitAudioContext))return;try{const C=window.AudioContext||window.webkitAudioContext;audioContext=new C();mediaSource=audioContext.createMediaElementSource(audio);eqFilters=EQ_FREQUENCIES.map((hz,i)=>{const f=audioContext.createBiquadFilter();f.type=i===0?"lowshelf":i===4?"highshelf":"peaking";f.frequency.value=hz;f.Q.value=1;f.gain.value=audioSettings.enabled?Number(audioSettings.bands[i]||0):0;return f;});mediaSource.connect(eqFilters[0]);for(let i=0;i<4;i++)eqFilters[i].connect(eqFilters[i+1]);outputGain=audioContext.createGain();outputGain.gain.value=Number(audioSettings.volume);eqFilters[4].connect(outputGain);outputGain.connect(audioContext.destination);}catch(e){console.warn("Equalizer unavailable",e);audioContext=null;eqFilters=[];}}
  function applyEqualizer(){if(!audioContext)return;eqFilters.forEach((f,i)=>f.gain.setTargetAtTime(audioSettings.enabled?Number(audioSettings.bands[i]||0):0,audioContext.currentTime,.025));}
  function syncVolume(){const normalized=Math.max(0,Math.min(1,Number(audioSettings.volume)));audio.volume=outputGain?1:normalized;if(outputGain&&audioContext)outputGain.gain.setTargetAtTime(normalized,audioContext.currentTime,.02);const v=Math.round(normalized*100);if($("volumeSlider"))$("volumeSlider").value=v;if($("fullVolumeSlider"))$("fullVolumeSlider").value=v;if($("volumeIcon"))$("volumeIcon").textContent=v===0?"◖×":v<35?"◖)":"◖))";}
  function setVolume(v){audioSettings.volume=Math.max(0,Math.min(1,Number(v)/100));syncVolume();saveAudioSettings();}
  function wireAudioEvents(){
    audio.onplay=updatePlayer;audio.onplaying=()=>{const t=current();if(t){rememberPlayed(t);if(view==="listened")render()}};
    audio.onpause=updatePlayer;
    audio.onended=()=>{if(repeat){audio.currentTime=0;audio.play().catch(()=>notify("Нажми ▶"));}else nextTrack(1);};
    audio.onerror=()=>{if(currentId)notify("Не удалось загрузить аудио");};
    audio.ontimeupdate=()=>{$("fullCurrent").textContent=fmt(audio.currentTime);$("fullDuration").textContent=fmt(audio.duration);if(audio.duration){$("fullSeek").value=String(audio.currentTime/audio.duration*1000);$("miniProgress").style.width=(audio.currentTime/audio.duration*100)+"%";}syncLyricHighlight();};
  }
  function switchAudioMode(direct){
    if(directAudioMode===direct){if(!direct)audio.crossOrigin="anonymous";return;}
    const old=audio;
    try{old.pause();}catch{}
    if(audioContext){try{audioContext.close();}catch{}}
    audioContext=null;mediaSource=null;eqFilters=[];outputGain=null;
    old.onpause=old.onerror=old.onplaying=old.ontimeupdate=old.onended=null;old.removeAttribute("src");old.load();const replacement=document.createElement("audio");replacement.id="audio";replacement.preload="metadata";
    replacement.removeAttribute("src");
    if(!direct)replacement.crossOrigin="anonymous";
    old.replaceWith(replacement);
    audio=replacement;
    directAudioMode=direct;
    audio.volume=Math.max(0,Math.min(1,Number(audioSettings.volume)));
    wireAudioEvents();
  }

  function currentPreset(){return Object.keys(EQ_PRESETS).find(n=>EQ_PRESETS[n].every((v,i)=>v===Number(audioSettings.bands[i])))||"";}
  function syncEqualizerUI(){$("eqEnabled").checked=!!audioSettings.enabled;document.querySelectorAll("[data-band]").forEach(el=>{const i=Number(el.dataset.band);el.value=audioSettings.bands[i];$("eqValue"+i).textContent=audioSettings.bands[i]+" dB";});document.querySelectorAll(".eq-preset").forEach(b=>b.classList.toggle("active",b.dataset.preset===currentPreset()));}
  function openEqualizer(){$("equalizerModal").classList.add("open");syncEqualizerUI();}

  try { listenedTracks = JSON.parse(storage.getItem(HISTORY_KEY) || "[]"); } catch { listenedTracks = []; }
  function saveHistory() { storage.setItem(HISTORY_KEY, JSON.stringify(listenedTracks.slice(0,100))); }
  function rememberPlayed(t) { const item={audiusId:t.audiusId,id:t.id,source:t.source||"local",title:t.title,artist:t.artist||"Неизвестный исполнитель",url:t.url||"",cover:t.cover||"",playedAt:Date.now(),liked:!!t.liked}; listenedTracks=[item,...listenedTracks.filter(x=>x.id!==t.id)].slice(0,100); saveHistory(); }
  let playlists = [];
  try { playlists = JSON.parse(storage.getItem(PLAYLIST_KEY) || "[]"); } catch { playlists = []; }
  playlists=Array.isArray(playlists)?playlists.filter(p=>p?.id&&Array.isArray(p.trackIds)):[];
  listenedTracks=Array.isArray(listenedTracks)?listenedTracks.filter(t=>t?.id):[];
  function savePlaylists() { storage.setItem(PLAYLIST_KEY, JSON.stringify(playlists)); }

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, {keyPath:"id"}); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  function allTracks() {
    return new Promise((resolve, reject) => {
      const req = db.transaction(STORE).objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result.sort((a,b) => (a.addedAt||0)-(b.addedAt||0)));
      req.onerror = () => reject(req.error);
    });
  }
  function writeTrack(action,value){
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(STORE,"readwrite");
      tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
      tx.objectStore(STORE)[action](value);
    });
  }
  const saveTrack=t=>writeTrack("put",t);
  const deleteTrack=id=>writeTrack("delete",id);
  const uid = () => crypto.randomUUID ? crypto.randomUUID() : String(Date.now())+Math.random();
  const fmt = n => { if (!Number.isFinite(n)) return "0:00"; const m=Math.floor(n/60),s=Math.floor(n%60); return m+":"+String(s).padStart(2,"0"); };
  const safe = s => String(s || "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  let queue=[], displayed=[], view="for-you", playlist=null, likedOnly=false;
  const saved = id=>tracks.find(t=>t.id===id);
  const resolve = t=>saved(t.id)||t;
  const current = ()=>saved(currentId)||queue.find(t=>t.id===currentId);
  const query = ()=>$("search").value.trim().toLowerCase();
  const matches = t=>(t.title+" "+t.artist).toLowerCase().includes(query());
  const list=$("trackList");
  let toastTimer;
  function notify(message){
    clearTimeout(toastTimer);
    $("notice").textContent=message;
    toastTimer=setTimeout(()=>$("notice").textContent="",4500);
  }
  function button(label, title, action, cls="icon-btn"){
    const b=document.createElement("button");
    b.className=cls;b.textContent=label;b.title=title;b.setAttribute("aria-label",title);
    b.onclick=action;return b;
  }
  function dialog(title,options=[],input=false){
    return new Promise(done=>{
      const d=$("dialog"), field=$("answer");
      $("question").textContent=title;
      field.hidden=!input;field.value="";
      const finish=value=>{d.close();done(value)};
      d.oncancel=()=>done(null);
      $("choices").replaceChildren(...options.map((name,i)=>button(name,name,()=>finish(i),"tool-btn")));
      $("dismiss").onclick=()=>finish(null);
      $("accept").hidden=!input;
      $("entry").onsubmit=e=>{e.preventDefault();if(field.value.trim())finish(field.value.trim())};
      d.showModal();if(input)field.focus();
    });
  }
  async function createPlaylist(){
    const name=await dialog("Название плейлиста",[],true);
    if(!name)return;
    const p={id:uid(),name,trackIds:[]};
    playlists.push(p);savePlaylists();return p;
  }
  async function persist(t){
    if(!t.blob&&!t.url&&t.source!=="audius")return notify("Файл недоступен. Добавь его заново.");
    const item={...t,addedAt:t.addedAt||Date.now(),addedByUser:true};
    await saveTrack(item);
    const old=saved(item.id);
    if(old)Object.assign(old,item);else tracks.push(item);
    updatePlayer();return item;
  }
  async function toggleLike(t){
    if(t)await persist({...resolve(t),liked:!resolve(t).liked});
  }
  async function addToPlaylist(t){
    if(!t)return notify("Сначала выбери трек");
    const i=await dialog("Добавить в плейлист",[...playlists.map(p=>p.name),"＋ Создать плейлист"]);
    if(i===null)return;
    const p=playlists[i]||await createPlaylist();
    if(!p||(!saved(t.id)&&!await persist(t)))return;
    if(p.trackIds.includes(t.id))return notify("Трек уже есть в этом плейлисте");
    p.trackIds.push(t.id);savePlaylists();render();notify("Добавлено в «"+p.name+"»");
  }
  async function remove(t){
    if(view==="listened"){
      listenedTracks=listenedTracks.filter(x=>x.id!==t.id);saveHistory();
    }else if(playlist){
      playlist.trackIds=playlist.trackIds.filter(id=>id!==t.id);savePlaylists();
    }else{
      if(await dialog("Удалить «"+t.title+"» из медиатеки?",["Удалить"])!==0)return;
      await deleteTrack(t.id);
      if(currentId===t.id){
        currentId=null;audio.pause();audio.removeAttribute("src");audio.load();
        if(currentObjectUrl)URL.revokeObjectURL(currentObjectUrl);
        currentObjectUrl=null;resetProgress();
      }
      queue=queue.filter(x=>x.id!==t.id);
      tracks=tracks.filter(x=>x.id!==t.id);
      listenedTracks=listenedTracks.filter(x=>x.id!==t.id);saveHistory();
      playlists.forEach(p=>p.trackIds=p.trackIds.filter(id=>id!==t.id));savePlaylists();
      remoteTracks.filter(x=>x.id===t.id).forEach(x=>x.liked=false);
    }
    updatePlayer();
  }
  function row(t,online=false){
    const el=document.createElement("div");
    el.className="track"+(t.id===currentId?" current":"");
    el.innerHTML='<div class="art">♫</div><div class="track-info"><div class="track-title">'+safe(t.title)+'</div><div class="track-sub">'+safe(t.artist)+'</div></div><div class="track-actions"></div>';
    setArtwork(el.firstChild,t.cover);
    el.tabIndex=0;
    el.onclick=e=>{if(!e.target.closest("button"))playTrack(t.id,displayed)};
    el.onkeydown=e=>{if(e.target===el&&e.key==="Enter")el.click()};
    const actions=el.lastChild;
    actions.append(button(t.liked?"♥":"♡",t.liked?"Убрать из избранного":"В избранное",()=>toggleLike(t),"icon-btn like"),
      button("＋","Добавить в плейлист",()=>addToPlaylist(t),"icon-btn add-pl"));
    if(online){
      if(!saved(t.id))actions.append(button("↓","Добавить в медиатеку",async()=>{if(await persist(t))notify("Добавлено в медиатеку")},"icon-btn save-online"));
    }else actions.append(button("×","Убрать из "+(playlist?"плейлиста":view==="listened"?"истории":"медиатеки"),()=>remove(t),"icon-btn remove"));
    list.append(el);
  }
  function message(s){
    const el=document.createElement("div");el.className="empty";el.textContent=s;list.append(el);
  }
  function render(){
    const q=query();
    const titles={"for-you":"Рекомендуем тебе",new:"Новые открытия",collections:"Твои подборки",library:"Моя музыка",listened:"Послушанное",queue:"Очередь"};
    document.body.dataset.view=q?"search":view;
    document.querySelectorAll("[data-view],[data-nav]").forEach(b=>b.classList.toggle("active",(b.dataset.view||b.dataset.nav)===(q?"search":view)));
    $("pageTitle").textContent=view==="for-you"?"Открой свою волну":titles[view];
    $("listTitle").textContent=q?"Результаты поиска":playlist?.name||(likedOnly?"Избранное":titles[view]);
    $("listEyebrow").textContent=q?"ПОИСК":playlist?"ПЛЕЙЛИСТ":"AURIX / 03";
    $("filters").hidden=view!=="library";
    $("liked").classList.toggle("selected",likedOnly);
    $("all").classList.toggle("selected",!likedOnly&&!playlist);
    list.replaceChildren(); displayed=[];
    if(view==="collections"){
      $("trackCount").textContent=playlists.length;
      if(!playlists.length)message("Пока нет плейлистов. Создай первый ниже.");
      for(const p of playlists){
        const el=document.createElement("div");el.className="track";
        el.append(button(p.name+" · "+p.trackIds.length,"Открыть "+p.name,()=>navigate("library",p),"open-pl"),
        button("×","Удалить плейлист",async()=>{
          if(await dialog("Удалить плейлист «"+p.name+"»?",["Удалить"])===0){
            playlists=playlists.filter(x=>x!==p);savePlaylists();render();
          }
        }));
        list.append(el);
      }
      return;
    }
    let local=q?tracks.filter(matches):view==="library"?(playlist?playlist.trackIds.map(saved).filter(Boolean):tracks.filter(t=>!likedOnly||t.liked)):
      view==="listened"?listenedTracks.map(resolve):view==="queue"?queue.map(resolve):[];
    displayed=local.slice();
    local.forEach(t=>row(t,view==="queue"));
    const online=remoteTracks.filter(t=>!local.some(x=>x.id===t.id));
    if(remoteStatus==="loading")message("Ищем музыку…");
    if(remoteStatus==="error")message("Каталог недоступен. Проверь подключение и повтори попытку.");
    if(remoteStatus==="done"){
      for(const source of ["jamendo","audius"]){
        const group=online.filter(t=>t.source===source).map(resolve);
        if(!group.length)continue;
        const h=document.createElement("div");h.className="source-heading";h.textContent=source.toUpperCase();list.append(h);
        group.forEach(t=>row(t,true));displayed.push(...group);
      }
    }
    if(!list.children.length)message(q.length===1?"Введи ещё один символ для поиска онлайн.":q||remoteStatus==="done"?"Ничего не найдено.":view==="library"?(playlist?"Добавь треки кнопкой ＋ рядом с названием.":likedOnly?"Отметь трек сердечком.":"Добавь файлы или ссылку ниже."):view==="listened"?"Здесь появятся прослушанные треки.":view==="queue"?"Очередь пуста.":"Запусти «Мою волну» или воспользуйся поиском.");
    $("trackCount").textContent=displayed.length;
  }
  function setArtwork(element, cover) {
    if (cover) { element.style.backgroundImage = `url("${String(cover).replace(/["\\]/g, "")}")`; element.textContent = ""; }
    else { element.style.backgroundImage = ""; element.textContent = "♫"; }
  }
  let lastCover;
  function applyCoverTheme(cover) {
    if(lastCover===cover)return;
    lastCover=cover;
    const fallback = () => {
      document.documentElement.style.setProperty("--cover-a", "#51217f"); document.documentElement.style.setProperty("--cover-b", "#171020");
      document.documentElement.style.setProperty("--cover-tint", "rgba(81,33,127,.20)"); document.documentElement.style.setProperty("--accent", "#8d55d8");
    };
    if (!cover) { fallback(); return; }
    const img = new Image(); img.crossOrigin = "anonymous";
    img.onload = () => { if(lastCover!==cover)return;try {
      const canvas=document.createElement("canvas"); canvas.width=canvas.height=24; const ctx=canvas.getContext("2d",{willReadFrequently:true}); ctx.drawImage(img,0,0,24,24);
      const pixels=ctx.getImageData(0,0,24,24).data; let r=0,g=0,b=0,count=0;
      for(let i=0;i<pixels.length;i+=4){if(pixels[i+3]<100)continue;const max=Math.max(pixels[i],pixels[i+1],pixels[i+2]),min=Math.min(pixels[i],pixels[i+1],pixels[i+2]);if(max-min<18||max<35)continue;r+=pixels[i];g+=pixels[i+1];b+=pixels[i+2];count++;}
      if(!count)return fallback(); r=Math.round(r/count);g=Math.round(g/count);b=Math.round(b/count);
      document.documentElement.style.setProperty("--cover-a",`rgb(${r}, ${g}, ${b})`); document.documentElement.style.setProperty("--cover-b",`rgb(${Math.round(r*.24)}, ${Math.round(g*.24)}, ${Math.round(b*.24)})`);
      document.documentElement.style.setProperty("--cover-tint",`rgba(${r},${g},${b},.22)`); document.documentElement.style.setProperty("--accent",`rgb(${r}, ${g}, ${b})`);
    } catch { fallback(); } }; img.onerror=()=>{if(lastCover===cover)fallback()}; img.src=cover;
  }
  function updatePlayer() {
    const t=current(); $("nowTitle").textContent=t?t.title:"Выбери трек"; $("nowArtist").textContent=t?(t.artist||"Неизвестный исполнитель"):"Aurix Player";
    setArtwork($("nowArt"),t&&t.cover); applyCoverTheme(t&&t.cover); $("play").textContent=audio.paused?"▶":"Ⅱ"; $("fullPlay").textContent=audio.paused?"▶":"Ⅱ"; $("fullTitle").textContent=t?t.title:"Выбери трек"; $("fullArtist").textContent=t?(t.artist||"Неизвестный исполнитель"):"Aurix"; setArtwork($("fullArt"),t&&t.cover); $("fullLike").textContent=t&&t.liked?"♥":"♡";
    $("shuffle").style.color=shuffle?"#c4b5fd":""; $("repeat").style.color=repeat?"#c4b5fd":""; render();
  }
  function resetProgress(){
    $("fullCurrent").textContent=$("fullDuration").textContent="0:00";
    $("fullSeek").value=0;$("miniProgress").style.width="0%";
  }
  async function playTrack(id,pool=queue){
    const t=pool.find(x=>x.id===id);
    if(!t)return;
    if(remoteStatus==="loading"&&wavePending)wavePending=false;
    queue=pool.map(resolve);
    audio.pause();
    if(currentObjectUrl)URL.revokeObjectURL(currentObjectUrl);
    currentObjectUrl=null;
    currentId=id;
    resetProgress();
    timedLyrics=[];$("lyricsScreen").classList.remove("open");
    switchAudioMode(!t.blob);
    if(t.blob)initAudioGraph();
    syncVolume();
    if(audioContext?.state==="suspended")audioContext.resume().catch(()=>notify("Нажми ▶ для запуска звука"));
    updatePlayer();
    const player=audio;
    try{
      const src=t.blob?(currentObjectUrl=URL.createObjectURL(t.blob)):t.source==="audius"?resolveAudiusStream(t):t.url;
      if(!src)throw Error();
      player.src=src;player.load();await player.play();
    }catch(e){
      if(id===currentId&&player===audio&&e.name!=="AbortError")notify(e.name==="NotAllowedError"?"Нажми ▶ для начала воспроизведения":"Не удалось открыть аудио. Проверь ссылку или выбери другой трек.");
    }
  }
  async function refresh(){tracks=await allTracks();updatePlayer()}
  function mapJamendoTrack(x){return {id:"jamendo:"+x.id,source:"jamendo",jamendoId:String(x.id),title:x.name||"Без названия",artist:x.artist_name||"Неизвестный исполнитель",url:x.audio,cover:x.image||x.album_image||"",liked:tracks.some(t=>t.id==="jamendo:"+x.id&&t.liked),license:x.license_ccurl||"",addedAt:Date.now()};}
  function mapAudiusTrack(x){const id=String(x.id);const artwork=x.artwork||{};return {id:"audius:"+id,source:"audius",audiusId:id,title:x.title||"Без названия",artist:x.user?.name||x.user?.handle||"Неизвестный исполнитель",url:"",cover:artwork["480x480"]||artwork["150x150"]||artwork["1000x1000"]||"",duration:Number(x.duration)||0,liked:tracks.some(t=>t.id==="audius:"+id&&t.liked),addedAt:Date.now()};}
  async function audiusRequest(path,signal){if(!audiusApiKey)throw new Error("Audius API Key не подключён");const response=await fetch(AUDIUS_API+path,{signal,headers:{"x-api-key":audiusApiKey}});if(!response.ok)throw new Error("Audius HTTP "+response.status);const payload=await response.json();if(payload?.data===undefined)throw new Error("Некорректный ответ Audius");return payload.data;}
  function resolveAudiusStream(track){
    const id=track.audiusId||track.id.slice(7);
    // Do not fetch the stream endpoint: it redirects to a CDN and browser fetch
    // can be blocked by CORS. Let the native audio element follow the redirect.
    return AUDIUS_API+"/tracks/"+encodeURIComponent(id)+"/stream?app_name=Aurix";
  }
  let controller, wavePending=false;
  function cancelSearch(){
    clearTimeout(searchTimer);controller?.abort();searchRequest++;wavePending=false;
    remoteTracks=[];remoteStatus="idle";
  }
  async function catalog(mode){
    cancelSearch();
    const token=searchRequest, q=query();
    controller=new AbortController();
    const {signal}=controller;
    const timeout=setTimeout(()=>controller.abort(),12000);
    wavePending=mode==="wave";remoteStatus="loading";render();
    const pick=a=>a[Math.floor(Math.random()*a.length)];
    const p={client_id:JAMENDO_CLIENT_ID,format:"json",limit:"25",audioformat:"mp32",imagesize:"500",include:"licenses"};
    if(mode==="search")p.search=q;
    else if(mode==="new")p.order="releasedate_desc";
    else{
      p.order="popularity_total";
      if(wavePrefs.genres.length)p.tags=pick(wavePrefs.genres);
    }
    const jobs=[fetch(JAMENDO_API+"?"+new URLSearchParams(p),{signal}).then(async r=>{
      if(!r.ok)throw Error();
      const d=await r.json();
      if(d.headers?.status==="failed"||!Array.isArray(d.results))throw Error();
      return d.results.filter(x=>x.audio).map(mapJamendoTrack);
    })];
    if(audiusApiKey)jobs.push(audiusRequest(mode==="search"?"/tracks/search?"+new URLSearchParams({query:q,limit:"20"}):mode==="new"?"/tracks/latest?limit=25":"/tracks/trending?time=week&limit=25",signal).then(items=>items.map(mapAudiusTrack)));
    const results=await Promise.allSettled(jobs);clearTimeout(timeout);
    if(token!==searchRequest)return;
    const ok=results.filter(r=>r.status==="fulfilled");
    remoteTracks=ok.flatMap(r=>r.value);
    remoteStatus=ok.length?"done":"error";
    if(mode==="wave"){
      const artists=wavePrefs.artists.toLowerCase().split(",").map(x=>x.trim()).filter(Boolean);
      const score=t=>artists.some(a=>t.artist.toLowerCase().includes(a))?1:0;
      for(let i=remoteTracks.length-1;i>0;i--){
        const j=Math.floor(Math.random()*(i+1));
        [remoteTracks[i],remoteTracks[j]]=[remoteTracks[j],remoteTracks[i]];
      }
      remoteTracks.sort((a,b)=>score(b)-score(a));
    }
    render();
    if(wavePending&&remoteTracks.length)playTrack(remoteTracks[0].id,remoteTracks);
    wavePending=false;
  }
  function navigate(target,p=null){
    cancelSearch();$("search").value="";playlist=p;likedOnly=false;view=target;
    if(target==="new")catalog("new");else render();
    if(target==="for-you")window.scrollTo(0,0);
    else $("quickFilters").scrollIntoView();
  }
  function scheduleSearch(){
    cancelSearch();view="for-you";playlist=null;likedOnly=false;
    if(query().length>=2){remoteStatus="loading";searchTimer=setTimeout(()=>catalog("search"),350)}
    render();
  }
  function nextTrack(direction=1){
    const pool=currentId&&queue.length?queue:displayed.length?displayed:tracks;
    if(!pool.length)return notify("Сначала добавь или найди трек");
    let i=pool.findIndex(t=>t.id===currentId);
    if(i<0)i=direction===1?0:pool.length-1;
    else if(shuffle&&pool.length>1)i=(i+1+Math.floor(Math.random()*(pool.length-1)))%pool.length;
    else i=(i+direction+pool.length)%pool.length;
    playTrack(pool[i].id,pool);
  }
  $("addFiles").onclick=()=>$("fileInput").click();
  $("fileInput").onchange=async e=>{for(const file of e.target.files){if(!file.type.startsWith("audio/")&&!/\.(mp3|m4a|aac|wav|ogg|flac)$/i.test(file.name))continue;await saveTrack({id:uid(),title:file.name.replace(/\.[^.]+$/, ""),artist:"Локальный файл",blob:file,liked:false,addedByUser:true,addedAt:Date.now()});}e.target.value="";await refresh();navigate('library');};
  $("addUrl").onclick=()=>$("urlModal").classList.add("open"); $("cancelUrl").onclick=()=>$("urlModal").classList.remove("open");
  $("saveUrl").onclick=async()=>{
    const title=$("urlTitle").value.trim(),url=$("audioUrl").value.trim(); if(!title||!url)return alert("Укажи название и прямую ссылку на аудиофайл.");
    try{const parsed=new URL(url);if(!["http:","https:"].includes(parsed.protocol))throw new Error();}catch{return alert("Ссылка должна начинаться с https:// или http://");}
    const cover=$("coverUrl").value.trim(); if(cover){try{const parsedCover=new URL(cover);if(!["http:","https:"].includes(parsedCover.protocol))throw new Error();}catch{return alert("Ссылка на обложку должна начинаться с https:// или http://");}}
    await saveTrack({id:uid(),title,artist:$("urlArtist").value.trim()||"По ссылке",url,cover:cover||"",liked:false,addedByUser:true,addedAt:Date.now()});
    $("urlTitle").value="";$("urlArtist").value="";$("audioUrl").value="";$("coverUrl").value="";$("urlModal").classList.remove("open");await refresh();navigate('library');
  };
  $("search").addEventListener("input",scheduleSearch);
  $("createPlaylist").onclick=async()=>{if(await createPlaylist())navigate("collections")};
  $("liked").onclick=()=>{playlist=null;likedOnly=true;render()};
  $("all").onclick=()=>navigate("library");
  $("search").onkeydown=e=>{if(e.key==="Enter"&&query().length>=2){$("search").blur();catalog("search");$("listTitle").scrollIntoView()}};
  $("play").onclick=()=>{
    if(!currentId)return nextTrack();
    if(audio.error)return playTrack(currentId);
    if(audio.paused){audioContext?.resume().catch(()=>{});audio.play().catch(()=>notify("Не удалось продолжить воспроизведение"))}
    else audio.pause();
  };
  $("prev").onclick=()=>{if(audio.currentTime>3)audio.currentTime=0;else nextTrack(-1);}; $("next").onclick=()=>nextTrack(1);
  $("shuffle").onclick=()=>{shuffle=!shuffle;updatePlayer();}; $("repeat").onclick=()=>{repeat=!repeat;updatePlayer();};
  wireAudioEvents();
  let timedLyrics=[];
  function syncLyricHighlight(){if(!timedLyrics.length)return;let active=-1;for(let i=0;i<timedLyrics.length;i++){if(timedLyrics[i].time!==null&&timedLyrics[i].time<=audio.currentTime)active=i;}document.querySelectorAll(".lyric-line").forEach((el,i)=>el.classList.toggle("active-line",i===active));}
  const WAVE_KEY="aurix_wave_preferences_v1";
  let wavePrefs={genres:["pop","electronic","hiphop"],artists:""};
  try{wavePrefs={...wavePrefs,...JSON.parse(storage.getItem(WAVE_KEY)||"{}")};}catch{}
  if(!Array.isArray(wavePrefs.genres))wavePrefs.genres=[];
  if(typeof wavePrefs.artists!=="string")wavePrefs.artists="";
  let draft=[];
  function syncGenres(){
    document.querySelectorAll("[data-genre]").forEach(b=>b.classList.toggle("selected",draft.includes(b.dataset.genre)));
  }
  function describeWave(){
    $("waveDescription").textContent=wavePrefs.genres.length?"Жанры: "+wavePrefs.genres.join(", "):"Подборка по популярности";
  }
  function openWave(){
    draft=[...wavePrefs.genres];syncGenres();$("favoriteArtists").value=wavePrefs.artists;
    $("waveModal").classList.add("open");
  }
  describeWave();
  $("waveSettings").onclick=$("navWaveSettings").onclick=$("mobileSettings").onclick=openWave;
  $("closeWave").onclick=$("cancelWave").onclick=()=>$("waveModal").classList.remove("open");
  document.querySelectorAll("[data-genre]").forEach(b=>b.onclick=()=>{
    const g=b.dataset.genre;draft=draft.includes(g)?draft.filter(x=>x!==g):[...draft,g];syncGenres();
  });
  $("saveWave").onclick=()=>{
    wavePrefs={artists:$("favoriteArtists").value.trim(),genres:draft};
    storage.setItem(WAVE_KEY,JSON.stringify(wavePrefs));$("waveModal").classList.remove("open");describeWave();
  };
  $("startWave").onclick=$("refreshWave").onclick=()=>{
    navigate("for-you");catalog("wave");$("quickFilters").scrollIntoView();
  };
  document.querySelectorAll("[data-view],[data-nav]").forEach(b=>b.onclick=()=>{
    const target=b.dataset.view||b.dataset.nav;
    if(target==="equalizer")return openEqualizer();
    if(target==="search"){
      $("search").focus();$("searchArea").scrollIntoView();return;
    }
    navigate(target);
  });
  $("miniPlayer").onclick=e=>{if(e.target.closest("button,.volume-control"))return;if(currentId)$("fullPlayer").classList.add("open");};
  $("nowArt").onclick=()=>$("fullPlayer").classList.add("open");
  $("closeFull").onclick=()=>$("fullPlayer").classList.remove("open");
  $("miniPrev").onclick=()=>nextTrack(-1);$("miniNext").onclick=()=>nextTrack(1);
  $("fullPlay").onclick=()=>$("play").click();
  $("fullSeek").oninput=e=>{if(audio.duration)audio.currentTime=Number(e.target.value)/1000*audio.duration;};

  syncVolume();$("volumeSlider").addEventListener("input",e=>setVolume(e.target.value));$("fullVolumeSlider").addEventListener("input",e=>setVolume(e.target.value));$("volumeIcon").addEventListener("click",()=>setVolume(audioSettings.volume>0?0:80));
  $("eqEnabled").addEventListener("change",e=>{audioSettings.enabled=e.target.checked;initAudioGraph();applyEqualizer();saveAudioSettings();});
  document.querySelectorAll("[data-band]").forEach(el=>el.addEventListener("input",e=>{const i=Number(e.target.dataset.band);audioSettings.bands[i]=Number(e.target.value);$("eqValue"+i).textContent=audioSettings.bands[i]+" dB";initAudioGraph();applyEqualizer();document.querySelectorAll(".eq-preset").forEach(b=>b.classList.toggle("active",b.dataset.preset===currentPreset()));saveAudioSettings();}));
  document.querySelectorAll(".eq-preset").forEach(b=>b.addEventListener("click",()=>{audioSettings.bands=[...EQ_PRESETS[b.dataset.preset]];audioSettings.enabled=true;initAudioGraph();applyEqualizer();syncEqualizerUI();saveAudioSettings();}));
  $("eqReset").onclick=()=>{audioSettings.bands=[0,0,0,0,0];audioSettings.enabled=true;initAudioGraph();applyEqualizer();syncEqualizerUI();saveAudioSettings();};
  $("closeEqualizer").onclick=$("closeEqDone").onclick=()=>$("equalizerModal").classList.remove("open");$("equalizerModal").addEventListener("click",e=>{if(e.target===$("equalizerModal"))$("equalizerModal").classList.remove("open");});
  async function loadLyrics(){
    const t=current();if(!t)return;
    $("lyricsScreen").classList.add("open");$("lyricsTrack").textContent=t.title;$("lyricsArtist").textContent=t.artist||"AURIX LYRICS";$("lyricsText").textContent="Ищем текст песни…";
    $("lyricsBackdrop").style.backgroundImage=t.cover?`url("${t.cover}")`:"none";
    try{
      const u=new URL("https://lrclib.net/api/get");u.searchParams.set("track_name",t.title);u.searchParams.set("artist_name",t.artist||"");
      let r=await fetch(u),d=r.ok?await r.json():null;
      if(!d){const q=new URL("https://lrclib.net/api/search");q.searchParams.set("track_name",t.title);if(t.artist&&!["По ссылке","Локальный файл"].includes(t.artist))q.searchParams.set("artist_name",t.artist);r=await fetch(q);if(!r.ok)throw Error("not found");const results=await r.json();d=results[0];}
      if(currentId!==t.id)return;if(!d)throw Error("empty");const raw=d.syncedLyrics||d.plainLyrics;if(!raw)throw Error("empty");
      timedLyrics=[];const lines=raw.split("\n").filter(Boolean);
      lines.forEach(line=>{const m=line.match(/^\[(\d{2}):(\d{2})(?:[.:](\d{1,3}))?\](.*)$/);if(m){const frac=m[3]?Number("0."+m[3]):0;timedLyrics.push({time:Number(m[1])*60+Number(m[2])+frac,text:m[4].trim()});}else if(!/^\[[^\]]+\]$/.test(line))timedLyrics.push({time:null,text:line.replace(/^\[[^\]]+\]/,"").trim()});});
      $("lyricsText").innerHTML=timedLyrics.map(x=>`<span class="lyric-line">${safe(x.text)}</span>`).join("");syncLyricHighlight();
    }catch{if(currentId!==t.id)return;timedLyrics=[];$("lyricsText").textContent="Текст для этой композиции не найден в LRCLIB.";}
  }
  $("openLyrics").onclick=loadLyrics;$("closeLyrics").onclick=()=>$("lyricsScreen").classList.remove("open");
  $("fullLike").onclick=()=>toggleLike(current());
  $("fullMore").onclick=()=>addToPlaylist(current());
  $("fullQueue").onclick=()=>{$("fullPlayer").classList.remove("open");navigate("queue")};
  document.addEventListener("keydown",e=>{
    if(e.key==="Escape"&&!$("dialog").open)(document.querySelector(".modal.open,.lyrics-screen.open")||$("fullPlayer")).classList.remove("open");
  });
  (async()=>{
    try{
      db=await openDB();await refresh();
      listenedTracks=listenedTracks.filter(t=>saved(t.id)||t.url||t.source==="audius");
      playlists.forEach(p=>p.trackIds=p.trackIds.filter(id=>saved(id)));
      render();
      if(tracks.length&&!query()&&view==="for-you"&&remoteStatus==="idle"){view="library";render()}
    }catch{notify("Нет доступа к локальной медиатеке. Проверь настройки браузера.");render()}
  })();
})();
