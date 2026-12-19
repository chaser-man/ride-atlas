'use strict';
const $=id=>document.getElementById(id);
const intl=new Intl.NumberFormat('en-US',{maximumFractionDigits:0});
const mi1=new Intl.NumberFormat('en-US',{minimumFractionDigits:1,maximumFractionDigits:1});
const short=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
const month=new Intl.DateTimeFormat('en-US',{month:'long',timeZone:'UTC'});
const date=s=>new Date(s+'T00:00:00Z');
const miles=WRAPPED.meters/1609.344, hours=Math.round(WRAPPED.seconds/3600);
const motion=matchMedia('(prefers-reduced-motion: reduce)');
const slides=[...document.querySelectorAll('.slide')], dots=[...document.querySelectorAll('.progress button')];
const set=(id,label)=>{$(id).textContent=label;};
set('total-miles',intl.format(miles));
set('ride-count',intl.format(WRAPPED.rides));
set('ride-hours',intl.format(hours)+' h');
set('source-date',short.format(date(WRAPPED.asof)));
set('map-date',short.format(date(WRAPPED.mapAsOf)));
set('long-mile',mi1.format(WRAPPED.longMeters/1609.344));
set('long-date',short.format(date(WRAPPED.longDate))+', 2026');
set('week-mile',mi1.format(WRAPPED.weekMeters/1609.344));
set('week-date',short.format(date(WRAPPED.week))+'–'+short.format(date(WRAPPED.weekEnd)));
set('week-rides',WRAPPED.weekRides+' rides');
set('share-miles',intl.format(miles));
set('share-rides',WRAPPED.rides+' RIDES');
set('share-hours',hours+' HOURS');
const peak=Math.max(...WRAPPED.months);
WRAPPED.months.forEach((v,i)=>{
  const bar=document.createElement('span');
  bar.className='month-bar'+(v===peak?' peak':'');
  const name=month.format(new Date(Date.UTC(2026,i,1)));
  bar.style.setProperty('--bar',String(100*v/peak)+'%');
  bar.style.setProperty('--delay',(i*45)+'ms');
  bar.title=name+': '+intl.format(v/1609.344)+' miles';
  bar.setAttribute('role','img');bar.setAttribute('aria-label',bar.title);
  $('month-bars').append(bar);
});
let page=0,counter=0;
function countUp(){
  cancelAnimationFrame(counter);
  if(motion.matches){set('total-miles',intl.format(miles));return;}
  const begin=performance.now();
  function tick(now){
    const p=Math.min(1,(now-begin)/1200);
    set('total-miles',intl.format(miles*(1-(1-p)**3)));
    if(p<1)counter=requestAnimationFrame(tick);
  }
  counter=requestAnimationFrame(tick);
}
function show(n,focus=true){
  if(n<0||n>=slides.length)return;
  if(page===3&&n!==3)stopMap();
  cancelAnimationFrame(counter);
  page=n;
  for(let i=0;i<slides.length;i++){
    slides[i].hidden=i!==page;slides[i].classList.toggle('enter',i===page);
    if(i===page)dots[i].setAttribute('aria-current','step');else dots[i].removeAttribute('aria-current');
    dots[i].classList.toggle('is-past',i<page);
  }
  $('back').disabled=page===0;
  set('next',page===4?'Start over ↻':'Next →');
  set('story-index',String(page+1).padStart(2,'0')+' / 05');
  if(focus)slides[page].querySelector('h1,h2').focus({preventScroll:true});
  if(page===0)countUp();
  if(page===3)loadMap();
}
$('back').onclick=()=>show(page-1);
$('next').onclick=()=>show(page===4?0:page+1);
dots.forEach((d,i)=>d.onclick=()=>show(i));
document.addEventListener('keydown',e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||!['ArrowLeft','ArrowRight'].includes(e.key))return;
  e.preventDefault();show(page+(e.key==='ArrowLeft'?-1:1));
});
let finger=null;
$('story').addEventListener('touchstart',e=>{
  if(e.touches.length===1&&!e.target.closest('button,a'))finger=[e.touches[0].clientX,e.touches[0].clientY];
},{passive:true});
$('story').addEventListener('touchcancel',()=>{finger=null;});
$('story').addEventListener('touchend',e=>{
  if(!finger)return;
  const touch=e.changedTouches[0], dx=touch.clientX-finger[0],dy=touch.clientY-finger[1];
  finger=null;
  if(Math.abs(dx)>38&&Math.abs(dx)>Math.abs(dy)*1.45)show(page+(dx<0?1:-1),false);
},{passive:true});

const YEAR=Date.UTC(2026,0,1), DAY=86400000, lastDay=(date(WRAPPED.mapAsOf).getTime()-YEAR)/DAY;
const canvas=$('route-canvas'), ctx=canvas.getContext('2d'), mapButton=$('reveal');
let routeRequest=null, tracks=null, paths=[], paintFrom=0, mapDay=0, frame=0, running=false, lastLabel='';
let logicalW=0,logicalH=0;
function decode(str){
  let lat=0,lng=0,val=0,bits=0,isLat=true;
  const pairs=[];
  for(let i=0;i<str.length;i++){
    const b=str.charCodeAt(i)-63;
    val|=(b&31)<<bits;
    if(b>=32){bits+=5;continue;}
    const delta=(val&1)?~(val>>1):val>>1;
    if(isLat)lat+=delta;else{lng+=delta;pairs.push([lng/1e5,lat/1e5]);}
    isLat=!isLat;bits=val=0;
  }
  return pairs;
}
function setupCanvas(){
  if(!ctx)return false;
  const {width:w,height:h}=canvas.getBoundingClientRect();
  if(!w||!h)return false;
  const ratio=Math.min(devicePixelRatio||1,2);
  if(w!==logicalW||h!==logicalH){
    logicalW=w;logicalH=h;
    canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    const pxPerDegree=Math.min(w/.61,h/.46);
    const project=([lng,lat])=>[w/2+(lng+113.60)*pxPerDegree*.8,h/2-(lat-37.16)*pxPerDegree];
    paths=(tracks||[]).map(r=>{
      const path=new Path2D();
      for(const segment of r.lines)segment.forEach((p,i)=>{
        const [x,y]=project(p);if(i===0)path.moveTo(x,y);else path.lineTo(x,y);
      });
      return {path,day:r.day};
    });
    return true;
  }
  return false;
}
function paintBase(){
  const w=logicalW,h=logicalH;
  ctx.clearRect(0,0,w,h);
  const sky=ctx.createRadialGradient(w*.58,h*.54,0,w*.53,h*.5,Math.max(w,h)*.65);
  sky.addColorStop(0,'#29483b');sky.addColorStop(1,'#101a15');
  ctx.fillStyle=sky;ctx.fillRect(0,0,w,h);
  ctx.strokeStyle='#b8e9b321';ctx.lineWidth=.7;ctx.beginPath();
  for(let x=w%24/2;x<w;x+=24){ctx.moveTo(x,0);ctx.lineTo(x,h);}
  for(let y=h%24/2;y<h;y+=24){ctx.moveTo(0,y);ctx.lineTo(w,y);}
  ctx.stroke();paintFrom=0;
}
function paint(day){
  if(!logicalW)return;
  while(paintFrom<paths.length&&paths[paintFrom].day<=day){
    const {path}=paths[paintFrom++];
    ctx.lineJoin='round';ctx.lineCap='round';ctx.strokeStyle='rgba(142,227,140,.22)';ctx.lineWidth=2.3;ctx.stroke(path);
    ctx.strokeStyle='rgba(232,255,173,.34)';ctx.lineWidth=.89;ctx.stroke(path);
  }
  const label=month.format(new Date(YEAR+day*DAY));
  if(label!==lastLabel){lastLabel=label;set('map-month',label.toUpperCase());}
}
function stopMap(){
  cancelAnimationFrame(frame);running=false;
  if(tracks)mapButton.textContent=mapDay>=lastDay?'Replay':'Resume';
}
function playMap(restart){
  stopMap();if(!tracks)return;
  setupCanvas();
  if(restart){mapDay=0;paintBase();}
  if(motion.matches){
    mapDay=lastDay;paint(mapDay);mapButton.textContent='Show again';return;
  }
  running=true;mapButton.textContent='Pause';
  const begin=performance.now(),offset=mapDay;
  function tick(now){
    mapDay=Math.min(lastDay,offset+(now-begin)*lastDay/5200);
    paint(mapDay);
    if(mapDay>=lastDay){stopMap();return;}
    frame=requestAnimationFrame(tick);
  }
  frame=requestAnimationFrame(tick);
}
async function loadMap(){
  if(!ctx){set('map-month','Preview unavailable');return;}
  if(!routeRequest)routeRequest=fetch('archive.json').then(r=>{if(!r.ok)throw Error();return r.json();}).then(doc=>
    doc.rides.filter(r=>r.date.startsWith('2026-')).map(r=>({
      day:(date(r.date).getTime()-YEAR)/DAY,lines:r.overview.map(decode)
    })).sort((a,b)=>a.day-b.day)
  );
  try{
    tracks=await routeRequest;if(page!==3)return;
    logicalW=0;setupCanvas();mapButton.disabled=false;playMap(true);
  }catch{
    set('map-month','Could not load routes');
    set('reveal-note','The route preview couldn’t load.');mapButton.textContent='Retry';mapButton.disabled=false;routeRequest=null;
  }
}
mapButton.onclick=()=>{if(!tracks){loadMap();return;}if(running){stopMap();return;}playMap(mapDay>=lastDay);};
if('ResizeObserver' in window)new ResizeObserver(()=>{
  if(page===3&&tracks&&setupCanvas()){paintBase();paint(mapDay);}
}).observe(canvas);
motion.addEventListener?.('change',()=>{
  if(page===0){cancelAnimationFrame(counter);set('total-miles',intl.format(miles));}
  if(page===3&&tracks&&motion.matches)playMap(true);
});
show(0,false);
