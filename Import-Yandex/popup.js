document.getElementById("run").onclick=async()=>{
  const [tab]=await chrome.tabs.query({currentWindow:true,active:true});
  try{
    if(!/^https:\/\/music\.yandex\.(ru|com|by|kz|uz|com\.tr)\//i.test(tab.url))throw Error();
    await chrome.scripting.executeScript({target:{tabId:tab.id},files:["collect.js"]});
    window.close();
  }catch{document.getElementById("msg").textContent="Перейди на страницу плейлиста или альбома на music.yandex.ru и нажми ещё раз."}
};
