'use strict';
const $=id=>document.getElementById(id);
const DAY=86400000, MILE=1609.344, SVG='http://www.w3.org/2000/svg';
const int=new Intl.NumberFormat('en-US');
const decimal=new Intl.NumberFormat('en-US',{maximumFractionDigits:1});
const shortDate=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
const longDate=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const monthDate=new Intl.DateTimeFormat('en-US',{month:'short',year:'numeric',timeZone:'UTC'});
const getDay=txt=>Date.parse(txt+'T00:00:00Z')/DAY;
const toISO=day=>new Date(day*DAY).toISOString().slice(0,10);
const format=(fmt,day)=>fmt.format(day*DAY);
const period=$('period'), grouping=$('grouping'), metric=$('metric'), start=$('start'), end=$('end');
const chartStyle=$('chart-style');
const chart=$('chart'), plot=$('plot'), error=$('error'), results=$('results');
let data, buckets=[], picked=0, currentLeft=0, currentWidth=1;
let first,last;
function backMonths(day,n){
  const date=new Date(day*DAY), nDay=date.getUTCDate();
  date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()-n);
  const max=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
  date.setUTCDate(Math.min(nDay,max));return date.getTime()/DAY;
}
function bucketStart(day){
  if(grouping.value==='day')return day;
  const d=new Date(day*DAY);
  if(grouping.value==='week')return day-(d.getUTCDay()+6)%7;
  return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)/DAY;
}
function nextBucket(b){
  if(grouping.value==='day')return b+1;
  if(grouping.value==='week')return b+7;
  const d=new Date(b*DAY);d.setUTCMonth(d.getUTCMonth()+1);return d.getTime()/DAY;
}
function showError(msg){error.textContent=msg;error.hidden=false;results.hidden=true;}
function value(b){return metric.value==='time'?b.seconds/3600:b.meters/MILE;}
function timeLabel(seconds){
  const m=Math.round(seconds/60);
  return m<60?int.format(m)+' min':int.format(Math.floor(m/60))+' h '+String(m%60).padStart(2,'0')+' min';
}
function readout(b){return metric.value==='time'?timeLabel(b.seconds):decimal.format(b.meters/MILE)+' mi';}
function bucketDate(b){
  if(b.start===b.end)return format(longDate,b.start);
  if(grouping.value==='month'&&b.start===b.key&&b.end===nextBucket(b.key)-1)return format(monthDate,b.key);
  const y=new Date(b.start*DAY).getUTCFullYear()===new Date(b.end*DAY).getUTCFullYear();
  return format(y?shortDate:longDate,b.start)+' – '+format(longDate,b.end);
}
function syncRange(){
  $('custom').hidden=period.value!=='custom';
  if(period.value!=='custom'){
    start.value=toISO(period.value==='all'?first:Math.max(first,backMonths(last, +period.value)));
    end.value=toISO(last);
  }
  recalc();
}
function recalc(){
  if(!data)return;
  const from=getDay(start.value),to=getDay(end.value);
  if(!Number.isInteger(from)||!Number.isInteger(to)||from<first||to>last||from>to){
    showError('Choose a start and end date within the available history, with the start first.');return;
  }
  error.hidden=true;results.hidden=false;
  buckets=[];
  const byKey=new Map();
  for(let k=bucketStart(from);k<=to;k=nextBucket(k)){
    const b={key:k,start:Math.max(k,from),end:Math.min(nextBucket(k)-1,to),meters:0,seconds:0,count:0,timed:0};
    byKey.set(k,b);buckets.push(b);
  }
  const totals={meters:0,seconds:0,count:0,timed:0};
  for(const [day,m,s,n,t] of data.rows){
    if(day<from||day>to)continue;
    const b=byKey.get(bucketStart(day));
    b.meters+=m;b.seconds+=s;b.count+=n;b.timed+=t;
    totals.meters+=m;totals.seconds+=s;totals.count+=n;totals.timed+=t;
  }
  $('total').textContent=readout(totals);
  $('chart-dates').textContent=format(longDate,from)+' – '+format(longDate,to);
  $('coverage').textContent=!totals.count?'No rides in this range.':
    metric.value==='time'&&totals.timed<totals.count
      ?int.format(totals.timed)+' of '+int.format(totals.count)+' rides have time recorded.'
      :int.format(totals.count)+(totals.count===1?' ride':' rides')+(grouping.value==='week'?' · Weeks start Monday':'');
  const lastRide=buckets.findLastIndex(b=>b.count>0);
  picked=lastRide<0?buckets.length-1:lastRide;
  draw();selectPoint(picked);
}
function svg(name,attrs={},label){
  const el=document.createElementNS(SVG,name);
  for(const [key,val] of Object.entries(attrs))el.setAttribute(key,String(val));
  if(label!==undefined)el.textContent=label;
  return el;
}
function niceStep(peak){
  const rough=peak/4,base=10**Math.floor(Math.log10(rough));
  return ([1,2,2.5,5,10].find(v=>v>=rough/base)??10)*base;
}
let shapes=[], guide=null;
function draw(){
  if(results.hidden||!buckets.length)return;
  const w=plot.clientWidth,h=plot.clientHeight,top=8,bottom=h-22,left=37,right=6;
  if(!w||!h)return;
  const width=w-left-right;
  chart.setAttribute('viewBox','0 0 '+w+' '+h);
  const step=niceStep(Math.max(metric.value==='time'?1:4,...buckets.map(value)));
  const ceiling=Math.ceil(Math.max(step,...buckets.map(value))/step)*step;
  const y=v=>bottom-(bottom-top)*(v/ceiling);
  currentLeft=left;currentWidth=width;
  const spacing=width/buckets.length, bar=Math.max(.18,Math.min(54,spacing*.72));
  const content=document.createDocumentFragment();
  for(let i=0;i<=Math.round(ceiling/step);i++){
    const v=i*step,yy=y(v);
    content.append(svg('line',{x1:left,x2:w-right,y1:yy,y2:yy,class:'grid'}),svg('text',{x:left-5,y:yy+3,'text-anchor':'end'},decimal.format(v)));
  }
  const middle=i=>left+spacing*(i+.5);
  if(chartStyle.value==='line'){
    const coords=buckets.map((b,i)=>[middle(i),y(value(b))]);
    const points=coords.map(([x,yy])=>x+','+yy).join(' ');
    if(coords.length>1){
      content.append(svg('polygon',{points:coords[0][0]+','+bottom+' '+points+' '+coords.at(-1)[0]+','+bottom,class:'line-area'}));
      content.append(svg('polyline',{points,class:'training-line'}));
    }
    shapes=coords.map(([cx,cy])=>{
      const radius=coords.length===1?4:spacing>=9?2.15:0;
      const shape=svg('circle',{cx,cy,r:radius,'data-radius':radius,class:'line-point'});
      content.append(shape);return shape;
    });
  }else{
    shapes=buckets.map((b,i)=>{
      const x=middle(i),height=bottom-y(value(b));
      const shape=svg('rect',{x:x-bar/2,y:bottom-height,width:bar,height:Math.max(0,height),rx:Math.min(2,bar/4),class:'bar'});
      content.append(shape);return shape;
    });
  }
  guide=svg('line',{x1:left,x2:left,y1:top,y2:bottom,class:'guide'});
  content.append(guide);
  const labels=Math.min(buckets.length,Math.max(2,Math.floor(width/59)));
  for(let j=0;j<labels;j++){
    const i=labels===1?0:Math.round(j*(buckets.length-1)/(labels-1));
    const b=buckets[i],x=left+spacing*(i+.5),fmt=grouping.value==='month'?monthDate:shortDate;
    const suffix=grouping.value==='month'?format(fmt,b.key).replace(/ (20)(\d\d)$/," ’$2"):format(fmt,b.start);
    content.append(svg('text',{x:Math.max(left+13,Math.min(w-25,x)),y:h-5,'text-anchor':'middle'},suffix));
  }
  chart.replaceChildren(content);
  selectPoint(picked);
}
function selectPoint(i){
  if(!buckets.length)return;
  i=Math.max(0,Math.min(buckets.length-1,i));
  const previous=shapes[picked];
  previous?.classList.remove('picked');
  if(previous?.hasAttribute('data-radius'))previous.setAttribute('r',previous.getAttribute('data-radius'));
  picked=i;
  const point=shapes[picked];
  point?.classList.add('picked');
  if(point?.hasAttribute('data-radius'))point.setAttribute('r','4.5');
  const b=buckets[i], x=currentLeft+currentWidth*(i+.5)/buckets.length;
  guide?.setAttribute('x1',String(x));guide?.setAttribute('x2',String(x));
  $('point-date').textContent=bucketDate(b);
  $('point-value').textContent=metric.value==='time'&&b.count&&!b.timed?'No recorded time':readout(b)+(metric.value==='time'&&b.timed<b.count?' recorded':'');
}
function chooseAt(e){
  const rect=plot.getBoundingClientRect();
  const index=Math.floor((e.clientX-rect.left-currentLeft)/currentWidth*buckets.length);
  if(index!==picked)selectPoint(index);
}
plot.addEventListener('pointermove',e=>{if(e.pointerType==='mouse')chooseAt(e);});
plot.addEventListener('click',chooseAt);
plot.addEventListener('keydown',e=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  e.preventDefault();
  selectPoint(e.key==='Home'?0:e.key==='End'?buckets.length-1:picked+(e.key==='ArrowLeft'?-1:1));
});
$('filters').addEventListener('submit',e=>e.preventDefault());
period.addEventListener('change',syncRange);
chartStyle.addEventListener('change',draw);
for(const el of [grouping,metric,start,end])el.addEventListener('change',recalc);
if(window.ResizeObserver)new ResizeObserver(draw).observe(plot);
else window.addEventListener('resize',draw);
fetch('training.json').then(r=>{if(!r.ok)throw Error('Missing training summary');return r.json();}).then(doc=>{
  first=getDay(doc.start);last=getDay(doc.end);
  if(!Number.isInteger(first)||!Number.isInteger(last)||last<first||last-first>36600||!Array.isArray(doc.rows))throw Error('Invalid dates');
  data={rows:doc.rows.map(([d,m,s,n,t])=>[getDay(d),m,s,n,t])};
  for(const el of [start,end]){el.min=doc.start;el.max=doc.end;}
  $('snapshot').textContent='Garmin data through '+format(longDate,last);
  syncRange();
}).catch(()=>{$('snapshot').textContent='Garmin snapshot';showError('Training totals could not load. Try refreshing the page.');});
