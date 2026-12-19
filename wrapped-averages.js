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
const mapIndex=slides.findIndex(s=>s.classList.contains('routes'));
const lastIndex=slides.length-1;
const averageEnd=date(WRAPPED.asof);
const elapsedDays=(averageEnd.getTime()-Date.UTC(2026,0,1))/86400000+1;
const monthDays=new Date(Date.UTC(2026,averageEnd.getUTCMonth()+1,0)).getUTCDate();
const elapsedMonths=averageEnd.getUTCMonth()+averageEnd.getUTCDate()/monthDays;
const averageFormat=new Intl.NumberFormat('en-US',{minimumFractionDigits:1,maximumFractionDigits:1});
function chooseAverage(unit){
  const perWeek=unit==='week', span=perWeek?elapsedDays/7:elapsedMonths;
  $('average-week').setAttribute('aria-pressed',String(perWeek));
  $('average-month').setAttribute('aria-pressed',String(!perWeek));
  set('average-distance-label','Miles per '+unit);
  set('average-rides-label','Rides per '+unit);
  set('average-distance',averageFormat.format(miles/span));
  set('average-rides',averageFormat.format(WRAPPED.rides/span));
}
$('average-week').onclick=()=>chooseAverage('week');
$('average-month').onclick=()=>chooseAverage('month');
set('average-end',short.format(averageEnd));
chooseAverage('week');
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
  if(page===mapIndex&&n!==mapIndex)stopMap();
  if(page===1&&n!==1)stopTrace();
  cancelAnimationFrame(counter);
  page=n;
  for(let i=0;i<slides.length;i++){
    slides[i].hidden=i!==page;slides[i].classList.toggle('enter',i===page);
    if(i===page)dots[i].setAttribute('aria-current','step');else dots[i].removeAttribute('aria-current');
    dots[i].classList.toggle('is-past',i<page);
  }
  $('back').disabled=page===0;
  set('next',page===lastIndex?'Start over ↻':'Next →');
  set('story-index',String(page+1).padStart(2,'0')+' / '+String(slides.length).padStart(2,'0'));
  if(focus)slides[page].querySelector('h1,h2').focus({preventScroll:true});
  if(page===0)countUp();
  if(page===1)openTrace();
  if(page===mapIndex)loadMap();
}
$('back').onclick=()=>show(page-1);
$('next').onclick=()=>show(page===lastIndex?0:page+1);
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
let archiveRequest=null, routeRequest=null, tracks=null, paths=[], paintFrom=0, mapDay=0, frame=0, running=false, lastLabel='';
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
function getArchive(){
  if(!archiveRequest)archiveRequest=fetch('archive.json').then(r=>{
    if(!r.ok)throw Error('Route archive unavailable');
    return r.json();
  }).catch(error=>{archiveRequest=null;throw error;});
  return archiveRequest;
}
const replayTrace=$('long-replay');
let leafletAssets=null, traceMap=null, traceTiles=null, traceBounds=null, traceGeometry=null;
let traceLine=null, traceShadow=null, traceHead=null, traceStart=null;
let traceRun=0, traceRAF=0;
function leaflet(){
  if(window.L)return Promise.resolve(window.L);
  if(!leafletAssets)leafletAssets=new Promise((resolve,reject)=>{
    const link=document.createElement('link');
    link.rel='stylesheet';link.href='leaflet.css';
    const script=document.createElement('script');script.src='leaflet.js';
    Promise.all([new Promise((ok,no)=>{link.onload=ok;link.onerror=no;}),
      new Promise((ok,no)=>{script.onload=ok;script.onerror=no;})])
      .then(()=>window.L?resolve(window.L):reject(Error('Map could not load')),reject);
    document.head.append(link,script);
  }).catch(error=>{leafletAssets=null;throw error;});
  return leafletAssets;
}
function stopTrace(){
  traceRun++;
  cancelAnimationFrame(traceRAF);
}
function buildTrace(geometry){
  const segments=geometry.map(line=>line.map(([lng,lat])=>[lat,lng])).filter(line=>line.length>1);
  if(!segments.length)throw Error('Ride route contains no points');
  let total=0;
  return {segments:segments.map(line=>{
    const marks=[total];
    for(let i=1;i<line.length;i++){
      const a=line[i-1],b=line[i];
      const dx=(b[1]-a[1])*Math.cos((a[0]+b[0])*Math.PI/360);
      total+=Math.hypot(b[0]-a[0],dx);
      marks.push(total);
    }
    return {line,marks};
  }),get total(){return total;}};
}
function renderTrace(p){
  if(p<=0){
    traceLine.setLatLngs([]);traceShadow.setLatLngs([]);
    traceHead.remove();traceStart.remove();
    return;
  }
  const limit=p*traceGeometry.total;
  const drawn=[];
  let end=null;
  for(const {line,marks} of traceGeometry.segments){
    if(marks[0]>limit)break;
    let lo=0,hi=marks.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(marks[mid]<=limit)lo=mid+1;else hi=mid;
    }
    const path=line.slice(0,lo);
    if(lo>0&&lo<line.length){
      const a=line[lo-1],b=line[lo];
      const frac=(limit-marks[lo-1])/(marks[lo]-marks[lo-1]);
      path.push([a[0]+(b[0]-a[0])*frac,a[1]+(b[1]-a[1])*frac]);
    }
    if(path.length)end=path.at(-1);
    drawn.push(path);
  }
  traceShadow.setLatLngs(drawn);traceLine.setLatLngs(drawn);
  if(!traceMap.hasLayer(traceStart))traceStart.addTo(traceMap);
  if(end){
    traceHead.setLatLng(end);
    if(!traceMap.hasLayer(traceHead))traceHead.addTo(traceMap);
  }
}
function fitTrace(){
  traceMap.invalidateSize({pan:false,animate:false});
  traceMap.fitBounds(traceBounds,{padding:[16,22],animate:false,maxZoom:15});
}
function startTrace(){
  stopTrace();
  const token=traceRun;
  fitTrace();renderTrace(0);replayTrace.disabled=true;
  set('long-state','Start → finish');
  if(motion.matches){
    renderTrace(1);replayTrace.disabled=false;set('long-state','Full route');return;
  }
  let begin=null;
  const initial=performance.now(),maxTileWait=1150;
  function tick(now){
    if(page!==1||token!==traceRun)return;
    if(begin===null){
      if((traceTiles.isLoading()&&now-initial<maxTileWait)||now-initial<360){
        traceRAF=requestAnimationFrame(tick);return;
      }
      begin=now;
    }
    const p=Math.min(1,(now-begin)/5100);
    renderTrace(p);
    if(p<1)traceRAF=requestAnimationFrame(tick);
    else{replayTrace.disabled=false;set('long-state','Full route');}
  }
  traceRAF=requestAnimationFrame(tick);
}
async function openTrace(){
  stopTrace();
  const token=traceRun;
  replayTrace.disabled=true;
  if(traceMap){startTrace();return;}
  set('long-state','Loading map…');
  try{
    const [L,doc]=await Promise.all([leaflet(),getArchive()]);
    if(page!==1||token!==traceRun)return;
    const ride=doc.rides.find(r=>r.date===WRAPPED.longDate&&r.m===WRAPPED.longMeters);
    if(!ride)throw Error('Ride not found');
    traceGeometry=buildTrace(ride.overview.map(decode));
    traceBounds=L.latLngBounds(traceGeometry.segments.flatMap(s=>s.line));
    traceMap=L.map('long-map',{zoomControl:false,dragging:false,scrollWheelZoom:false,doubleClickZoom:false,boxZoom:false,touchZoom:false,keyboard:false,attributionControl:true,zoomSnap:.25,preferCanvas:false});
    traceMap.attributionControl.setPrefix(false);
    traceTiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(traceMap);
    traceShadow=L.polyline([],{color:'#361709',weight:6,opacity:.92,interactive:false}).addTo(traceMap);
    traceLine=L.polyline([],{color:'#ffd48a',weight:3.5,opacity:1,interactive:false,className:'ride-trace-path'}).addTo(traceMap);
    const start=traceGeometry.segments[0].line[0];
    traceStart=L.circleMarker(start,{radius:3.5,color:'#48341f',weight:1.4,fillColor:'#f4c97a',fillOpacity:1,interactive:false});
    traceHead=L.circleMarker(start,{radius:5,color:'#52301d',weight:1.5,fillColor:'#fff4d2',fillOpacity:1,interactive:false});
    startTrace();
  }catch{
    if(page!==1||token!==traceRun)return;
    set('long-state','Map could not load');
    replayTrace.disabled=false;replayTrace.textContent='Retry map';
  }
}
replayTrace.onclick=()=>{replayTrace.textContent='Replay route';openTrace();};
window.addEventListener('resize',()=>{if(page===1&&traceMap)fitTrace();});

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
  if(!routeRequest)routeRequest=getArchive().then(doc=>
    doc.rides.filter(r=>r.date.startsWith('2026-')).map(r=>({
      day:(date(r.date).getTime()-YEAR)/DAY,lines:r.overview.map(decode)
    })).sort((a,b)=>a.day-b.day)
  );
  try{
    tracks=await routeRequest;if(page!==mapIndex)return;
    logicalW=0;setupCanvas();mapButton.disabled=false;playMap(true);
  }catch{
    set('map-month','Could not load routes');
    set('reveal-note','The route preview couldn’t load.');mapButton.textContent='Retry';mapButton.disabled=false;routeRequest=null;
  }
}
mapButton.onclick=()=>{if(!tracks){loadMap();return;}if(running){stopMap();return;}playMap(mapDay>=lastDay);};
if('ResizeObserver' in window)new ResizeObserver(()=>{
  if(page===mapIndex&&tracks&&setupCanvas()){paintBase();paint(mapDay);}
}).observe(canvas);
motion.addEventListener?.('change',()=>{
  if(page===0){cancelAnimationFrame(counter);set('total-miles',intl.format(miles));}
  if(page===mapIndex&&tracks&&motion.matches)playMap(true);
  if(page===1&&traceMap&&motion.matches)startTrace();
});
show(0,false);
