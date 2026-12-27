(() => {
  const tg = window.Telegram?.WebApp;
  if (tg) { tg.ready(); tg.expand(); }
  const $ = id => document.getElementById(id);
  let audio = $("audio");
  let directAudioMode = false;
  const DB_NAME = "aurix_music_db", STORE = "tracks";
  const JAMENDO_CLIENT_ID = "ec2048db";
  const JAMENDO_API = "https://api.jamendo.com/v3.0/tracks/";
  const AUDIUS_API = "https://api.audius.co/v1";
  const AUDIUS_KEY_STORAGE = "aurix_audius_api_key_v1";
  let audiusApiKey = localStorage.getItem(AUDIUS_KEY_STORAGE) || "";
  let db, tracks = [], remoteTracks = [], listenedTracks = [], currentId = null, currentObjectUrl = null;
  let activeTab = "all", shuffle = false, repeat = false, activePlaylist = null;
  let searchTimer = null, searchRequest = 0, remoteStatus = "idle";
  const PLAYLIST_KEY = "aurix_playlists_v1";
  const HISTORY_KEY = "aurix_listened_v1";
  const AUDIO_SETTINGS_KEY = "aurix_audio_settings_v1";
  let audioContext=null, mediaSource=null, eqFilters=[], outputGain=null;
  let audioSettings={volume:0.8,enabled:true,bands:[0,0,0,0,0]};
  try{audioSettings={...audioSettings,...JSON.parse(localStorage.getItem(AUDIO_SETTINGS_KEY)||"{}")};}catch{}
  const EQ_FREQUENCIES=[60,230,910,3600,14000];
  const EQ_PRESETS={flat:[0,0,0,0,0],bass:[6,4,0,-1,-2],vocal:[-2,1,4,4,1],treble:[-2,-1,0,4,6],rock:[4,2,-1,3,5]};
  function saveAudioSettings(){localStorage.setItem(AUDIO_SETTINGS_KEY,JSON.stringify(audioSettings));}
  function initAudioGraph(){if(audioContext||(!window.AudioContext&&!window.webkitAudioContext))return;try{const C=window.AudioContext||window.webkitAudioContext;audioContext=new C();mediaSource=audioContext.createMediaElementSource(audio);eqFilters=EQ_FREQUENCIES.map((hz,i)=>{const f=audioContext.createBiquadFilter();f.type=i===0?"lowshelf":i===4?"highshelf":"peaking";f.frequency.value=hz;f.Q.value=1;f.gain.value=audioSettings.enabled?Number(audioSettings.bands[i]||0):0;return f;});mediaSource.connect(eqFilters[0]);for(let i=0;i<4;i++)eqFilters[i].connect(eqFilters[i+1]);outputGain=audioContext.createGain();outputGain.gain.value=Number(audioSettings.volume);eqFilters[4].connect(outputGain);outputGain.connect(audioContext.destination);}catch(e){console.warn("Equalizer unavailable",e);audioContext=null;eqFilters=[];}}
  function applyEqualizer(){if(!audioContext)return;eqFilters.forEach((f,i)=>f.gain.setTargetAtTime(audioSettings.enabled?Number(audioSettings.bands[i]||0):0,audioContext.currentTime,.025));}
  function syncVolume(){const normalized=Math.max(0,Math.min(1,Number(audioSettings.volume)));audio.volume=normalized;if(outputGain&&audioContext)outputGain.gain.setTargetAtTime(normalized,audioContext.currentTime,.02);const v=Math.round(normalized*100);if($("volumeSlider"))$("volumeSlider").value=v;if($("fullVolumeSlider"))$("fullVolumeSlider").value=v;if($("volumeIcon"))$("volumeIcon").textContent=v===0?"◖×":v<35?"◖)":"◖))";}
  function setVolume(v){audioSettings.volume=Math.max(0,Math.min(1,Number(v)/100));syncVolume();saveAudioSettings();}
  function wireAudioEvents(){
    audio.onplay=updatePlayer;
    audio.onpause=updatePlayer;
    audio.onended=()=>{if(repeat){audio.currentTime=0;audio.play();}else nextTrack(1);};
    audio.onerror=()=>{if(currentId)$("nowArtist").textContent="Не удалось загрузить аудио";};
    audio.ontimeupdate=()=>{$("fullCurrent").textContent=fmt(audio.currentTime);$("fullDuration").textContent=fmt(audio.duration);if(audio.duration){$("fullSeek").value=String(audio.currentTime/audio.duration*1000);$("miniProgress").style.width=(audio.currentTime/audio.duration*100)+"%";}syncLyricHighlight();};
  }
  function switchAudioMode(direct){
    if(directAudioMode===direct){if(!direct)audio.crossOrigin="anonymous";return;}
    const old=audio;
    try{old.pause();}catch{}
    if(audioContext){try{audioContext.close();}catch{}}
    audioContext=null;mediaSource=null;eqFilters=[];outputGain=null;
    const replacement=old.cloneNode(false);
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

  try { listenedTracks = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]"); } catch { listenedTracks = []; }
  function saveHistory() { localStorage.setItem(HISTORY_KEY, JSON.stringify(listenedTracks.slice(0,100))); }
  function rememberPlayed(t) { const item={id:t.id,source:t.source||"local",title:t.title,artist:t.artist||"Неизвестный исполнитель",url:t.url||"",cover:t.cover||"",playedAt:Date.now(),liked:!!t.liked}; listenedTracks=[item,...listenedTracks.filter(x=>x.id!==t.id)].slice(0,100); saveHistory(); }
  let playlists = [];
  try { playlists = JSON.parse(localStorage.getItem(PLAYLIST_KEY) || "[]"); } catch { playlists = []; }
  function savePlaylists() { localStorage.setItem(PLAYLIST_KEY, JSON.stringify(playlists)); }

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
  function saveTrack(track) {
    return new Promise((resolve, reject) => {
      const req = db.transaction(STORE,"readwrite").objectStore(STORE).put(track);
      req.onsuccess = resolve; req.onerror = () => reject(req.error);
    });
  }
  function deleteTrack(id) {
    return new Promise((resolve, reject) => {
      const req = db.transaction(STORE,"readwrite").objectStore(STORE).delete(id);
      req.onsuccess = resolve; req.onerror = () => reject(req.error);
    });
  }
  const uid = () => crypto.randomUUID ? crypto.randomUUID() : String(Date.now())+Math.random();
  const fmt = n => { if (!Number.isFinite(n)) return "0:00"; const m=Math.floor(n/60),s=Math.floor(n%60); return m+":"+String(s).padStart(2,"0"); };
  const safe = s => String(s || "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const current = () => tracks.find(t => t.id === currentId) || remoteTracks.find(t => t.id === currentId) || listenedTracks.find(t => t.id === currentId);
  function visibleTracks() {
    const q = $("search").value.trim().toLowerCase();
    return tracks.filter(t =>
      (activeTab !== "liked" || t.liked) &&
      (activeTab !== "playlist" || (activePlaylist && activePlaylist.trackIds.includes(t.id))) &&
      (!q || (t.title+" "+t.artist).toLowerCase().includes(q)));
  }
  function addSectionTitle(text) {
    const heading=document.createElement("div"); heading.className="source-heading"; heading.textContent=text; $("trackList").appendChild(heading);
  }
  function ensureTrackSaved(t) {
    if (!tracks.some(x=>x.id===t.id)) {
      const saved={...t,addedAt:Date.now(),addedByUser:true,liked:!!t.liked};
      tracks.push(saved); return saveTrack(saved);
    }
    return Promise.resolve();
  }
  function renderTrackRow(t, isOnline=false, isHistory=false) {
    const row = document.createElement("div");
    row.className = "track" + (t.id===currentId ? " current" : "");
    const sourceLabel=isOnline ? ((t.source==="audius"?"Audius":"Jamendo")+" · онлайн-каталог") : (t.source==="jamendo" ? "Jamendo" : (t.source==="audius"?"Audius":(t.artist || "Локальный файл")));
    row.innerHTML = `<div class="art">♫</div><div class="track-info"><div class="track-title">${safe(t.title)}</div><div class="track-sub">${safe(sourceLabel)}</div></div><div class="track-actions"><button class="icon-btn like" title="В избранное">${t.liked ? "♥" : "♡"}</button><button class="icon-btn add-pl" title="Добавить в плейлист">＋</button>${isOnline ? '<button class="icon-btn save-online" title="Добавить в мою музыку">＋</button>' : (isHistory ? '<button class="icon-btn remove-history" title="Убрать из послушанного">×</button>' : '<button class="icon-btn remove" title="Удалить из моей музыки">···</button>')}</div>`;
    if (t.cover) setArtwork(row.querySelector(".art"), t.cover);
    row.addEventListener("click", e => { if (e.target.closest("button")) return; playTrack(t.id); });
    row.querySelector(".like").addEventListener("click", async () => {
      if (isOnline) { const saved={...t,liked:true,addedAt:Date.now(),addedByUser:false}; await saveTrack(saved); await refresh(); }
      else { t.liked=!t.liked; await saveTrack(t); render(); }
    });
    row.querySelector(".add-pl").addEventListener("click", async () => {
      if (!playlists.length) return alert("Сначала создай плейлист кнопкой «＋ Плейлист».");
      const names = playlists.map((p,i)=>`${i+1}. ${p.name}`).join("\n");
      const answer = prompt("Введи номер плейлиста:\n"+names);
      const index = Number(answer)-1;
      if (Number.isInteger(index) && playlists[index]) {
        if (isOnline) await ensureTrackSaved(t);
        if (!playlists[index].trackIds.includes(t.id)) playlists[index].trackIds.push(t.id);
        savePlaylists(); alert("Добавлено в «"+playlists[index].name+"».");
      }
    });
    const saveButton=row.querySelector(".save-online");
    if (saveButton) saveButton.addEventListener("click", async()=>{await ensureTrackSaved(t); await refresh(); alert("Трек добавлен в медиатеку.");});
    const historyRemove=row.querySelector(".remove-history");
    if(historyRemove) historyRemove.addEventListener("click",()=>{listenedTracks=listenedTracks.filter(x=>x.id!==t.id);saveHistory();render();});
    const removeButton=row.querySelector(".remove");
    if (removeButton) removeButton.addEventListener("click", async () => {
      if (!confirm(`Удалить «${t.title}» из Aurix?`)) return;
      if (currentId===t.id) { audio.pause(); audio.removeAttribute("src"); currentId=null; updatePlayer(); }
      await deleteTrack(t.id); await refresh();
    });
    $("trackList").appendChild(row);
  }
  let activeView = "for-you";
  function render() {
    const list=$("trackList"), q=$("search").value.trim(), shown=visibleTracks();
    const titles={"for-you":"Рекомендуем тебе","new":"Новые открытия","collections":"Твои подборки","library":"Моя музыка","listened":"Послушанное"};
    $("pageTitle").textContent=activeView==="listened"?"История прослушивания":activeView==="library"?"Твоя библиотека":activeView==="new"?"Новое для тебя":activeView==="collections"?"Подборки":"Открой свою волну";
    $("listTitle").textContent=q?"Результаты поиска":(titles[activeView]||"Рекомендуем тебе");
    $("listEyebrow").textContent=q?"ПОИСК":"ПЕРСОНАЛЬНАЯ ПОДБОРКА";
    $("trackCount").textContent=shown.length+(activeView==="library"?" треков":"");
    list.innerHTML="";
    if(activeView==="collections"){
      if(!playlists.length){list.innerHTML='<div class="empty">Пока нет плейлистов. Создай первый ниже.</div>';return;}
      playlists.forEach(pl=>{const row=document.createElement("div");row.className="track";row.innerHTML=`<div class="art">♫</div><div class="track-info"><div class="track-title">${safe(pl.name)}</div><div class="track-sub">${pl.trackIds.length} треков</div></div><div class="track-actions"><button class="icon-btn open-pl">›</button><button class="icon-btn del-pl">×</button></div>`;row.querySelector(".open-pl").onclick=()=>{activeTab="playlist";activePlaylist=pl;activeView="library";render();};row.querySelector(".del-pl").onclick=()=>{if(confirm("Удалить плейлист?")){playlists=playlists.filter(x=>x.id!==pl.id);savePlaylists();render();}};list.appendChild(row);});return;
    }
    const local=activeView==="library"?shown.filter(t=>t.source!=="jamendo"||t.addedByUser===true):(!q?[]:shown);
    if(activeView==="listened"){
      const history=listenedTracks.filter(t=>!q||(t.title+" "+t.artist).toLowerCase().includes(q));
      if(!history.length){list.innerHTML='<div class="empty">Здесь появятся треки, которые ты слушал в Aurix.</div>';return;}
      addSectionTitle("НЕДАВНО ПРОСЛУШАННОЕ"); history.forEach(t=>renderTrackRow(t,false,true)); return;
    }
    if(local.length){addSectionTitle("ТВОЯ МЕДИАТЕКА");local.forEach(t=>renderTrackRow(t,false));}
    if(q.length>=2 || activeView==="new" || (activeView==="for-you" && remoteTracks.length)){
      addSectionTitle(activeView==="new"?"НОВЫЕ РЕЛИЗЫ":"ОНЛАЙН-КАТАЛОГИ · JAMENDO + AUDIUS");
      if(remoteStatus==="loading"){list.insertAdjacentHTML("beforeend",'<div class="empty">Ищем музыку в подключённых каталогах…</div>');}
      else if(remoteStatus==="error"){list.insertAdjacentHTML("beforeend",'<div class="empty">Музыкальные каталоги временно недоступны. Попробуй ещё раз.</div>');}
      else if(remoteStatus==="done"&&!remoteTracks.length){list.insertAdjacentHTML("beforeend",'<div class="empty">Совпадений не найдено. Для Audius можно добавить бесплатный API Key в «Источники музыки».</div>');}
      else {const jamendo=remoteTracks.filter(t=>t.source==="jamendo"),audius=remoteTracks.filter(t=>t.source==="audius");if(jamendo.length){addSectionTitle("JAMENDO");jamendo.forEach(t=>renderTrackRow(t,true));}if(audius.length){addSectionTitle("AUDIUS");audius.forEach(t=>renderTrackRow(t,true));}}
    } else if(!local.length){
      list.innerHTML='<div class="empty">Здесь появятся музыкальные открытия. Запусти «Мою волну» или воспользуйся поиском.</div>';
    }
  }
  function setArtwork(element, cover) {
    if (cover) { element.style.backgroundImage = `url("${String(cover).replace(/["\\]/g, "")}")`; element.textContent = ""; }
    else { element.style.backgroundImage = ""; element.textContent = "♫"; }
  }
  function applyCoverTheme(cover) {
    const fallback = () => {
      document.documentElement.style.setProperty("--cover-a", "#51217f"); document.documentElement.style.setProperty("--cover-b", "#171020");
      document.documentElement.style.setProperty("--cover-tint", "rgba(81,33,127,.20)"); document.documentElement.style.setProperty("--accent", "#8d55d8");
    };
    if (!cover) { fallback(); return; }
    const img = new Image(); img.crossOrigin = "anonymous";
    img.onload = () => { try {
      const canvas=document.createElement("canvas"); canvas.width=canvas.height=24; const ctx=canvas.getContext("2d",{willReadFrequently:true}); ctx.drawImage(img,0,0,24,24);
      const pixels=ctx.getImageData(0,0,24,24).data; let r=0,g=0,b=0,count=0;
      for(let i=0;i<pixels.length;i+=4){if(pixels[i+3]<100)continue;const max=Math.max(pixels[i],pixels[i+1],pixels[i+2]),min=Math.min(pixels[i],pixels[i+1],pixels[i+2]);if(max-min<18||max<35)continue;r+=pixels[i];g+=pixels[i+1];b+=pixels[i+2];count++;}
      if(!count)return fallback(); r=Math.round(r/count);g=Math.round(g/count);b=Math.round(b/count);
      document.documentElement.style.setProperty("--cover-a",`rgb(${r}, ${g}, ${b})`); document.documentElement.style.setProperty("--cover-b",`rgb(${Math.round(r*.24)}, ${Math.round(g*.24)}, ${Math.round(b*.24)})`);
      document.documentElement.style.setProperty("--cover-tint",`rgba(${r},${g},${b},.22)`); document.documentElement.style.setProperty("--accent",`rgb(${r}, ${g}, ${b})`);
    } catch { fallback(); } }; img.onerror=fallback; img.src=cover;
  }
  function updatePlayer() {
    const t=current(); $("nowTitle").textContent=t?t.title:"Выбери трек"; $("nowArtist").textContent=t?(t.artist||"Неизвестный исполнитель"):"Aurix Player";
    setArtwork($("nowArt"),t&&t.cover); applyCoverTheme(t&&t.cover); $("play").textContent=audio.paused?"▶":"Ⅱ"; $("fullPlay").textContent=audio.paused?"▶":"Ⅱ"; $("fullTitle").textContent=t?t.title:"Выбери трек"; $("fullArtist").textContent=t?(t.artist||"Неизвестный исполнитель"):"Aurix"; setArtwork($("fullArt"),t&&t.cover); $("fullLike").textContent=t&&t.liked?"♥":"♡";
    $("shuffle").style.color=shuffle?"#c4b5fd":""; $("repeat").style.color=repeat?"#c4b5fd":""; render();
  }
  async function playTrack(id) {
    let t=tracks.find(x=>x.id===id) || remoteTracks.find(x=>x.id===id) || listenedTracks.find(x=>x.id===id); if(!t)return;
    rememberPlayed(t);
    if (currentObjectUrl) { URL.revokeObjectURL(currentObjectUrl); currentObjectUrl=null; }
    const isRemoteStream=!t.blob&&(t.source==="jamendo"||t.source==="audius");
    switchAudioMode(isRemoteStream);
    if(!isRemoteStream){initAudioGraph();if(audioContext&&audioContext.state==="suspended")await audioContext.resume();}
    currentId=id;
    try {
      if(t.blob){currentObjectUrl=URL.createObjectURL(t.blob);audio.src=currentObjectUrl;}
      else if(t.source==="audius"){audio.src=await resolveAudiusStream(t);}
      else if(t.url){audio.src=t.url;}
      else {throw new Error("У трека отсутствует аудиоссылка");}
      audio.load();
      updatePlayer();
      await audio.play();
    } catch(err) {
      console.error("Track playback failed:", {source:t.source,title:t.title,url:t.url,error:err});
      $("nowArtist").textContent = "Ошибка воспроизведения";
      const detail = err?.message || "Поток недоступен";
      alert("Не удалось воспроизвести «"+t.title+"». Причина: "+detail+". Попробуй другой трек или проверь подключение к источнику.");
    }
    updatePlayer();
  }
  async function refresh() { tracks=await allTracks(); render(); updatePlayer(); }
  function mapJamendoTrack(x){return {id:"jamendo:"+x.id,source:"jamendo",jamendoId:String(x.id),title:x.name||"Без названия",artist:x.artist_name||"Неизвестный исполнитель",url:x.audio,cover:x.image||x.album_image||"",liked:tracks.some(t=>t.id==="jamendo:"+x.id&&t.liked),license:x.license_ccurl||"",addedAt:Date.now()};}
  function mapAudiusTrack(x){const id=String(x.id);const artwork=x.artwork||{};return {id:"audius:"+id,source:"audius",audiusId:id,title:x.title||"Без названия",artist:x.user?.name||x.user?.handle||"Неизвестный исполнитель",url:"",cover:artwork["480x480"]||artwork["150x150"]||artwork["1000x1000"]||"",duration:Number(x.duration)||0,liked:tracks.some(t=>t.id==="audius:"+id&&t.liked),addedAt:Date.now()};}
  async function audiusRequest(path){if(!audiusApiKey)throw new Error("Audius API Key не подключён");const response=await fetch(AUDIUS_API+path,{headers:{"x-api-key":audiusApiKey}});if(!response.ok)throw new Error("Audius HTTP "+response.status);const payload=await response.json();if(payload?.data===undefined)throw new Error("Некорректный ответ Audius");return payload.data;}
  function resolveAudiusStream(track){
    if(!track?.audiusId)throw new Error("У трека Audius отсутствует ID");
    // Do not fetch the stream endpoint: it redirects to a CDN and browser fetch
    // can be blocked by CORS. Let the native audio element follow the redirect.
    return AUDIUS_API+"/tracks/"+encodeURIComponent(track.audiusId)+"/stream?app_name=Aurix";
  }
  async function searchJamendo(query) {
    const requestId=++searchRequest;remoteTracks=[];remoteStatus="loading";render();
    const params=new URLSearchParams({client_id:JAMENDO_CLIENT_ID,format:"json",limit:"20",search:query,audioformat:"mp32",imagesize:"200",type:"single albumtrack",include:"licenses"});
    const jobs=[fetch(JAMENDO_API+"?"+params.toString()).then(async r=>{if(!r.ok)throw Error("Jamendo HTTP "+r.status);const d=await r.json();if(d.headers&&d.headers.status!=="success")throw Error(d.headers.error_message||"Jamendo API error");return (d.results||[]).filter(x=>x.audio).map(mapJamendoTrack);})];
    if(audiusApiKey)jobs.push(audiusRequest("/tracks/search?"+new URLSearchParams({query,limit:"20"})).then(items=>(items||[]).map(mapAudiusTrack)));
    const results=await Promise.allSettled(jobs);if(requestId!==searchRequest)return;
    const success=results.filter(r=>r.status==="fulfilled");remoteTracks=success.flatMap(r=>r.value);remoteStatus=success.length?"done":"error";render();
    if(results.some(r=>r.status==="rejected"))console.warn("One or more music sources failed",results.filter(r=>r.status==="rejected").map(r=>r.reason));
  }
  function scheduleSearch() {
    clearTimeout(searchTimer); const query=$("search").value.trim(); remoteTracks=[]; remoteStatus="idle";
    if(activeTab!=="all"||query.length<2){searchRequest++;render();return;}
    render(); searchTimer=setTimeout(()=>searchJamendo(query),450);
  }
  function nextTrack(direction=1) {
    const pool=[...tracks,...remoteTracks.filter(r=>!tracks.some(t=>t.id===r.id))]; if(!pool.length)return; let index=pool.findIndex(t=>t.id===currentId);
    if(shuffle&&pool.length>1){let n=index;while(n===index)n=Math.floor(Math.random()*pool.length);index=n;}else index=(index+direction+pool.length)%pool.length;
    playTrack(pool[index].id);
  }
  $("addFiles").onclick=()=>$("fileInput").click();
  $("fileInput").onchange=async e=>{for(const file of e.target.files){if(!file.type.startsWith("audio/")&&!/\.(mp3|m4a|aac|wav|ogg|flac)$/i.test(file.name))continue;await saveTrack({id:uid(),title:file.name.replace(/\.[^.]+$/, ""),artist:"Локальный файл",blob:file,liked:false,addedByUser:true,addedAt:Date.now()+Math.random()});}e.target.value="";await refresh();};
  $("addUrl").onclick=()=>$("urlModal").classList.add("open"); $("cancelUrl").onclick=()=>$("urlModal").classList.remove("open");
  $("saveUrl").onclick=async()=>{
    const title=$("urlTitle").value.trim(),url=$("audioUrl").value.trim(); if(!title||!url)return alert("Укажи название и прямую ссылку на аудиофайл.");
    try{const parsed=new URL(url);if(!["http:","https:"].includes(parsed.protocol))throw new Error();}catch{return alert("Ссылка должна начинаться с https:// или http://");}
    const cover=$("coverUrl").value.trim(); if(cover){try{const parsedCover=new URL(cover);if(!["http:","https:"].includes(parsedCover.protocol))throw new Error();}catch{return alert("Ссылка на обложку должна начинаться с https:// или http://");}}
    await saveTrack({id:uid(),title,artist:$("urlArtist").value.trim()||"По ссылке",url,cover:cover||"",liked:false,addedByUser:true,addedAt:Date.now()});
    $("urlTitle").value="";$("urlArtist").value="";$("audioUrl").value="";$("coverUrl").value="";$("urlModal").classList.remove("open");await refresh();
  };
  $("search").addEventListener("input",scheduleSearch);
  $("createPlaylist").onclick=()=>{const name=prompt("Название нового плейлиста:");if(!name||!name.trim())return;playlists.push({id:uid(),name:name.trim(),trackIds:[]});savePlaylists();activeTab="playlists";activeView="collections";activePlaylist=null;document.querySelectorAll("[data-view]").forEach(x=>x.classList.toggle("active",x.dataset.view==="collections"));render();};
  document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{activeTab=b.dataset.tab;activePlaylist=null;document.querySelectorAll("[data-tab]").forEach(x=>x.classList.toggle("active",x===b));scheduleSearch();});
  $("play").onclick=()=>{if(!currentId){if(tracks[0])playTrack(tracks[0].id);return;}if(audio.paused)audio.play().catch(()=>{});else audio.pause();};
  $("prev").onclick=()=>{if(audio.currentTime>3)audio.currentTime=0;else nextTrack(-1);}; $("next").onclick=()=>nextTrack(1);
  $("shuffle").onclick=()=>{shuffle=!shuffle;updatePlayer();}; $("repeat").onclick=()=>{repeat=!repeat;updatePlayer();};
  wireAudioEvents();
  let timedLyrics=[];
  function syncLyricHighlight(){if(!timedLyrics.length)return;let active=-1;for(let i=0;i<timedLyrics.length;i++){if(timedLyrics[i].time<=audio.currentTime)active=i;}document.querySelectorAll(".lyric-line").forEach((el,i)=>el.classList.toggle("active-line",i===active));}
  const WAVE_KEY="aurix_wave_preferences_v1";
  let wavePrefs={genres:["pop","electronic","hiphop"],artists:""};
  try{wavePrefs={...wavePrefs,...JSON.parse(localStorage.getItem(WAVE_KEY)||"{}")};}catch{}
  function syncGenres(){document.querySelectorAll("[data-genre]").forEach(b=>b.classList.toggle("selected",wavePrefs.genres.includes(b.dataset.genre)));$("favoriteArtists").value=wavePrefs.artists||"";}
  function openWave(){syncGenres();$("waveModal").classList.add("open");}
  $("waveSettings").onclick=openWave;$("navWaveSettings").onclick=openWave;$("closeWave").onclick=$("cancelWave").onclick=()=>$("waveModal").classList.remove("open");
  document.querySelectorAll("[data-genre]").forEach(b=>b.onclick=()=>{const g=b.dataset.genre;wavePrefs.genres=wavePrefs.genres.includes(g)?wavePrefs.genres.filter(x=>x!==g):[...wavePrefs.genres,g];syncGenres();});
  $("saveWave").onclick=()=>{wavePrefs.artists=$("favoriteArtists").value.trim();localStorage.setItem(WAVE_KEY,JSON.stringify(wavePrefs));$("waveModal").classList.remove("open");$("waveDescription").textContent=wavePrefs.genres.length?("Жанры: "+wavePrefs.genres.join(", ")):"Подборка по популярности";};
  async function loadWave(){
    remoteStatus="loading";remoteTracks=[];render();
    const genres=wavePrefs.genres.length?wavePrefs.genres:["pop","electronic"];
    const tag=genres[Math.floor(Math.random()*genres.length)];
    const params=new URLSearchParams({client_id:JAMENDO_CLIENT_ID,format:"json",limit:"25",order:"popularity_total",tags:tag,audioformat:"mp32",imagesize:"500",include:"licenses"});
    const jobs=[fetch(JAMENDO_API+"?"+params).then(async r=>{if(!r.ok)throw Error("Jamendo HTTP "+r.status);const d=await r.json();return (d.results||[]).filter(x=>x.audio).map(mapJamendoTrack);})];
    if(audiusApiKey)jobs.push(audiusRequest("/tracks/trending?"+new URLSearchParams({time:"week",limit:"25"})).then(items=>(items||[]).map(mapAudiusTrack)));
    const results=await Promise.allSettled(jobs);remoteTracks=results.filter(r=>r.status==="fulfilled").flatMap(r=>r.value);remoteStatus=remoteTracks.length?"done":"error";activeView="for-you";document.querySelectorAll("[data-view]").forEach(b=>b.classList.toggle("active",b.dataset.view==="for-you"));render();if(remoteTracks.length){playTrack(remoteTracks[0].id);}
  }
  async function loadNew(){
    activeView="new";remoteStatus="loading";remoteTracks=[];render();
    const params=new URLSearchParams({client_id:JAMENDO_CLIENT_ID,format:"json",limit:"25",order:"releasedate_desc",audioformat:"mp32",imagesize:"500",include:"licenses"});
    const jobs=[fetch(JAMENDO_API+"?"+params).then(async r=>{if(!r.ok)throw Error("Jamendo HTTP "+r.status);const d=await r.json();return (d.results||[]).filter(x=>x.audio).map(mapJamendoTrack);})];
    if(audiusApiKey)jobs.push(audiusRequest("/tracks/latest?limit=25").then(items=>(items||[]).map(mapAudiusTrack)));
    const results=await Promise.allSettled(jobs);remoteTracks=results.filter(r=>r.status==="fulfilled").flatMap(r=>r.value);remoteStatus=remoteTracks.length?"done":"error";render();
  }
  $("startWave").onclick=loadWave;$("refreshWave").onclick=loadWave;
  document.querySelectorAll("[data-view]").forEach(b=>b.onclick=()=>{activeView=b.dataset.view;activeTab=activeView==="library"?"all":"all";activePlaylist=null;document.querySelectorAll("[data-view]").forEach(x=>x.classList.toggle("active",x===b));document.querySelectorAll("[data-nav]").forEach(x=>x.classList.toggle("active",x.dataset.nav===activeView));if(activeView==="new")loadNew();else render();});
  document.querySelectorAll("[data-nav]").forEach(b=>b.onclick=()=>{const v=b.dataset.nav;if(v==="search"){$("search").focus();window.scrollTo({top:300,behavior:"smooth"});return;}activeView=v;document.querySelectorAll("[data-view]").forEach(x=>x.classList.toggle("active",x.dataset.view===v));document.querySelectorAll("[data-nav]").forEach(x=>x.classList.toggle("active",x===b));render();});
  $("miniPlayer").onclick=e=>{if(e.target.closest("button"))return;if(currentId)$("fullPlayer").classList.add("open");};
  $("nowArt").onclick=()=>$("fullPlayer").classList.add("open");
  $("closeFull").onclick=()=>$("fullPlayer").classList.remove("open");
  $("miniPrev").onclick=()=>nextTrack(-1);$("miniNext").onclick=()=>nextTrack(1);
  $("fullPlay").onclick=()=>$("play").click();
  $("fullSeek").oninput=e=>{if(audio.duration)audio.currentTime=Number(e.target.value)/1000*audio.duration;};

  syncVolume();$("volumeSlider").addEventListener("input",e=>setVolume(e.target.value));$("fullVolumeSlider").addEventListener("input",e=>setVolume(e.target.value));$("volumeIcon").addEventListener("click",()=>setVolume(audio.volume>0?0:80));
  $("eqEnabled").addEventListener("change",e=>{audioSettings.enabled=e.target.checked;initAudioGraph();applyEqualizer();saveAudioSettings();});
  document.querySelectorAll("[data-band]").forEach(el=>el.addEventListener("input",e=>{const i=Number(e.target.dataset.band);audioSettings.bands[i]=Number(e.target.value);$("eqValue"+i).textContent=audioSettings.bands[i]+" dB";initAudioGraph();applyEqualizer();document.querySelectorAll(".eq-preset").forEach(b=>b.classList.toggle("active",b.dataset.preset===currentPreset()));saveAudioSettings();}));
  document.querySelectorAll(".eq-preset").forEach(b=>b.addEventListener("click",()=>{audioSettings.bands=[...EQ_PRESETS[b.dataset.preset]];audioSettings.enabled=true;initAudioGraph();applyEqualizer();syncEqualizerUI();saveAudioSettings();}));
  $("eqReset").onclick=()=>{audioSettings.bands=[0,0,0,0,0];audioSettings.enabled=true;initAudioGraph();applyEqualizer();syncEqualizerUI();saveAudioSettings();};
  $("closeEqualizer").onclick=$("closeEqDone").onclick=()=>$("equalizerModal").classList.remove("open");$("equalizerModal").addEventListener("click",e=>{if(e.target===$("equalizerModal"))$("equalizerModal").classList.remove("open");});document.querySelectorAll('[data-nav="equalizer"]').forEach(b=>b.addEventListener("click",openEqualizer));
  // Audius API connection settings
  function syncSourceSettings(){$("audiusApiKey").value=audiusApiKey;$("audiusConnectionStatus").textContent=audiusApiKey?"API Key сохранён на этом устройстве":"Не подключён · нужен бесплатный API Key";$("audiusConnectionStatus").classList.toggle("connected",!!audiusApiKey);}
  function openSources(){$("sourcesModal").classList.add("open");syncSourceSettings();}
  $("navSources").onclick=openSources;$("sourcesButtonTop").onclick=openSources;$("closeSources").onclick=()=>$("sourcesModal").classList.remove("open");
  $("sourcesModal").addEventListener("click",e=>{if(e.target===$("sourcesModal"))$("sourcesModal").classList.remove("open");});
  $("saveAudiusKey").onclick=()=>{const key=$("audiusApiKey").value.trim();if(!key){alert("Вставь Audius API Key. Bearer Token и API Secret не подходят.");return;}audiusApiKey=key;localStorage.setItem(AUDIUS_KEY_STORAGE,key);syncSourceSettings();$("sourcesModal").classList.remove("open");if($("search").value.trim().length>=2)scheduleSearch();else alert("Audius подключён. Теперь поиск будет обращаться к Jamendo и Audius.");};
  $("clearAudiusKey").onclick=()=>{audiusApiKey="";localStorage.removeItem(AUDIUS_KEY_STORAGE);syncSourceSettings();};
  syncSourceSettings();
  async function loadLyrics(){
    const t=current();if(!t)return;
    $("lyricsScreen").classList.add("open");$("lyricsTrack").textContent=t.title;$("lyricsArtist").textContent=t.artist||"AURIX LYRICS";$("lyricsText").textContent="Ищем текст песни…";
    $("lyricsBackdrop").style.backgroundImage=t.cover?`url("${t.cover}")`:"none";
    try{
      const u=new URL("https://lrclib.net/api/get");u.searchParams.set("track_name",t.title);u.searchParams.set("artist_name",t.artist||"");
      let r=await fetch(u),d=r.ok?await r.json():null;
      if(!d){const q=new URL("https://lrclib.net/api/search");q.searchParams.set("track_name",t.title);q.searchParams.set("artist_name",t.artist||"");r=await fetch(q);if(!r.ok)throw Error("not found");const results=await r.json();d=results[0];}
      if(!d)throw Error("empty");const raw=d.syncedLyrics||d.plainLyrics;if(!raw)throw Error("empty");
      timedLyrics=[];const lines=raw.split("\n").filter(Boolean);
      lines.forEach(line=>{const m=line.match(/^\[(\d{2}):(\d{2})(?:[.:](\d{1,3}))?\](.*)$/);if(m){const frac=m[3]?Number("0."+m[3]):0;timedLyrics.push({time:Number(m[1])*60+Number(m[2])+frac,text:m[4].trim()});}else if(!/^\[[^\]]+\]$/.test(line))timedLyrics.push({time:null,text:line.replace(/^\[[^\]]+\]/,"").trim()});});
      $("lyricsText").innerHTML=timedLyrics.map(x=>`<span class="lyric-line">${safe(x.text)}</span>`).join("");syncLyricHighlight();
    }catch{timedLyrics=[];$("lyricsText").textContent="Текст для этой композиции не найден в LRCLIB.";}
  }
  $("openLyrics").onclick=loadLyrics;$("closeLyrics").onclick=()=>$("lyricsScreen").classList.remove("open");
  $("fullLike").onclick=async()=>{const t=current();if(!t)return;t.liked=!t.liked;await saveTrack(t);await refresh();};
  $("fullQueue").onclick=()=>{$("fullPlayer").classList.remove("open");activeView="library";render();};
  $("search").addEventListener("focus",()=>{activeView="for-you";});
  (async()=>{try{db=await openDB();await refresh();}catch(e){$("trackList").innerHTML='<div class="empty">Браузер не разрешил локальное хранилище. Открой приложение в актуальном Telegram или браузере.</div>';}})();
})();
