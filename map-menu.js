'use strict';
const get = id => document.getElementById(id);
function unpack(line) {
  const result=[]; let lat=0, lon=0, nextLat=true, val=0, shift=0;
  for(let i=0;i<line.length;i++) {
    const b=line.charCodeAt(i)-63;
    val|=(b&31)<<shift;
    if(b>=32){shift+=5;continue;}
    const delta=(val&1)?~(val>>1):val>>1;
    if(nextLat) lat+=delta; else {lon+=delta;result.push([lat/1e5,lon/1e5]);}
    val=shift=0; nextLat=!nextLat;
  }
  return result;
}

if(!window.L){
  get('status').textContent='Map could not load. Try reloading.';
} else {
  const atlas=get('atlas'), selector=get('basemap'), slider=get('opacity');
  const status=get('status'), clear=get('clear'), fitButton=get('fit');
  const toggleMenu=get('menu-toggle'), settings=get('map-menu'), replayPanel=get('replay');
  function setMenu(open,focus=false){
    settings.hidden=!open;
    toggleMenu.setAttribute('aria-expanded',String(open));
    if(focus)(open?selector:toggleMenu).focus({preventScroll:true});
  }
  let closeReplay=null;
  toggleMenu.addEventListener('click',()=>{
    if(settings.hidden && !replayPanel.hidden)closeReplay?.();
    setMenu(settings.hidden,true);
  });
  document.addEventListener('pointerdown',e=>{
    if(!settings.hidden && !e.target.closest('.menu-position'))setMenu(false);
  });
  const map=L.map('map',{zoomControl:false,maxZoom:19}).setView([37.1,-113.58],11);
  L.control.zoom({position:'topright'}).addTo(map);
  const osm='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
  const topo=L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',{
    minNativeZoom:3,maxNativeZoom:17,maxZoom:19,
    attribution:osm+' · SRTM, Sonny · &copy; <a href="https://opentopomap.org/about">OpenTopoMap</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA</a>)'
  });
  const layers={
    street:L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxNativeZoom:19,maxZoom:19,attribution:osm}),
    satellite:L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{
      maxNativeZoom:19,maxZoom:19,
      attribution:'Imagery: <a href="https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9">Esri</a>, Vantor, Earthstar Geographics, and the GIS User Community'
    }),
    'topo-light':topo,'topo-dark':topo
  };

  const shadePane=map.createPane('rideOverlay');
  shadePane.style.zIndex='410';
  shadePane.style.pointerEvents='none';
  const highlightPane=map.createPane('rideHighlight');
  highlightPane.style.zIndex='450';
  highlightPane.style.pointerEvents='none';
  const overlay=L.canvas({pane:'rideOverlay',padding:.2});
  const detail=L.canvas({pane:'rideHighlight',padding:.2});
  const bounds=L.latLngBounds([]);
  let active, chosen=null, highlight=null, outline=null, failures=0;
  const paths=[];
  const read=key=>{try{return localStorage.getItem(key);}catch{return null;}};
  const save=(key,value)=>{try{localStorage.setItem(key,value);}catch{}};
  const palette=()=>atlas.dataset.basemap==='topo-light'
    ? {track:'#057159',highlight:'#a51b57',outline:'#fff4f6'}
    : {track:'#a0f8cb',highlight:'#ffcb76',outline:'#44250e'};
  function pickBase(name){
    if(!Object.hasOwn(layers,name))name='street';
    atlas.dataset.basemap=selector.value=name;
    if(active!==layers[name]){
      failures=0;
      get('basemap-error').hidden=true;
      active?.remove();
      active=layers[name].addTo(map);
    }
    const color=palette();
    for(const p of paths)p.line.setStyle({color:color.track});
    highlight?.setStyle({color:color.highlight});
    outline?.setStyle({color:color.outline});
  }
  for(const layer of new Set(Object.values(layers))){
    layer.on('tileerror',()=>{if(layer===active && ++failures>=4)get('basemap-error').hidden=false;});
    layer.on('tileload',()=>{if(layer===active){failures=0;get('basemap-error').hidden=true;}});
  }
  pickBase(read('ride-atlas-basemap'));
  selector.addEventListener('change',()=>{
    pickBase(selector.value);
    save('ride-atlas-basemap',selector.value);
  });
  const saved=read('ride-atlas-opacity');
  if(saved!==null && Number.isFinite(+saved))slider.value=saved;
  function applyOpacity(){shadePane.style.opacity=String(+slider.value/100);}
  applyOpacity();
  slider.addEventListener('input',()=>{
    applyOpacity();
    save('ride-atlas-opacity',slider.value);
  });
  function select(path){
    if(chosen===path)return;
    chosen=path;
    highlight?.remove();outline?.remove();
    highlight=outline=null;
    clear.hidden=!path;
    if(!path)return;
    const pts=path.encoded.map(unpack);
    const color=palette();
    const common={pane:'rideHighlight',renderer:detail,interactive:false,smoothFactor:.5};
    outline=L.polyline(pts,{...common,color:color.outline,weight:8,opacity:.86}).addTo(map);
    highlight=L.polyline(pts,{...common,color:color.highlight,weight:5,opacity:1}).addTo(map);
  }
  clear.addEventListener('click',()=>{select(null);setMenu(false,true);});
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||!replayPanel.hidden)return;
    if(!settings.hidden)setMenu(false,true);
    else select(null);
  });
  // Look for the closest visible segment, with a larger hit area on touch screens.
  function nearest(e){
    if(!+slider.value)return null;
    const evt=e.originalEvent;
    const radius=evt?.pointerType==='touch'||matchMedia('(pointer: coarse)').matches?20:12;
    const pt=e.layerPoint, margin=L.point(radius,radius);
    const box=L.latLngBounds(map.layerPointToLatLng(pt.subtract(margin)),map.layerPointToLatLng(pt.add(margin)));
    let best=null,distance=radius;
    for(const p of paths){
      if(!map.hasLayer(p.line)||!p.line.getBounds().intersects(box))continue;
      for(const segment of p.line.getLatLngs()){
        let prev;
        for(const latlng of segment){
          const point=map.latLngToLayerPoint(latlng);
          if(prev && Math.max(point.x,prev.x)>=pt.x-distance && Math.min(point.x,prev.x)<=pt.x+distance
            && Math.max(point.y,prev.y)>=pt.y-distance && Math.min(point.y,prev.y)<=pt.y+distance){
            const d=L.LineUtil.pointToSegmentDistance(pt,prev,point);
            if(d<distance){best=p;distance=d;}
          }
          prev=point;
        }
      }
    }
    return best;
  }
  map.on('click',e=>select(nearest(e)));
  function fit(){
    if(bounds.isValid())map.fitBounds(bounds,{paddingTopLeft:[18,118],paddingBottomRight:[18,35],maxZoom:15,animate:false});
  }
  fitButton.addEventListener('click',()=>{fit();setMenu(false,true);});
  function configureReplay(){
    const DAY=86400000;
    const toDay=value=>Date.parse(value+'T00:00:00Z')/DAY;
    const iso=day=>new Date(day*DAY).toISOString().slice(0,10);
    const dateFormat=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
    const format=day=>dateFormat.format(day*DAY);
    const routeDays=paths.filter(p=>Number.isFinite(p.day)).sort((a,b)=>a.day-b.day);
    if(!routeDays.length)return;
    const first=routeDays[0].day,last=routeDays.at(-1).day;
    const open=get('replay-open'), panel=get('replay'), close=get('replay-close');
    const preset=get('replay-range'), dates=get('replay-dates');
    const start=get('replay-start'), end=get('replay-end'), play=get('replay-play');
    const seek=get('replay-seek'), dayText=get('replay-day'), count=get('replay-count');
    const reset=get('replay-reset'), note=get('replay-message');
    let from,to,range=[],shown=-1,current=null,timer=null,clockStart=0,offset=0,valid=false;
    const visible=new Set(paths);
    const latestDate=new Date(last*DAY);
    function trailingMonths(n){
      const d=new Date(last*DAY), dom=d.getUTCDate();
      d.setUTCDate(1);
      d.setUTCMonth(d.getUTCMonth()-n);
      const maxDate=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
      d.setUTCDate(Math.min(dom,maxDate));
      return Math.max(first,d.getTime()/DAY);
    }
    function pause(){
      if(timer!==null)cancelAnimationFrame(timer);
      timer=null;
      play.textContent=current===null?'Play replay':current>=to?'Replay again':'Resume';
    }
    function applyVisible(wanted){
      if(chosen&&!wanted.has(chosen))select(null);
      for(const path of visible)if(!wanted.has(path)){path.line.remove();visible.delete(path);}
      for(const path of wanted)if(!visible.has(path)){path.line.addTo(map);visible.add(path);}
    }
    function update(day){
      current=day;
      seek.value=String(day-from);
      dayText.textContent=format(day);
      seek.setAttribute('aria-valuetext',format(day));
      let lo=0,hi=range.length;
      while(lo<hi){const i=(lo+hi)>>1;if(range[i].day<=day)lo=i+1;else hi=i;}
      if(shown!==lo){
        shown=lo;
        applyVisible(new Set(range.slice(0,lo)));
        count.textContent=lo+' of '+range.length+(range.length===1?' ride':' rides');
      }
      reset.hidden=false;
      open.dataset.active='true';
    }
    function initRange(){
      const wasActive=current!==null;
      pause();
      dates.hidden=preset.value!=='custom';
      if(preset.value!=='custom'){
        from=preset.value==='all'?first:preset.value==='ytd'
          ?Math.max(first,toDay(latestDate.getUTCFullYear()+'-01-01'))
          :trailingMonths(+preset.value);
        to=last;
        start.value=iso(from);end.value=iso(to);
      }else{
        from=toDay(start.value);to=toDay(end.value);
      }
      valid=Number.isFinite(from)&&Number.isFinite(to)&&from<=to&&from>=first&&to<=last;
      range=valid?routeDays.filter(r=>r.day>=from&&r.day<=to):[];
      play.disabled=!range.length;
      seek.disabled=!range.length||from===to;
      note.hidden=range.length>0;
      note.textContent=valid?'No rides in this date range.':'Choose a start and end date in the archive, with the start first.';
      get('replay-span').textContent=valid?format(from)+' to '+format(to):'Archive: '+format(first)+' to '+format(last);
      seek.max=String(valid?to-from:0);seek.value='0';
      shown=-1;current=null;
      dayText.textContent=valid?format(from):'';
      seek.setAttribute('aria-valuetext',valid?format(from):'No date');
      count.textContent=range.length?range.length+(range.length===1?' ride ready':' rides ready'):'';
      if(wasActive&&range.length)update(from);
      else if(wasActive)restore();
      pause();
    }
    function restore(){
      current=null;shown=-1;pause();applyVisible(new Set(paths));
      reset.hidden=true;delete open.dataset.active;
      seek.value='0';dayText.textContent=valid?format(from):'';
      seek.setAttribute('aria-valuetext',valid?format(from):'No date');
      count.textContent=range.length?range.length+(range.length===1?' ride ready':' rides ready'):'';
    }
    function tick(now){
      const day=Math.min(to,from+Math.floor(offset+(now-clockStart)*(to-from)/18000));
      if(day!==current)update(day);
      if(day>=to){pause();return;}
      timer=requestAnimationFrame(tick);
    }
    function toggle(){
      if(timer!==null){pause();return;}
      if(!range.length)return;
      if(current===null||current>=to){select(null);update(from);}
      if(current>=to){pause();return;}
      offset=current-from;clockStart=performance.now();
      play.textContent='Pause';timer=requestAnimationFrame(tick);
    }
    function setPanel(visible){
      if(visible)setMenu(false);
      panel.hidden=!visible;
      open.setAttribute('aria-expanded',String(visible));
      (visible?preset:toggleMenu).focus({preventScroll:true});
    }
    for(const input of [start,end]){input.min=iso(first);input.max=iso(last);}
    closeReplay=()=>setPanel(false);
    open.disabled=false;
    open.addEventListener('click',()=>setPanel(panel.hidden));
    close.addEventListener('click',()=>setPanel(false));
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden)setPanel(false);});
    preset.addEventListener('change',initRange);
    start.addEventListener('change',initRange);
    end.addEventListener('change',initRange);
    play.addEventListener('click',toggle);
    seek.addEventListener('input',()=>{if(range.length){pause();update(from+Number(seek.value));pause();}});
    reset.addEventListener('click',()=>{restore();(play.disabled?preset:play).focus({preventScroll:true});});
    initRange();
  }
  fetch('archive.json',{credentials:'same-origin'}).then(r=>{
    if(!r.ok)throw Error(r.status);
    return r.json();
  }).then(({rides})=>{
    for(const {encoded,overview,date} of rides){
      const line=L.polyline(overview.map(unpack),{
        pane:'rideOverlay',renderer:overlay,color:palette().track,weight:3,opacity:.36,interactive:false,smoothFactor:.8
      }).addTo(map);
      paths.push({line,encoded,day:Date.parse(date+'T00:00:00Z')/86400000});
      bounds.extend(line.getBounds());
    }
    status.hidden=paths.length>0;
    if(!paths.length)status.textContent='No routes to show.';
    fitButton.disabled=!bounds.isValid();
    configureReplay();
  }).catch(()=>{status.textContent='Routes could not load. Try reloading.';});
}
