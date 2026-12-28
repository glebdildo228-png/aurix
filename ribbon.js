(()=>{
function ribbon(index){
 let lines='';
 for(let i=0;i<34;i++){
   let d="",v=i/33;
   for(let x=0;x<=900;x+=5){
     const u=x/900, pos=u*2*Math.PI;
     const env=.21+.79*Math.pow(Math.sin(pos),2);
     const z= Math.sin(pos*(index?1.52:1.75)+v*1.7+(index?1.4:-.7));
     const y=151+env*((index?78:94)*z+(v-.5)*68)+21*Math.sin(pos*2.7+v+index*3);
     d+=(x===0?'M':'L')+x+' '+Math.round(y*10)/10;
   }
   lines+='<path stroke-opacity="'+(.09+.65*Math.pow(Math.abs(v-.5)*2,3)).toFixed(2)+'" d="'+d+'"/>';
 }
 return '<g class="strand" fill="none" stroke="url(#spectrum)" stroke-width="1.25">'+lines+'</g>';
}
const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 300" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="spectrum"><stop stop-color="var(--glow)"/><stop offset=".44" stop-color="var(--shine)"/><stop offset=".67" stop-color="var(--ink)"/><stop offset="1" stop-color="var(--shine)"/></linearGradient></defs>'+ribbon(0)+ribbon(1)+'</svg>';
document.getElementById("ribbon").innerHTML=svg;
})();
