(() => {
  const tg = window.Telegram?.WebApp;
  if (tg) { tg.ready(); tg.expand(); }
  const $ = id => document.getElementById(id);
  const audio = $("audio");
  const DB_NAME = "aurix_music_db", STORE = "tracks";
  let db, tracks = [], currentId = null, currentObjectUrl = null;
  let activeTab = "all", shuffle = false, repeat = false, activePlaylist = null;
  const PLAYLIST_KEY = "aurix_playlists_v1";
  let playlists = [];
  try { playlists = JSON.parse(localStorage.getItem(PLAYLIST_KEY) || "[]"); } catch { playlists = []; }
  function savePlaylists() { localStorage.setItem(PLAYLIST_KEY, JSON.stringify(playlists)); }

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, {keyPath:"id"});
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  function allTracks() {
    return new Promise((resolve, reject) => {
      const req = db.transaction(STORE).objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result.sort((a,b) => a.addedAt-b.addedAt));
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
  const current = () => tracks.find(t => t.id === currentId);
  function visibleTracks() {
    const q = $("search").value.trim().toLowerCase();
    return tracks.filter(t =>
      (activeTab !== "liked" || t.liked) &&
      (activeTab !== "playlist" || (activePlaylist && activePlaylist.trackIds.includes(t.id))) &&
      (!q || (t.title+" "+t.artist).toLowerCase().includes(q)));
  }
  function render() {
    const list = $("trackList"), shown = visibleTracks();
    $("pageTitle").textContent = activeTab === "liked" ? "Избранное" : activeTab === "playlists" ? "Плейлисты" : activeTab === "playlist" ? activePlaylist?.name || "Плейлист" : "Медиатека";
    $("listTitle").textContent = activeTab === "liked" ? "Любимые треки" : activeTab === "playlists" ? "Твои подборки" : "Треки";
    $("trackCount").textContent = activeTab === "playlists" ? playlists.length + " плейлистов" : shown.length + " треков";
    list.innerHTML = "";
    if (activeTab === "playlists") {
      if (!playlists.length) {
        list.innerHTML = '<div class="empty">Плейлистов пока нет.<br>Нажми «＋ Плейлист», чтобы создать первый.</div>';
        return;
      }
      playlists.forEach(pl => {
        const row = document.createElement("div");
        row.className = "track";
        row.innerHTML = `<div class="art">♫</div><div class="track-info"><div class="track-title">${safe(pl.name)}</div><div class="track-sub">${pl.trackIds.length} треков</div></div><div class="track-actions"><button class="icon-btn open-pl" title="Открыть">›</button><button class="icon-btn del-pl" title="Удалить плейлист">×</button></div>`;
        row.querySelector(".open-pl").onclick = () => { activePlaylist=pl; activeTab="playlist"; document.querySelectorAll("[data-tab]").forEach(x=>x.classList.toggle("active",x.dataset.tab==="playlists")); render(); };
        row.querySelector(".del-pl").onclick = () => { if(confirm(`Удалить плейлист «${pl.name}»?`)){ playlists=playlists.filter(x=>x.id!==pl.id); savePlaylists(); render(); } };
        row.addEventListener("click", e => { if(!e.target.closest("button")) { activePlaylist=pl; activeTab="playlist"; render(); } });
        list.appendChild(row);
      });
      return;
    }
    if (!shown.length) {
      list.innerHTML = `<div class="empty">${tracks.length ? "Здесь пока нет подходящих треков." : "Твоя медиатека пока пуста.<br>Нажми «Добавить музыку», чтобы загрузить аудиофайлы."}</div>`;
      return;
    }
    shown.forEach(t => {
      const row = document.createElement("div");
      row.className = "track" + (t.id===currentId ? " current" : "");
      row.innerHTML = `<div class="art">♫</div><div class="track-info"><div class="track-title">${safe(t.title)}</div><div class="track-sub">${safe(t.artist || "Неизвестный исполнитель")}</div></div><div class="track-actions"><button class="icon-btn like" title="В избранное">${t.liked ? "♥" : "♡"}</button><button class="icon-btn add-pl" title="Добавить в плейлист">＋</button><button class="icon-btn remove" title="Удалить">···</button></div>`;
      row.addEventListener("click", e => { if (e.target.closest("button")) return; playTrack(t.id); });
      row.querySelector(".like").addEventListener("click", async () => { t.liked=!t.liked; await saveTrack(t); render(); });
      row.querySelector(".add-pl").addEventListener("click", () => {
        if (!playlists.length) return alert("Сначала создай плейлист кнопкой «＋ Плейлист».");
        const names = playlists.map((p,i)=>`${i+1}. ${p.name}`).join("\\n");
        const answer = prompt("Введи номер плейлиста:\\n"+names);
        const index = Number(answer)-1;
        if (Number.isInteger(index) && playlists[index]) {
          if (!playlists[index].trackIds.includes(t.id)) playlists[index].trackIds.push(t.id);
          savePlaylists(); alert("Добавлено в «"+playlists[index].name+"».");
        }
      });
      row.querySelector(".remove").addEventListener("click", async () => {
        if (!confirm(`Удалить «${t.title}» из Aurix?`)) return;
        if (currentId===t.id) { audio.pause(); audio.removeAttribute("src"); currentId=null; updatePlayer(); }
        await deleteTrack(t.id); await refresh();
      });
      list.appendChild(row);
    });
  }
  function updatePlayer() {
    const t=current();
    $("nowTitle").textContent=t ? t.title : "Выбери трек";
    $("nowArtist").textContent=t ? (t.artist || "Неизвестный исполнитель") : "Aurix Player";
    $("nowArt").textContent="♫";
    $("play").textContent=audio.paused ? "▶" : "Ⅱ";
    $("shuffle").style.color=shuffle ? "#c4b5fd" : "";
    $("repeat").style.color=repeat ? "#c4b5fd" : "";
    render();
  }
  async function playTrack(id) {
    const t=tracks.find(x=>x.id===id); if (!t) return;
    if (currentObjectUrl) { URL.revokeObjectURL(currentObjectUrl); currentObjectUrl=null; }
    currentId=id;
    if (t.blob) { currentObjectUrl=URL.createObjectURL(t.blob); audio.src=currentObjectUrl; }
    else audio.src=t.url;
    updatePlayer();
    try { await audio.play(); } catch(err) { alert("Не удалось воспроизвести этот файл. Проверь формат или прямую ссылку на аудио."); }
    updatePlayer();
  }
  async function refresh() { tracks=await allTracks(); render(); updatePlayer(); }
  function nextTrack(direction=1) {
    if (!tracks.length) return;
    const pool=tracks;
    let index=pool.findIndex(t=>t.id===currentId);
    if (shuffle && pool.length>1) {
      let n=index; while(n===index) n=Math.floor(Math.random()*pool.length);
      index=n;
    } else index=(index+direction+pool.length)%pool.length;
    playTrack(pool[index].id);
  }

  $("addFiles").onclick=()=>$("fileInput").click();
  $("fileInput").onchange=async e=>{
    for (const file of e.target.files) {
      if (!file.type.startsWith("audio/") && !/\.(mp3|m4a|aac|wav|ogg|flac)$/i.test(file.name)) continue;
      await saveTrack({id:uid(),title:file.name.replace(/\.[^.]+$/,""),artist:"Локальный файл",blob:file,liked:false,addedAt:Date.now()+Math.random()});
    }
    e.target.value=""; await refresh();
  };
  $("addUrl").onclick=()=>$("urlModal").classList.add("open");
  $("cancelUrl").onclick=()=>$("urlModal").classList.remove("open");
  $("saveUrl").onclick=async()=>{
    const title=$("urlTitle").value.trim(), url=$("audioUrl").value.trim();
    if (!title || !url) return alert("Укажи название и прямую ссылку на аудиофайл.");
    try { const parsed=new URL(url); if (!["http:","https:"].includes(parsed.protocol)) throw new Error(); }
    catch { return alert("Ссылка должна начинаться с https:// или http://"); }
    await saveTrack({id:uid(),title,artist:$("urlArtist").value.trim()||"По ссылке",url,liked:false,addedAt:Date.now()});
    $("urlTitle").value=""; $("urlArtist").value=""; $("audioUrl").value="";
    $("urlModal").classList.remove("open"); await refresh();
  };
  $("search").addEventListener("input",render);
  $("createPlaylist").onclick=()=>{
    const name=prompt("Название нового плейлиста:");
    if(!name || !name.trim()) return;
    playlists.push({id:uid(),name:name.trim(),trackIds:[]}); savePlaylists();
    activeTab="playlists"; activePlaylist=null;
    document.querySelectorAll("[data-tab]").forEach(x=>x.classList.toggle("active",x.dataset.tab==="playlists"));
    render();
  };
  document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{
    activeTab=b.dataset.tab; activePlaylist=null;
    document.querySelectorAll("[data-tab]").forEach(x=>x.classList.toggle("active",x===b));
    render();
  });
  $("play").onclick=()=>{ if (!currentId) { if(tracks[0]) playTrack(tracks[0].id); return; } if(audio.paused) audio.play().catch(()=>{}); else audio.pause(); };
  $("prev").onclick=()=>{ if(audio.currentTime>3) audio.currentTime=0; else nextTrack(-1); };
  $("next").onclick=()=>nextTrack(1);
  $("shuffle").onclick=()=>{shuffle=!shuffle;updatePlayer();};
  $("repeat").onclick=()=>{repeat=!repeat;updatePlayer();};
  $("seek").oninput=e=>{if(audio.duration)audio.currentTime=(Number(e.target.value)/1000)*audio.duration;};
  audio.ontimeupdate=()=>{
    $("currentTime").textContent=fmt(audio.currentTime);
    $("duration").textContent=fmt(audio.duration);
    if(audio.duration) $("seek").value=String(audio.currentTime/audio.duration*1000);
  };
  audio.onplay=updatePlayer; audio.onpause=updatePlayer;
  audio.onended=()=>{ if(repeat){audio.currentTime=0;audio.play();} else nextTrack(1); };
  audio.onerror=()=>{ if(currentId) $("nowArtist").textContent="Не удалось загрузить аудио"; };
  (async()=>{ try { db=await openDB(); await refresh(); } catch(e) { $("trackList").innerHTML='<div class="empty">Браузер не разрешил локальное хранилище. Открой приложение в актуальном Telegram или браузере.</div>'; } })();
})();
