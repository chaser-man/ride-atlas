'use strict';
const get = id => document.getElementById(id);
const format = new Intl.NumberFormat('en-US',{maximumFractionDigits:1});
const dateFormat = new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const fmtDate = d => dateFormat.format(new Date(d+'T00:00:00Z'));
const mi = m => format.format(m/1609.344)+' mi';
const model = {rides:[],days:0,selected:null,latest:'',loaded:false,shown:40,withoutGps:0};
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
const buttons = [...document.querySelectorAll('[data-days]')];
if (!window.L) {
  get('mapstatus').textContent='Map controls could not load. Try reloading this page.';
} else {
  const frame=get('mapframe'), selector=get('basemap'), expand=get('expand-map');
  const map=L.map('map',{preferCanvas:true,zoomControl:false,scrollWheelZoom:false,maxZoom:19}).setView([37.1,-113.58],11);
  L.control.zoom({position:'topright'}).addTo(map);
  map.on('focus',()=>map.scrollWheelZoom.enable()); map.on('blur',()=>map.scrollWheelZoom.disable());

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
  let active, failures=0;
  function chooseBasemap(name){
    if(!Object.hasOwn(layers,name))name='street';
    const next=layers[name];
    frame.dataset.basemap=name; selector.value=name;
    if(active!==next){
      failures=0;get('basemap-error').hidden=true;
      if(active)map.removeLayer(active);
      active=next;active.addTo(map);
    }
  }
  for(const layer of new Set(Object.values(layers))){
    layer.on('tileerror',()=>{if(layer===active && ++failures>=4)get('basemap-error').hidden=false;});
    layer.on('tileload',()=>{if(layer===active){failures=0;get('basemap-error').hidden=true;}});
  }
  let base='street';
  try { base=localStorage.getItem('ride-atlas-basemap')||base; } catch {}
  chooseBasemap(base);
  selector.addEventListener('change',()=>{
    chooseBasemap(selector.value);try{localStorage.setItem('ride-atlas-basemap',selector.value);}catch{}
    if(model.loaded)update(false);
  });

  let opened=false, oldScroll=0;
  function setExpanded(next){
    if(next===opened)return;
    if(next)oldScroll=window.scrollY;
    opened=next;
    document.body.classList.toggle('map-expanded',next);
    frame.classList.toggle('is-fullscreen',next);
    expand.textContent=next?'Exit full screen':'Full screen';
    expand.setAttribute('aria-pressed',String(next));
    for(const el of document.querySelectorAll('header.top,main>aside'))el.inert=next;
    if(!next)window.scrollTo(0,oldScroll);
    requestAnimationFrame(()=>map.invalidateSize({pan:false,debounceMoveend:true}));
    expand.focus({preventScroll:true});
  }
  expand.addEventListener('click',()=>setExpanded(!opened));
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape' && opened && e.target!==selector){e.preventDefault();setExpanded(false);}
  });
  if('ResizeObserver' in window)new ResizeObserver(()=>map.invalidateSize({pan:false,debounceMoveend:true})).observe(frame);
  const group=L.featureGroup().addTo(map);
  const selectedPane=map.createPane('selectedRoute'); selectedPane.style.zIndex='450'; selectedPane.style.pointerEvents='none';
  const visible=()=>{
    if (!model.days || !model.latest) return model.rides;
    const since=new Date(model.latest+'T00:00:00Z');
    since.setUTCDate(since.getUTCDate()-model.days+1);
    return model.rides.filter(r=>r.date>=since.toISOString().slice(0,10));
  };
  function fit(filter=model.selected) {
    const layers=group.getLayers().filter(l=>!filter||l.rideId===filter);
    const bounds=L.latLngBounds([]);
    for(const l of layers) bounds.extend(l.getBounds());
    if(bounds.isValid()) map.fitBounds(bounds,{paddingTopLeft:[36,80],paddingBottomRight:[36,60],maxZoom:15});
  }
  function update(zoom) {
    const data=visible(), selected=data.find(r=>r.id===model.selected);
    if (!selected) model.selected=null;
    group.clearLayers();
    for (const r of data) {
      const hi = r.id===model.selected;
      const coords=r.tracks || (hi ? r.encoded.map(unpack) : (r.view ??= r.overview.map(unpack)));
      const light=frame.dataset.basemap==='topo-light';
      const opacity=hi?.98:selected?.12:data.length>100?.13:data.length>40?.23:.37;
      const color=light?(hi?'#9d235d':'#007865'):(hi?'#ffc67f':'#9af6c9');
      const layer=L.polyline(coords,{color,weight:hi?4:3,opacity,interactive:false,smoothFactor:.9,...(hi?{pane:'selectedRoute'}:{})});
      layer.rideId=r.id; group.addLayer(layer);
    }
    get('count').textContent=data.length;
    get('miles').textContent=mi(data.reduce((n,r)=>n+r.m,0));
    get('range').textContent=data.length?fmtDate(data.at(-1).date)+' – '+fmtDate(data[0].date):'No rides in this range';
    get('clear').hidden=!selected;
    buttons.forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.days===model.days)));
    const list=get('rides');list.replaceChildren();
    for (const r of data.slice(0,model.shown)) {
      const li=document.createElement('li'), b=document.createElement('button'), labels=document.createElement('span'), title=document.createElement('strong'), date=document.createElement('small'), distance=document.createElement('span');
      title.textContent=r.name;date.textContent=fmtDate(r.date);distance.textContent=mi(r.m);distance.className='dist';labels.append(title,date);
      b.type='button';b.className='ride';b.setAttribute('aria-pressed',String(r.id===model.selected));b.append(labels,distance);
      b.addEventListener('click',()=>{const i=[...list.children].indexOf(li); model.selected=model.selected===r.id?null:r.id;update(true);list.children[i]?.firstChild?.focus({preventScroll:true});});
      li.append(b);list.append(li);
    }
    if(data.length>model.shown){
      const li=document.createElement('li'), more=document.createElement('button');
      more.type='button';more.className='ride';more.textContent='Show more rides';
      more.onclick=()=>{const prev=model.shown; model.shown+=40;update(false);list.children[prev]?.firstChild?.focus({preventScroll:true});};
      li.append(more);list.append(li);
    }
    const note=get('note'); note.replaceChildren();
    if (selected) {
      note.textContent='Highlighted: '+fmtDate(selected.date)+' · '+mi(selected.m);
    } else note.textContent='Select a ride to highlight it. Date filters end on the latest ride.'+(model.withoutGps ? ' '+model.withoutGps+' Garmin rides had no map data.' : '');
    if(zoom) fit();
  }
  buttons.forEach(b=>b.addEventListener('click',()=>{if(!model.loaded)return;model.days=+b.dataset.days;model.selected=null;model.shown=40;update(true);}));
  get('clear').addEventListener('click',()=>{model.selected=null;update(true);get('recenter').focus();});
  get('recenter').addEventListener('click',()=>fit());
  fetch('archive.json',{credentials:'same-origin'}).then(r=>{if(!r.ok)throw Error(r.status);return r.json();}).then(({rides,withoutGps})=>{
    model.withoutGps=withoutGps||0;
    model.rides=rides.sort((a,b)=>b.date.localeCompare(a.date));model.latest=model.rides[0]?.date||'';
    model.loaded=true;update(true);get('mapstatus').hidden=!!rides.length;
    if(!rides.length)get('mapstatus').textContent='No rides with GPS tracks have been imported yet.';
  }).catch(()=>{get('mapstatus').textContent='Your ride data could not load. Try reloading this page.';});
}
