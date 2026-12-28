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
  let shuffle=false, repeat=false, playbackNumber=0, failedInWave=0;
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
    audio.onseeked=syncLyricHighlight;audio.ondurationchange=syncLyricHighlight;
    audio.onplay=updatePlayer;audio.onplaying=()=>{failedInWave=0;const t=current();if(t){rememberPlayed(t);if(view==="listened")render()}};
    audio.onpause=updatePlayer;
    audio.onended=()=>{if(repeat){audio.currentTime=0;audio.play().catch(()=>notify("Нажми ▶"));}else nextTrack(1);};
    audio.onerror=null;
    audio.ontimeupdate=()=>{$("fullCurrent").textContent=fmt(audio.currentTime);$("fullDuration").textContent=fmt(audio.duration);if(audio.duration){$("fullSeek").value=String(audio.currentTime/audio.duration*1000);$("miniProgress").style.width=(audio.currentTime/audio.duration*100)+"%";}syncLyricHighlight();};
  }
  function switchAudioMode(direct){
    if(directAudioMode===direct){if(!direct)audio.crossOrigin="anonymous";return;}
    const old=audio;
    try{old.pause();}catch{}
    if(audioContext){try{audioContext.close();}catch{}}
    audioContext=null;mediaSource=null;eqFilters=[];outputGain=null;
    old.onseeked=old.ondurationchange=old.onpause=old.onerror=old.onplaying=old.ontimeupdate=old.onended=null;old.removeAttribute("src");old.load();const replacement=document.createElement("audio");replacement.id="audio";replacement.preload="metadata";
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
  function rememberPlayed(t) { const item={audiusId:t.audiusId,duration:t.duration,id:t.id,source:t.source||"local",title:t.title,artist:t.artist||"Неизвестный исполнитель",url:t.url||"",cover:t.cover||"",playedAt:Date.now(),liked:!!t.liked}; listenedTracks=[item,...listenedTracks.filter(x=>x.id!==t.id)].slice(0,100); saveHistory(); }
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
      if(artURLs.has(t.id)){URL.revokeObjectURL(artURLs.get(t.id));artURLs.delete(t.id)}
      const showingWave=remoteTracks===waveList;
      waveList=waveList.filter(x=>x.id!==t.id);
      if(showingWave)remoteTracks=waveList;
      if(t.blob){try{localStorage.removeItem(lyricKey(t.id))}catch{}}
      if(currentId===t.id){
        closeLyrics();inWave=false;currentId=null;audio.pause();audio.removeAttribute("src");audio.load();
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
    setArtwork(el.firstChild,coverOf(t));
    el.tabIndex=0;
    el.onclick=e=>{if(!e.target.closest("button"))playTrack(t.id,displayed,remoteTracks===waveList||view==="queue"&&inWave)};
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
    syncWave();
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
      for(const source of (remoteTracks===waveList?[null]:["audius","jamendo"])){
        const group=online.filter(t=>!source||t.source===source).map(resolve);
        if(!group.length)continue;
        const h=document.createElement("div");h.className="source-heading";h.textContent=source?source.toUpperCase():'МОЯ ВОЛНА';list.append(h);
        group.forEach(t=>row(t,true));displayed.push(...group);
      }
    }
    if(!list.children.length)message(q.length===1?"Введи ещё один символ для поиска онлайн.":q||remoteStatus==="done"?"Ничего не найдено.":view==="library"?(playlist?"Добавь треки кнопкой ＋ рядом с названием.":likedOnly?"Отметь трек сердечком.":"Добавь файлы или ссылку ниже."):view==="listened"?"Здесь появятся прослушанные треки.":view==="queue"?"Очередь пуста.":"Запусти «Мою волну» или воспользуйся поиском.");
    $("trackCount").textContent=displayed.length;
  }
  // Embedded artwork is stored as a Blob. Only the current page needs object URLs.
  const artURLs=new Map();
  function coverOf(t){
    if(!t?.picture)return t?.cover||"";
    if(!artURLs.has(t.id))artURLs.set(t.id,URL.createObjectURL(t.picture));
    return artURLs.get(t.id);
  }
  function readTags(file){
    return new Promise(resolve=>{
      const timer=setTimeout(()=>resolve({}),3500);
      function end(tags={}){clearTimeout(timer);resolve(tags)}
      try{
        new window.jsmediatags.Reader(file).setTagsToRead(["artist","title","album","picture","lyrics"])
          .read({onSuccess:r=>end(r.tags),onError:()=>end()});
      }catch{end()}
    });
  }
  async function metadata(t){
    const tags=await readTags(t.blob);
    const base=(t.blob.name||t.title).replace(/\.[^.]+$/,"");
    const parts=base.split(/\s+[–—-]\s+/);
    const artist=parts.length>1?parts.shift():t.artist;
    const clean=x=>typeof x==="string"?x.replace(/\0/g,"").trim():"";
    const next={...t,tagged:true,title:clean(tags.title)||parts.join(" - ")||t.title,artist:clean(tags.artist)||artist,
      album:clean(tags.album),embedded:clean(tags.lyrics?.lyrics||tags.lyrics?.text||tags.lyrics)};
    const pic=tags.picture;
    if(pic?.data?.length&&pic.data.length<=10000000&&/^image\/(jpg|jpeg|png|gif|webp)$/i.test(pic.format))
      next.picture=new Blob([Uint8Array.from(pic.data)],{type:pic.format});
    return next;
  }
  async function upgradeLocal(t){
    if(!t?.blob||t.tagged)return;
    const rich=await metadata(t), old=saved(t.id);
    if(!old||old.tagged)return;
    Object.assign(old,{tagged:true,title:rich.title,artist:rich.artist,album:rich.album,picture:rich.picture,embedded:rich.embedded});
    await saveTrack(old);
    if(currentId===t.id){
      updatePlayer();
      if(lyricsOpen())loadLyrics();
    }
  }
  function artworkURL(cover){
    return cover?'url("'+String(cover).replace(/["\\\n\r]/g,"")+'")':"none";
  }
  function setArtwork(el,cover){
    el.style.backgroundImage=cover?artworkURL(cover):"";
    el.textContent=cover?"":"♫";
  }
  let lastCover;
  function applyCoverTheme(cover){
    if(lastCover===cover)return;
    lastCover=cover;
    const root=document.documentElement;
    const paint=(a,b)=>{
      root.style.setProperty("--ink",a);
      root.style.setProperty("--glow",b);
      document.querySelector('meta[name="theme-color"]').content=a;
    };
    const fallback=()=>paint("#9965ff","#36c9f4");
    root.style.setProperty("--sleeve","none");
    if(!cover){fallback();return}
    const img=new Image();
    img.crossOrigin="anonymous";
    function unavailable(){
      if(cover!==lastCover)return;
      // Some image hosts allow display but prohibit pixel access.
      fallback();root.style.setProperty("--sleeve",artworkURL(cover));
    }
    img.onload=()=>{
      if(lastCover!==cover)return;
      try{
        const canvas=document.createElement("canvas");canvas.width=canvas.height=44;
        const ctx=canvas.getContext("2d");ctx.drawImage(img,0,0,44,44);
        const pixels=ctx.getImageData(0,0,44,44).data, bins=new Map();
        for(let i=0;i<pixels.length;i+=4){
          if(pixels[i+3]<128)continue;
          const [r,g,b]=pixels.subarray(i,i+3);
          const key=(r>>5)*64+(g>>5)*8+(b>>5);
          const c=bins.get(key)||{n:0,sum:[0,0,0]};c.n++;
          c.sum[0]+=r;c.sum[1]+=g;c.sum[2]+=b;bins.set(key,c);
        }
        const groups=Array.from(bins.values(),c=>{
          const rgb=c.sum.map(v=>v/c.n);
          const max=Math.max(...rgb),min=Math.min(...rgb);
          return {rgb,score:Math.sqrt(c.n)*(18+max-min)*(max<40 ? .2 : 1)};
        }).sort((a,b)=>b.score-a.score);
        if(!groups.length)return fallback();
        const first=groups[0].rgb;
        const dist=c=>Math.hypot(...c.rgb.map((v,i)=>v-first[i]));
        const alt=groups.filter(c=>dist(c)>86).sort((a,b)=>b.score*dist(b)-a.score*dist(a))[0];
        const bright=rgb=>"rgb("+rgb.map(v=>Math.round((v+6)*244/(Math.max(...rgb)+6))).join(",")+")";
        paint(bright(first),bright(alt?.rgb||first.map(v=>v*.6+80)));
      }catch{unavailable()}
    };
    img.onerror=unavailable;img.src=cover;
  }

  function updatePlayer() {
    const t=current(); $("nowTitle").textContent=t?t.title:"Выбери трек"; $("nowArtist").textContent=t?(t.artist||"Неизвестный исполнитель"):"Aurix Player";
    setArtwork($("nowArt"),coverOf(t)); applyCoverTheme(coverOf(t)); $("play").textContent=audio.paused?"▶":"Ⅱ"; $("fullPlay").textContent=audio.paused?"▶":"Ⅱ"; $("fullTitle").textContent=t?t.title:"Выбери трек"; $("fullArtist").textContent=t?(t.artist||"Неизвестный исполнитель"):"Aurix"; setArtwork($("fullArt"),coverOf(t)); $("fullLike").textContent=t&&t.liked?"♥":"♡";
    $("shuffle").setAttribute("aria-pressed",shuffle); $("repeat").setAttribute("aria-pressed",repeat); syncLyricHighlight();render();
  }
  function resetProgress(){
    $("fullCurrent").textContent=$("fullDuration").textContent="0:00";
    $("fullSeek").value=0;$("miniProgress").style.width="0%";
  }
  async function playTrack(id,pool=queue,wave=false){
    const t=saved(id)||pool.find(x=>x.id===id);
    if(!t)return;
    if(remoteStatus==="loading"&&wavePending)wavePending=false;
    inWave=wave;queue=pool.map(resolve);
    const number=++playbackNumber;
    if(!wave)failedInWave=0;
    audio.pause();
    if(currentObjectUrl)URL.revokeObjectURL(currentObjectUrl);
    currentObjectUrl=null;
    currentId=id;
    resetProgress();
    upgradeLocal(resolve(t));
    switchAudioMode(!t.blob);
    if(t.blob)initAudioGraph();
    syncVolume();
    if(audioContext?.state==="suspended")audioContext.resume().catch(()=>notify("Нажми ▶ для запуска звука"));
    updatePlayer();
    const player=audio;
    let alternate=links.get(id);
    player.onerror=()=>{
      if(!player.error||playbackNumber!==number||id!==currentId)return;
      if(alternate&&Date.now()<alternate.until&&player.currentTime<.1){
        const url=alternate.url;alternate=null;
        player.src=url;player.play().catch(e=>{if(e.name==="NotAllowedError")notify("Нажми ▶ для начала воспроизведения")});
        return;
      }
      if(inWave&&++failedInWave<Math.min(3,queue.length)){
        notify("Трек недоступен. Переключаем волну…");
        setTimeout(()=>{if(number===playbackNumber&&id===currentId&&player.error&&inWave)nextTrack()},450);
      }else notify("Не удалось загрузить аудио. Проверь подключение или выбери другой трек.");
    };
    try{
      const src=t.blob?(currentObjectUrl=URL.createObjectURL(t.blob)):t.source==="audius"?resolveAudiusStream(t):t.url;
      if(!src)throw Error();
      player.src=src;player.load();if(lyricsOpen())loadLyrics();await player.play();
    }catch(e){
      if(number===playbackNumber&&id===currentId&&player===audio&&!player.error&&e.name!=="AbortError")notify(e.name==="NotAllowedError"?"Нажми ▶ для начала воспроизведения":"Не удалось открыть аудио. Проверь ссылку или выбери другой трек.");
    }
  }
  async function refresh(){tracks=await allTracks();updatePlayer()}
  function mapJamendoTrack(x){return {id:"jamendo:"+x.id,source:"jamendo",jamendoId:String(x.id),duration:Number(x.duration)||0,album:x.album_name||"",title:x.name||"Без названия",artist:x.artist_name||"Неизвестный исполнитель",url:x.audio,cover:x.image||x.album_image||"",liked:tracks.some(t=>t.id==="jamendo:"+x.id&&t.liked),license:x.license_ccurl||"",addedAt:Date.now()};}
  function mapAudiusTrack(x){const id=String(x.id);const artwork=x.artwork||{};return {id:"audius:"+id,source:"audius",audiusId:id,title:x.title||"Без названия",artist:x.user?.name||x.user?.handle||"Неизвестный исполнитель",url:"",cover:artwork["480x480"]||artwork["150x150"]||artwork["1000x1000"]||"",duration:Number(x.duration)||0,liked:tracks.some(t=>t.id==="audius:"+id&&t.liked),addedAt:Date.now()};}
  // Public Audius reads. Never put signed stream URLs into persistent track records.
  const links=new Map();
  function openTrack(x){
    return x?.id && x.is_streamable!==false && x.is_available!==false &&
      !x.is_stream_gated && !x.stream_conditions && x.access?.stream!==false &&
      !x.is_delete && !x.is_unlisted && !x.is_private &&
      (x.is_streamable===true || x.access?.stream===true || x.stream?.url);
  }
  async function audiusRequest(path,signal){
    const send=key=>fetch(AUDIUS_API+path,{signal,headers:key?{"x-api-key":key}:{}});
    let r=await send(audiusApiKey);
    if(audiusApiKey&&[401,403].includes(r.status))r=await send("");
    if(!r.ok)throw Error("Audius HTTP "+r.status);
    const {data}=await r.json();
    if(!Array.isArray(data))throw Error("Некорректный ответ Audius");
    return data.filter(openTrack).map(x=>{
      const t=mapAudiusTrack(x);
      if(x.stream?.url?.startsWith("https://"))links.set(t.id,{url:x.stream.url,until:Date.now()+300000});
      if(links.size>200)links.delete(links.keys().next().value);
      return t;
    });
  }
  function resolveAudiusStream(t){
    return AUDIUS_API+"/tracks/"+encodeURIComponent(t.audiusId||t.id.slice(7))+"/stream?app_name=Aurix";
  }
  let controller, wavePending=false, inWave=false, waveList=[];
  function cancelSearch(){
    clearTimeout(searchTimer);controller?.abort();searchRequest++;wavePending=false;
    remoteTracks=[];remoteStatus="idle";
  }
  function syncWave(){
    const playing=inWave&&currentId&&!audio.paused;
    $("startWave").classList.toggle("running",!!playing);
    $("startWave").setAttribute("aria-label",wavePending?"Отменить загрузку":playing?"Приостановить мою волну":"Слушать мою волну");
    $("startWave").setAttribute("aria-busy",String(wavePending));
    $("refreshWave").disabled=wavePending;
  }
  const genreNames={pop:"Pop",electronic:"Electronic",hiphop:"Hip-Hop/Rap",rock:"Rock",indie:"Alternative",ambient:"Ambient",dance:"Dance",jazz:"Jazz"};
  async function catalog(mode){
    cancelSearch();
    const token=searchRequest, q=query();
    const request=controller=new AbortController();
    const {signal}=request;
    const timeout=setTimeout(()=>request.abort(),9500);
    wavePending=mode==="wave";remoteStatus="loading";render();
    const pick=a=>a[Math.floor(Math.random()*a.length)];
    const p={client_id:JAMENDO_CLIENT_ID,format:"json",limit:"25",audioformat:"mp32",imagesize:"500",include:"licenses"};
    let path;
    if(mode==="search"){
      p.search=q;
      path="/tracks/search?"+new URLSearchParams({query:q,limit:"25"});
    }else if(mode==="new"){
      p.order="releasedate_desc";path="/tracks/latest?limit=25";
    }else{
      p.order="popularity_total";
      const trend=new URLSearchParams({time:"week",limit:"25"});
      if(wavePrefs.genres.length){
        p.tags=pick(wavePrefs.genres);
        if(genreNames[p.tags])trend.set("genre",genreNames[p.tags]);
      }
      path="/tracks/trending?"+trend;
    }
    const jobs=[audiusRequest(path,signal),fetch(JAMENDO_API+"?"+new URLSearchParams(p),{signal}).then(async r=>{
      if(!r.ok)throw Error();
      const d=await r.json();
      if(d.headers?.status==="failed"||!Array.isArray(d.results))throw Error();
      return d.results.filter(x=>x.audio).map(mapJamendoTrack);
    })];
    // Show early results even when a provider is slow.
    if(mode!=="wave")for(const job of jobs)job.then(items=>{
      if(token===searchRequest&&items.length){remoteStatus="done";remoteTracks=items;render()}
    },()=>{});
    const results=await Promise.allSettled(jobs);clearTimeout(timeout);
    if(token!==searchRequest)return;
    const ok=results.filter(r=>r.status==="fulfilled");
    remoteTracks=ok.flatMap(r=>r.value);
    remoteStatus=ok.length?"done":"error";
    if(mode==="wave"){
      const artists=wavePrefs.artists.toLowerCase().split(",").map(x=>x.trim()).filter(Boolean);
      const score=t=>artists.some(a=>t.artist.toLowerCase().includes(a))?1:0;
      if(!remoteTracks.length){
        remoteTracks=tracks.filter(t=>t.blob);
        if(remoteTracks.length){remoteStatus="done";notify("Волна из файлов на устройстве")}
      }
      for(let i=remoteTracks.length-1;i>0;i--){
        const j=Math.floor(Math.random()*(i+1));
        [remoteTracks[i],remoteTracks[j]]=[remoteTracks[j],remoteTracks[i]];
      }
      remoteTracks.sort((a,b)=>score(b)-score(a));
      if(remoteTracks.length>1&&remoteTracks[0].id===currentId)remoteTracks.push(remoteTracks.shift());
      waveList=remoteTracks;
      if(wavePending&&waveList.length)playTrack(waveList[0].id,waveList,true);
      if(!waveList.length)notify("Не удалось собрать волну. Попробуй ещё раз.");
    }
    wavePending=false;render();
  }

  function navigate(target,p=null){
    cancelSearch();$("search").value="";playlist=p;likedOnly=false;view=target;
    if(target==="new")catalog("new");else {if(target==="for-you"&&waveList.length){remoteTracks=waveList;remoteStatus="done"}render()}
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
    playTrack(pool[i].id,pool,pool===queue?inWave:remoteTracks===waveList);
  }
  $("addFiles").onclick=()=>$("fileInput").click();
  $("fileInput").onchange=async e=>{
    const files=Array.from(e.target.files);e.target.value="";
    $("addFiles").disabled=true;
    try{
      for(const file of files){
        if(!file.type.startsWith("audio/")&&!/\.(mp3|m4a|aac|wav|ogg|flac)$/i.test(file.name))continue;
        const t={id:uid(),title:file.name.replace(/\.[^.]+$/, ""),artist:"Локальный файл",blob:file,liked:false,addedByUser:true,addedAt:Date.now()};
        await saveTrack(await metadata(t));
      }
    }finally{$("addFiles").disabled=false;await refresh();navigate("library")}
  };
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
    if(audio.error)return playTrack(currentId,queue,inWave);
    if(audio.paused){audioContext?.resume().catch(()=>{});audio.play().catch(()=>notify("Не удалось продолжить воспроизведение"))}
    else audio.pause();
  };
  $("prev").onclick=()=>{if(audio.currentTime>3)audio.currentTime=0;else nextTrack(-1);}; $("next").onclick=()=>nextTrack(1);
  $("shuffle").onclick=()=>{shuffle=!shuffle;updatePlayer();}; $("repeat").onclick=()=>{repeat=!repeat;updatePlayer();};
  wireAudioEvents();

  const WAVE_KEY="aurix_wave_preferences_v1";
  let wavePrefs={genres:["pop","electronic","hiphop"],artists:""};
  try{wavePrefs={...wavePrefs,...JSON.parse(storage.getItem(WAVE_KEY)||"{}")};}catch{}
  if(!Array.isArray(wavePrefs.genres))wavePrefs.genres=[];
  if(typeof wavePrefs.artists!=="string")wavePrefs.artists="";
  let draft=[];
  function syncGenres(){
    document.querySelectorAll("[data-genre]").forEach(b=>b.classList.toggle("selected",draft.includes(b.dataset.genre)));
  }
  function openWave(){
    draft=[...wavePrefs.genres];syncGenres();$("favoriteArtists").value=wavePrefs.artists;
    $("waveModal").classList.add("open");
  }

  $("waveSettings").onclick=$("navWaveSettings").onclick=$("mobileSettings").onclick=openWave;
  $("closeWave").onclick=$("cancelWave").onclick=()=>$("waveModal").classList.remove("open");
  document.querySelectorAll("[data-genre]").forEach(b=>b.onclick=()=>{
    const g=b.dataset.genre;draft=draft.includes(g)?draft.filter(x=>x!==g):[...draft,g];syncGenres();
  });
  $("saveWave").onclick=()=>{
    wavePrefs={artists:$("favoriteArtists").value.trim(),genres:draft};
    storage.setItem(WAVE_KEY,JSON.stringify(wavePrefs));$("waveModal").classList.remove("open");inWave=false;waveList=[];syncWave();
  };
  function startWave(){
    if(wavePending){cancelSearch();render();return}
    failedInWave=0;navigate("for-you");catalog("wave");
  }
  $("startWave").onclick=()=>{
    if(!wavePending&&inWave&&currentId&&!audio.error)return $("play").click();
    startWave();
  };
  $("refreshWave").onclick=startWave;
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
  // Timed LRC, untimed text and per-track user overrides.
  let lines=[], lyricNodes=[], activeLine=-1, lyricRequest=null, follows=true;
  let estimated=false, lyricFrame=0, editorId=null, lastDuration=0;
  const lyricCache=new Map();
  const lyricsOpen=()=>$("lyricsScreen").classList.contains("open");
  const lyricKey=id=>"aurix_text_v1_"+id;
  const duration=()=>Number.isFinite(audio.duration)&&audio.duration>0?audio.duration:current()?.duration||0;
  function parseLyrics(raw){
    const shift=Number(raw.match(/\[offset:\s*([+-]?\d+)\]/i)?.[1]||0)/1000;
    const timed=[],plain=[];
    for(const input of raw.replace(/\r/g,"").split("\n")){
      const stamps=[...input.matchAll(/\[(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?\]/g)];
      const text=input.replace(/\[\d{1,3}:[0-5]\d(?:[.:]\d{1,3})?\]/g,"")
        .replace(/<\d{1,3}:\d\d(?:\.\d+)?>/g,"").trim();
      if(!text||/^\[(ar|ti|al|by|offset|length|re|ve|la):.*\]$/i.test(text))continue;
      if(stamps.length)for(const m of stamps)
        timed.push({time:Math.max(0,+m[1]*60+(+m[2])+Number("0."+(m[3]||0))-shift),text});
      else plain.push({time:0,text});
    }
    return timed.length?{lines:timed.sort((a,b)=>a.time-b.time),estimated:false}:{lines:plain,estimated:true};
  }
  async function findLyrics(t,signal){
    const norm=s=>String(s||"").toLowerCase().replace(/ё/g,"е").replace(/[^\p{L}\d]/gu,"");
    const artist=["Локальный файл","По ссылке","Неизвестный исполнитель"].includes(t.artist)?"":t.artist;
    const title=t.title.replace(/\s*[\[(](?:official (?:audio|video)|lyrics?|explicit|prod\..*?)[\])]/ig,"").trim();
    const params=new URLSearchParams({track_name:title});
    if(artist)params.set("artist_name",artist);
    const request=async params=>{
      const r=await fetch("https://lrclib.net/api/search?"+params,{signal});
      if(!r.ok)throw Error(String(r.status));
      return r.json();
    };
    let results=await request(params);
    if(!results.length&&artist)results=await request(new URLSearchParams({q:artist+" "+title}));
    const length=duration(), name=norm(title), by=norm(artist);
    const ranked=results.map(x=>{
      const song=norm(x.trackName||x.name),who=norm(x.artistName);
      const delta=x.duration&&length?Math.abs(x.duration-length):0;
      const titleOK=song===name||song.startsWith(name+"feat")||name.startsWith(song+"feat");
      const artistOK=!by||by===who||who.length>=3&&by.length>=3&&(who.includes(by)||by.includes(who));
      const score=(x.syncedLyrics?4:0)+(who===by?5:0)+(song===name?5:0)-Math.min(delta,20);
      return {x,score,valid:titleOK&&artistOK&&(!length||delta<=Math.max(12,length*.09))};
    }).filter(r=>r.valid&&(r.x.syncedLyrics||r.x.plainLyrics||r.x.instrumental)).sort((a,b)=>b.score-a.score);
    const best=ranked[0]?.x;
    return best?{raw:best.syncedLyrics||best.plainLyrics||"",instrumental:best.instrumental,source:"LRCLIB"}:null;
  }
  function followLine(instant=false){
    const el=lyricNodes[activeLine],box=$("scrollText");
    if(!el||!follows)return;
    const y=el.getBoundingClientRect().top-box.getBoundingClientRect().top+box.scrollTop;
    box.scrollTo({top:y-box.clientHeight*.42+el.offsetHeight/2,
      behavior:instant||matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
  }
  function syncLyricHighlight(){
    if(!lyricsOpen())return;
    $("lyricPlay").textContent=audio.paused?"▶":"Ⅱ";
    $("lyricTime").textContent=fmt(audio.currentTime);
    const len=duration(),time=audio.currentTime;
    $("lyricSeek").value=len?time/len*1000:0;
    if(!lines.length)return;
    if(estimated&&len!==lastDuration){
      lastDuration=len;
      lines.forEach((l,i)=>l.time=i*(len||lines.length*4)/lines.length);
    }
    let lo=0,hi=lines.length;
    while(lo<hi){
      const m=(lo+hi)>>1;
      if(lines[m].time<=time)lo=m+1;else hi=m;
    }
    const idx=lo-1;
    if(idx!==activeLine){
      const prev=activeLine;
      lyricNodes[prev]?.classList.remove("active-line");
      activeLine=idx;
      lyricNodes[idx]?.classList.add("active-line");
      followLine(prev<0||Math.abs(idx-prev)>2);
    }
    if(idx>=0){
      const start=lines[idx].time,end=lines[idx+1]?.time||len||start+5;
      const percent=Math.max(0,Math.min(100,(time-start)/Math.max(.15,end-start)*100));
      lyricNodes[idx].style.setProperty("--filled",percent.toFixed(2)+"%");
    }
    if(!audio.paused&&!lyricFrame&&lines.length){
      lyricFrame=requestAnimationFrame(()=>{lyricFrame=0;syncLyricHighlight()});
    }
  }
  function focusLyrics(){
    follows=true;$("resumeFollow").hidden=true;followLine();
  }
  function pauseFollow(){
    if(!lines.length)return;
    follows=false;$("resumeFollow").hidden=false;
  }
  $("scrollText").addEventListener("wheel",pauseFollow,{passive:true});
  $("scrollText").addEventListener("touchmove",pauseFollow,{passive:true});
  $("resumeFollow").onclick=focusLyrics;
  $("lyricPlay").onclick=()=>$("play").click();
  $("lyricNext").onclick=()=>nextTrack();
  $("lyricPrev").onclick=()=>nextTrack(-1);
  $("lyricSeek").oninput=e=>{
    if(duration()){audio.currentTime=duration()*e.target.value/1000;syncLyricHighlight();focusLyrics()}
  };
  function showLyrics(record){
    if(!record?.raw){
      $("lyricsText").textContent=record?.instrumental?"Инструментальная композиция":"Текст не найден. Добавь свой текст или файл LRC.";
      $("lyricStatus").textContent=record?.source||"Нет текста";return;
    }
    ({lines,estimated}=parseLyrics(record.raw));
    if(!lines.length)return showLyrics(null);
    $("lyricStatus").textContent=record.source+" · "+(estimated?"примерная синхронизация":"по меткам времени");
    lyricNodes=lines.map((l,i)=>{
      const el=button(l.text,l.text,()=>{
        if(duration())audio.currentTime=Math.min(duration(),lines[i].time);
        syncLyricHighlight();focusLyrics();
      },"lyric-line");
      return el;
    });
    $("lyricsText").replaceChildren(...lyricNodes);
    syncLyricHighlight();
  }
  async function loadLyrics(){
    const t=current();if(!t)return notify("Сначала выбери трек");
    lyricRequest?.abort();
    const request=lyricRequest=new AbortController();
    const {signal}=request;
    activeLine=-1;lines=[];lyricNodes=[];lastDuration=-1;
    $("lyricsScreen").classList.add("open");$("lyricsTrack").textContent=t.title;
    $("lyricsArtist").textContent=t.artist;setArtwork($("lyricArt"),coverOf(t));
    $("lyricsText").textContent="Ищем текст…";$("lyricStatus").textContent="";
    $("scrollText").scrollTop=0;focusLyrics();syncLyricHighlight();
    const local=storage.getItem(lyricKey(t.id));
    if(local)return showLyrics({raw:local,source:"Мой текст"});
    if(t.embedded&&!parseLyrics(t.embedded).estimated)return showLyrics({raw:t.embedded,source:"Из файла"});
    const timer=setTimeout(()=>request.abort(),10000);
    try{
      const data=lyricCache.get(t.id)||await findLyrics(t,signal);
      if(lyricRequest!==request||currentId!==t.id||!lyricsOpen())return;
      if(data)lyricCache.set(t.id,data);
      if(lyricCache.size>30)lyricCache.delete(lyricCache.keys().next().value);
      showLyrics(t.embedded&&(!data||parseLyrics(data.raw).estimated)?{raw:t.embedded,source:"Из файла"}:data);
    }catch(e){
      if(lyricRequest!==request||currentId!==t.id||!lyricsOpen())return;
      if(t.embedded)return showLyrics({raw:t.embedded,source:"Из файла"});
      $("lyricsText").textContent=e.message==="429"?"Слишком много запросов. Попробуй позже.":"Сейчас нет связи с LRCLIB. Попробуй позже или добавь свой текст.";
    }finally{clearTimeout(timer)}
  }
  function closeLyrics(){
    lyricRequest?.abort();lyricRequest=null;
    $("lyricsScreen").classList.remove("open");
    if($("textDialog").open)$("textDialog").close();
    cancelAnimationFrame(lyricFrame);lyricFrame=0;
  }
  $("openLyrics").onclick=loadLyrics;$("closeLyrics").onclick=closeLyrics;
  $("editLyrics").onclick=()=>{
    editorId=currentId;
    $("ownText").value=storage.getItem(lyricKey(editorId))||"";
    $("songName").textContent=current()?.title;
    $("removeText").hidden=!$("ownText").value;
    $("textDialog").showModal();
  };
  $("cancelText").onclick=()=>$("textDialog").close();
  $("textFile").onchange=async e=>{
    const f=e.target.files[0],id=editorId;e.target.value="";
    if(!f)return;
    if(f.size>400000)return alert("Файл слишком большой. Лимит 400 КБ.");
    const text=await f.text();
    if(editorId===id)$("ownText").value=text;
  };
  function saveLyrics(remove){
    const value=$("ownText").value.trim();
    if(!remove&&!parseLyrics(value).lines.length)return alert("Вставь текст или выбери файл с текстом.");
    try{
      if(remove)localStorage.removeItem(lyricKey(editorId));else localStorage.setItem(lyricKey(editorId),value);
    }catch{return alert("Не удалось сохранить текст на устройстве. Проверь свободное место.")}
    $("textDialog").close();if(currentId===editorId)loadLyrics();
  }
  $("saveText").onclick=()=>saveLyrics(false);
  $("removeText").onclick=()=>saveLyrics(true);

  $("fullLike").onclick=()=>toggleLike(current());
  $("fullMore").onclick=()=>addToPlaylist(current());
  $("fullQueue").onclick=()=>{$("fullPlayer").classList.remove("open");navigate("queue")};
  document.addEventListener("keydown",e=>{
    if(e.key!=="Escape"||document.querySelector("dialog[open]"))return;
    if(lyricsOpen())return closeLyrics();
    (document.querySelector(".modal.open")||$("fullPlayer")).classList.remove("open");
  });
  (async()=>{
    try{
      db=await openDB();await refresh();
      listenedTracks=listenedTracks.filter(t=>saved(t.id)||t.url||t.source==="audius");
      playlists.forEach(p=>p.trackIds=p.trackIds.filter(id=>saved(id)));
      render();

    }catch{notify("Нет доступа к локальной медиатеке. Проверь настройки браузера.");render()}
  })();
})();
