(() => {
  const tg = window.Telegram?.WebApp;
  if (tg) { tg.ready(); tg.expand(); }
  const $ = id => document.getElementById(id);
  const audio = $("audio");
  const DB_NAME = "aurix_music_db", STORE = "tracks";
  const JAMENDO_CLIENT_ID = "ec2048db";
  const JAMENDO_API = "https://api.jamendo.com/v3.0/tracks/";
  let db, tracks = [], remoteTracks = [], currentId = null, currentObjectUrl = null;
  let activeTab = "all", shuffle = false, repeat = false, activePlaylist = null;
  let searchTimer = null, searchRequest = 0, remoteStatus = "idle";
  const PLAYLIST_KEY = "aurix_playlists_v1";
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
  const current = () => tracks.find(t => t.id === currentId) || remoteTracks.find(t => t.id === currentId);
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
      const saved={...t,addedAt:Date.now(),liked:!!t.liked};
      tracks.push(saved); return saveTrack(saved);
    }
    return Promise.resolve();
  }
  function renderTrackRow(t, isOnline=false) {
    const row = document.createElement("div");
    row.className = "track" + (t.id===currentId ? " current" : "");
    const sourceLabel=isOnline ? "Jamendo · онлайн-каталог" : (t.source==="jamendo" ? "Jamendo" : (t.artist || "Локальный файл"));
    row.innerHTML = `<div class="art">♫</div><div class="track-info"><div class="track-title">${safe(t.title)}</div><div class="track-sub">${safe(sourceLabel)}</div></div><div class="track-actions"><button class="icon-btn like" title="В избранное">${t.liked ? "♥" : "♡"}</button><button class="icon-btn add-pl" title="Добавить в плейлист">＋</button>${isOnline ? '<button class="icon-btn save-online" title="Сохранить в медиатеку">↓</button>' : '<button class="icon-btn remove" title="Удалить">···</button>'}</div>`;
    if (t.cover) setArtwork(row.querySelector(".art"), t.cover);
    row.addEventListener("click", e => { if (e.target.closest("button")) return; playTrack(t.id); });
    row.querySelector(".like").addEventListener("click", async () => {
      if (isOnline) { const saved={...t,liked:true,addedAt:Date.now()}; await saveTrack(saved); await refresh(); }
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
    const removeButton=row.querySelector(".remove");
    if (removeButton) removeButton.addEventListener("click", async () => {
      if (!confirm(`Удалить «${t.title}» из Aurix?`)) return;
      if (currentId===t.id) { audio.pause(); audio.removeAttribute("src"); currentId=null; updatePlayer(); }
      await deleteTrack(t.id); await refresh();
    });
    $("trackList").appendChild(row);
  }
  function render() {
    const list = $("trackList"), shown = visibleTracks(), q=$("search").value.trim();
    $("pageTitle").textContent = activeTab === "liked" ? "Избранное" : activeTab === "playlists" ? "Плейлисты" : activeTab === "playlist" ? activePlaylist?.name || "Плейлист" : "Медиатека";
    $("listTitle").textContent = activeTab === "playlists" ? "Твои подборки" : "Треки";
    $("trackCount").textContent = activeTab === "playlists" ? playlists.length + " плейлистов" : shown.length + (activeTab==="all" && q.length>=2 ? " в медиатеке · "+remoteTracks.length+" онлайн" : " треков");
    list.innerHTML = "";
    if (activeTab === "playlists") {
      if (!playlists.length) { list.innerHTML = '<div class="empty">Плейлистов пока нет.<br>Нажми «＋ Плейлист», чтобы создать первый.</div>'; return; }
      playlists.forEach(pl => {
        const row = document.createElement("div"); row.className = "track";
        row.innerHTML = `<div class="art">♫</div><div class="track-info"><div class="track-title">${safe(pl.name)}</div><div class="track-sub">${pl.trackIds.length} треков</div></div><div class="track-actions"><button class="icon-btn open-pl" title="Открыть">›</button><button class="icon-btn del-pl" title="Удалить плейлист">×</button></div>`;
        row.querySelector(".open-pl").onclick = () => { activePlaylist=pl; activeTab="playlist"; document.querySelectorAll("[data-tab]").forEach(x=>x.classList.toggle("active",x.dataset.tab==="playlists")); render(); };
        row.querySelector(".del-pl").onclick = () => { if(confirm(`Удалить плейлист «${pl.name}»?`)){ playlists=playlists.filter(x=>x.id!==pl.id); savePlaylists(); render(); } };
        row.addEventListener("click", e => { if(!e.target.closest("button")) { activePlaylist=pl; activeTab="playlist"; render(); } }); list.appendChild(row);
      }); return;
    }
    if (shown.length) { if (activeTab==="all" && q.length>=2) addSectionTitle("В твоей медиатеке"); shown.forEach(t=>renderTrackRow(t,false)); }
    const onlineVisible=activeTab==="all" && q.length>=2;
    if (onlineVisible) {
      addSectionTitle("Онлайн-каталог Jamendo");
      if (remoteStatus==="loading") { const el=document.createElement("div"); el.className="empty"; el.textContent="Ищем музыку в Jamendo…"; list.appendChild(el); }
      else if (remoteStatus==="error") { const el=document.createElement("div"); el.className="empty"; el.textContent="Не удалось загрузить каталог. Проверь интернет и попробуй ещё раз."; list.appendChild(el); }
      else if (remoteStatus==="done" && !remoteTracks.length) { const el=document.createElement("div"); el.className="empty"; el.textContent="В Jamendo ничего не найдено по этому запросу."; list.appendChild(el); }
      else remoteTracks.forEach(t=>renderTrackRow(t,true));
    }
    if (!shown.length && !onlineVisible) list.innerHTML = `<div class="empty">${tracks.length ? "Здесь пока нет подходящих треков." : "Твоя медиатека пока пуста.<br>Нажми «Добавить музыку», чтобы загрузить аудиофайлы."}</div>`;
    else if (!shown.length && onlineVisible && remoteStatus==="idle") { const el=document.createElement("div"); el.className="empty"; el.textContent="Локальных совпадений нет. Ищем в онлайн-каталоге…"; list.appendChild(el); }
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
    setArtwork($("nowArt"),t&&t.cover); applyCoverTheme(t&&t.cover); $("play").textContent=audio.paused?"▶":"Ⅱ";
    $("shuffle").style.color=shuffle?"#c4b5fd":""; $("repeat").style.color=repeat?"#c4b5fd":""; render();
  }
  async function playTrack(id) {
    let t=tracks.find(x=>x.id===id) || remoteTracks.find(x=>x.id===id); if(!t)return;
    if (t.source==="jamendo" && !tracks.some(x=>x.id===id)) { await ensureTrackSaved(t); }
    if (currentObjectUrl) { URL.revokeObjectURL(currentObjectUrl); currentObjectUrl=null; }
    currentId=id; if(t.blob){currentObjectUrl=URL.createObjectURL(t.blob);audio.src=currentObjectUrl;} else audio.src=t.url;
    updatePlayer(); try { await audio.play(); } catch(err) { alert("Не удалось воспроизвести этот трек. Возможно, поток временно недоступен."); } updatePlayer();
  }
  async function refresh() { tracks=await allTracks(); render(); updatePlayer(); }
  async function searchJamendo(query) {
    const requestId=++searchRequest; remoteTracks=[]; remoteStatus="loading"; render();
    const params=new URLSearchParams({client_id:JAMENDO_CLIENT_ID,format:"json",limit:"20",search:query,audioformat:"mp32",imagesize:"200",type:"single albumtrack",include:"licenses"});
    try {
      const response=await fetch(JAMENDO_API+"?"+params.toString()); if(!response.ok) throw new Error("HTTP "+response.status);
      const data=await response.json(); if(requestId!==searchRequest)return;
      if(data.headers && data.headers.status!=="success") throw new Error(data.headers.error_message||"Jamendo API error");
      remoteTracks=(data.results||[]).filter(x=>x.audio).map(x=>({id:"jamendo:"+x.id,source:"jamendo",jamendoId:String(x.id),title:x.name||"Без названия",artist:x.artist_name||"Неизвестный исполнитель",url:x.audio,cover:x.image||x.album_image||"",liked:tracks.some(t=>t.id==="jamendo:"+x.id&&t.liked),license:x.license_ccurl||"",addedAt:Date.now()}));
      remoteStatus="done"; render();
    } catch(err) { if(requestId!==searchRequest)return; console.warn("Jamendo search failed",err); remoteStatus="error"; remoteTracks=[]; render(); }
  }
  function scheduleSearch() {
    clearTimeout(searchTimer); const query=$("search").value.trim(); remoteTracks=[]; remoteStatus="idle";
    if(activeTab!=="all"||query.length<2){searchRequest++;render();return;}
    render(); searchTimer=setTimeout(()=>searchJamendo(query),450);
  }
  function nextTrack(direction=1) {
    if (!tracks.length) return; const pool=tracks; let index=pool.findIndex(t=>t.id===currentId);
    if(shuffle&&pool.length>1){let n=index;while(n===index)n=Math.floor(Math.random()*pool.length);index=n;}else index=(index+direction+pool.length)%pool.length;
    playTrack(pool[index].id);
  }
  $("playMyPlaylist").onclick=()=>{
    if(!tracks.length){alert("Сначала добавь музыку в свою медиатеку.");return;}
    if(currentId&&!audio.paused){audio.pause();return;} if(currentId&&audio.paused){audio.play().catch(()=>alert("Не удалось продолжить воспроизведение."));return;} playTrack(tracks[0].id);
  };
  $("addFiles").onclick=()=>$("fileInput").click();
  $("fileInput").onchange=async e=>{for(const file of e.target.files){if(!file.type.startsWith("audio/")&&!/\.(mp3|m4a|aac|wav|ogg|flac)$/i.test(file.name))continue;await saveTrack({id:uid(),title:file.name.replace(/\.[^.]+$/, ""),artist:"Локальный файл",blob:file,liked:false,addedAt:Date.now()+Math.random()});}e.target.value="";await refresh();};
  $("addUrl").onclick=()=>$("urlModal").classList.add("open"); $("cancelUrl").onclick=()=>$("urlModal").classList.remove("open");
  $("saveUrl").onclick=async()=>{
    const title=$("urlTitle").value.trim(),url=$("audioUrl").value.trim(); if(!title||!url)return alert("Укажи название и прямую ссылку на аудиофайл.");
    try{const parsed=new URL(url);if(!["http:","https:"].includes(parsed.protocol))throw new Error();}catch{return alert("Ссылка должна начинаться с https:// или http://");}
    const cover=$("coverUrl").value.trim(); if(cover){try{const parsedCover=new URL(cover);if(!["http:","https:"].includes(parsedCover.protocol))throw new Error();}catch{return alert("Ссылка на обложку должна начинаться с https:// или http://");}}
    await saveTrack({id:uid(),title,artist:$("urlArtist").value.trim()||"По ссылке",url,cover:cover||"",liked:false,addedAt:Date.now()});
    $("urlTitle").value="";$("urlArtist").value="";$("audioUrl").value="";$("coverUrl").value="";$("urlModal").classList.remove("open");await refresh();
  };
  $("search").addEventListener("input",scheduleSearch);
  $("createPlaylist").onclick=()=>{const name=prompt("Название нового плейлиста:");if(!name||!name.trim())return;playlists.push({id:uid(),name:name.trim(),trackIds:[]});savePlaylists();activeTab="playlists";activePlaylist=null;document.querySelectorAll("[data-tab]").forEach(x=>x.classList.toggle("active",x.dataset.tab==="playlists"));render();};
  document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{activeTab=b.dataset.tab;activePlaylist=null;document.querySelectorAll("[data-tab]").forEach(x=>x.classList.toggle("active",x===b));scheduleSearch();});
  $("play").onclick=()=>{if(!currentId){if(tracks[0])playTrack(tracks[0].id);return;}if(audio.paused)audio.play().catch(()=>{});else audio.pause();};
  $("prev").onclick=()=>{if(audio.currentTime>3)audio.currentTime=0;else nextTrack(-1);}; $("next").onclick=()=>nextTrack(1);
  $("shuffle").onclick=()=>{shuffle=!shuffle;updatePlayer();}; $("repeat").onclick=()=>{repeat=!repeat;updatePlayer();};
  $("seek").oninput=e=>{if(audio.duration)audio.currentTime=(Number(e.target.value)/1000)*audio.duration;};
  audio.ontimeupdate=()=>{$("currentTime").textContent=fmt(audio.currentTime);$("duration").textContent=fmt(audio.duration);if(audio.duration)$("seek").value=String(audio.currentTime/audio.duration*1000);};
  audio.onplay=updatePlayer; audio.onpause=updatePlayer; audio.onended=()=>{if(repeat){audio.currentTime=0;audio.play();}else nextTrack(1);};
  audio.onerror=()=>{if(currentId)$("nowArtist").textContent="Не удалось загрузить аудио";};
  (async()=>{try{db=await openDB();await refresh();}catch(e){$("trackList").innerHTML='<div class="empty">Браузер не разрешил локальное хранилище. Открой приложение в актуальном Telegram или браузере.</div>';}})();
})();
