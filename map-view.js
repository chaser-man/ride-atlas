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
  clear.addEventListener('click',()=>{select(null);fitButton.focus({preventScroll:true});});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')select(null);});
  // Look for the closest visible segment, with a larger hit area on touch screens.
  function nearest(e){
    if(!+slider.value)return null;
    const evt=e.originalEvent;
    const radius=evt?.pointerType==='touch'||matchMedia('(pointer: coarse)').matches?20:12;
    const pt=e.layerPoint, margin=L.point(radius,radius);
    const box=L.latLngBounds(map.layerPointToLatLng(pt.subtract(margin)),map.layerPointToLatLng(pt.add(margin)));
    let best=null,distance=radius;
    for(const p of paths){
      if(!p.line.getBounds().intersects(box))continue;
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
  fitButton.addEventListener('click',fit);
  fetch('archive.json',{credentials:'same-origin'}).then(r=>{
    if(!r.ok)throw Error(r.status);
    return r.json();
  }).then(({rides})=>{
    for(const {encoded,overview} of rides){
      const line=L.polyline(overview.map(unpack),{
        pane:'rideOverlay',renderer:overlay,color:palette().track,weight:3,opacity:.36,interactive:false,smoothFactor:.8
      }).addTo(map);
      paths.push({line,encoded});
      bounds.extend(line.getBounds());
    }
    status.hidden=paths.length>0;
    if(!paths.length)status.textContent='No routes to show.';
    fitButton.disabled=!bounds.isValid();
  }).catch(()=>{status.textContent='Routes could not load. Try reloading.';});
}
