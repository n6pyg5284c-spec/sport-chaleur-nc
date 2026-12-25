import {ventilationScenarios,solarAltitude} from './model.js';
import {catalogue,activity,venueFor,hasProfile,normalize,HOURS,clampHour} from './catalogue.js';
import {venueModes,riskGuidance} from './guidance.js';
import {stat} from './stats.js';
import {hourLabel,endLabel,peakOf,betterSlot,slotAdvice,parseSlot} from './slot.js';
import {limitForecast} from './forecast-window.js';
import {isRecent,nextWindow} from './planner.js';
import {sites,sitesFor,terrainPoints,terrainSummary,directions} from './sites.js';
const $=id=>document.getElementById(id), fmt=(v,d=0)=>Number.isFinite(v)?v.toLocaleString('fr-FR',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
const vars=['temperature_2m','relative_humidity_2m','wind_speed_10m','shortwave_radiation_instant','direct_normal_irradiance_instant','diffuse_radiation_instant'];
const labels=['Indisponible','Faible','Modéré','Élevé','Extrême'], colors=['#cbd5df','#7fc7bf','#ffd23f','#f59331','#d92b1c'];
const pale=['#efebe2','#d9efec','#fff0b3','#fddfbd','#fad9d4'], textColors=['#4d5a5a','#08434a','#5a4300','#742f00','#8f170c'];
const islandNames=new Set(['Bélep','Île des Pins','Lifou','Maré','Ouvéa']);
const prominent=new Set(['Bélep','Poum','Koumac','Hienghène','Koné','Poindimié','Bourail','Thio','Nouméa','Yaté','Île des Pins','Ouvéa','Lifou','Maré']);
let centralStatus=null;
let communes=[],weather=null,selected='Nouméa',sport='Padel',exposure=null,venue='semi',layer='risk',hour=12,day=0,playing=null,cache=new Map(),fresh=false,refreshing=false,displayWeekKey='';
const canvas=$('map'),ctx=canvas.getContext('2d'),W=canvas.width,H=canvas.height;
const coords=(lon,lat)=>[(lon-163.25)/5.25*W,(-19.3-lat)/3.65*H];
const fmtDate=(value,opts)=>new Intl.DateTimeFormat('fr-FR',{timeZone:'Pacific/Noumea',...opts}).format(new Date(value));
const localNow=()=>{let p=new Intl.DateTimeFormat('en-CA',{timeZone:'Pacific/Noumea',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date());const q=Object.fromEntries(p.map(x=>[x.type,x.value]));return {date:q.year+'-'+q.month+'-'+q.day,h:Number(q.hour)}};
const localDate=(s,opts)=>fmtDate(s+'T12:00:00+11:00',opts);
const currentIdx=()=>day*24+hour;
let counting=false;const count=(k,n)=>{if(counting)stat(k,n)}; // only explicit choices, never defaults or restored preferences
let selectedSite=null,siteForecast=null,siteElevation=null,siteLoading=false,siteMessage='',siteToken=0;
const getTown=()=>selectedSite||communes.find(x=>x.name===selected)||communes[0];
// Local knowledge (site owner, Dec. 2026): every padel court in New Caledonia is partly protected from the wind,
// and only the Koné courts are under a shade cloth. CANOPY = share of sunlight let through (assumption, to be measured).
const CANOPY=.5,EXPOSURES={sun:false,shade:true,canopy:CANOPY},exposureNames={sun:'Soleil',shade:'Ombre idéale',canopy:'Toile ombragère'};
let novice=false;const forPlayer=p=>novice&&p?{...p,novice:true}:p; // not used to the heat
const exposureOf=c=>exposure??(sport==='Padel'&&(c?.town||c?.name)==='Koné'?'canopy':'sun');
const shadeOf=c=>EXPOSURES[exposureOf(c)];
const keyOf=(c,i)=>sport+'|'+novice+'|'+shadeOf(c)+'|'+c.id+'|'+i;
function makePath(group){const p=new Path2D();for(const c of group)for(const poly of c.polygons){for(const ring of poly){ring.forEach(([lon,lat],i)=>{const [x,y]=coords(lon,lat);i?p.lineTo(x,y):p.moveTo(x,y)});p.closePath()}}return p}
let mainPath=null,islandPaths=[],boundaries=[];
// Checked against 21 stations, 11-25 Dec. 2026, daytime, about one day ahead. AROME is closer for wind on Grande Terre and for
// temperature almost everywhere; Open-Meteo stays closer for wind on the islands and for everything in Belep and Ouvea.
const windFromArome=t=>!islandNames.has(t),airFromArome=t=>t!=='Bélep'&&t!=='Ouvéa';
const aromeAge=()=>aromeData?(Date.now()-Date.parse(aromeData.runAt))/3600000:Infinity;
function aromeAt(c,time){return aromeAge()<=24?aromeData.hours?.[time]?.[c.id]:null}
function getRow(c,i,raw=false){
 const w=c.isSite?(siteForecast?.id===c.id?siteForecast.data.hourly:null):weather?.data?.[c.idx]?.hourly;
 if(!w||i<0)return null;
 if(c.isSite){const d=currentDates()[Math.floor(i/24)];if(!d)return null;i=w.time.indexOf(d+'T'+String(i%24).padStart(2,'0')+':00')}
 if(i<0||i>=w.time.length)return null;
 const a=raw?null:aromeAt(c,w.time[i]),town=c.town||c.name,air=a&&airFromArome(town),blow=a&&windFromArome(town);
 const row={time:w.time[i],alt:solarAltitude(c.lat,c.lon,w.time[i]),t:w[vars[0]][i],rh:w[vars[1]][i],wind:w[vars[2]][i],ghi:w[vars[3]][i],dni:w[vars[4]][i],dhi:w[vars[5]][i],direction:w.wind_direction_10m?.[i]};
 if(air){row.t=a.t;row.rh=a.rh}if(blow)row.wind=a.wind;row.arome=Boolean(air||blow);
 return row;
}
const modes={reinforced:'Prudence renforcée · maximum des scénarios',indoor:'Couvert / intérieur · non évalué',context:'Contexte météo · indice non évalué'};
function modeTitle(key){const n=venueModes.indexOf(key);return n<0?modes[key]:(key==='open'?'Référence · ':'Scénario · ')+venueFor(sport).names[n]}
const cautious=['sheltered','reinforced'];
function chooseVenue(key){count('ventilation',venueModes.includes(key)?['terrain venté','partiellement protégé','très abrité'][venueModes.indexOf(key)]:key==='reinforced'?'prudence renforcée':'couvert');venue=key; $('venue').value=venue;displayWeekKey='';savePreference();render()}
function configureVenue(reset=false){
 const v=venueFor(sport);
 const modeled=hasProfile(sport);
 $('venue').disabled=!modeled;$('exposure').disabled=!modeled;$('venue-guide-button').hidden=!modeled;
 const riskLayer=document.querySelector('[data-layer="risk"]');riskLayer.disabled=!modeled;
 if(!modeled){venue='context';$('venue').replaceChildren(new Option('Indice sportif non évalué','context'));$('venue').value=venue;if(layer==='risk')layer='temp';}
 else if(reset && layer==='temp'){layer='risk';}
 for(const b of document.querySelectorAll('[data-layer]'))b.classList.toggle('selected',b.dataset.layer===layer);
 if(!modeled)return;
 // Default: partly protected. A more cautious choice made by the user is kept when the sport changes.
 if(![...venueModes,'reinforced','indoor'].includes(venue)||(reset&&(sport==='Padel'||!cautious.includes(venue)))||(!v.indoor&&venue==='indoor'))venue='semi';
 $('venue').replaceChildren(...venueModes.map((k,i)=>new Option(v.names[i]+(k==='semi'?' · par défaut':''),k)),new Option('Prudence renforcée · cas le plus défavorable','reinforced'),...(v.indoor?[new Option('Couvert / intérieur · non évalué','indoor')]:[]));
 $('venue').value=venue;
}
const modeNotes={reinforced:'Maximum des trois scénarios extérieurs, pas une prévision du terrain réel.',open:'Vent à hauteur de jeu estimé à 65 % du vent météo à 10 m.',semi:'Vent environnemental plafonné à 1 m/s par hypothèse.',sheltered:'Vent environnemental plafonné à 0,5 m/s par hypothèse.',indoor:'Mesures sur place et méthode adaptée nécessaires ; pas de score.',context:'Météo extérieure sur terre uniquement ; pas de score sportif.'};
function getScenarios(c,i){if(!hasProfile(sport))return {open:null,semi:null,sheltered:null,reinforced:null,indoor:null};const k=keyOf(c,i);if(!cache.has(k))cache.set(k,ventilationScenarios(getRow(c,i),forPlayer(activity(sport).profile),shadeOf(c)));return cache.get(k)}
function getRisk(c,i){return (venue==='indoor'||!hasProfile(sport))?null:getScenarios(c,i)[venue]}
function validForecast(w){
 if(!w||!Number.isFinite(Date.parse(w.fetchedAt))||!Array.isArray(w.data)||w.data.length!==communes.length)return false;
 let times=null;
 return w.data.every((d,i)=>{
  const h=d.hourly;
  if(!h||typeof d.latitude!=='number'||typeof d.longitude!=='number'||Math.abs(d.latitude-communes[i].lat)>.25||Math.abs(d.longitude-communes[i].lon)>.25||d.timezone!=='Pacific/Noumea'||!Array.isArray(h.time)||h.time.length<24||h.time.length>168||h.time.length%24!==0)return false;
  if(!times)times=h.time;
  return h.time.every((t,j)=>t===times[j]&&typeof t==='string'&&/^\d{4}-\d\d-\d\dT\d\d:00$/.test(t))&&vars.every(v=>Array.isArray(h[v])&&h[v].length===h.time.length);
 })
}
function currentDates(){return weather?weather.data[0].hourly.time.filter((_,i)=>i%24===0).slice(0,4).map(x=>x.slice(0,10)):[]}


function syncDate(keep){
 const dates=currentDates(),now=localNow(),old=keep?$('day').selectedOptions[0]?.dataset.date:null;
 $('day').replaceChildren(...dates.map((d,i)=>{const o=new Option(localDate(d,{weekday:'long',day:'numeric',month:'long'}),String(i));o.dataset.date=d;return o}));
 let target=old&&dates.includes(old)?dates.indexOf(old):dates.indexOf(now.date);
 day=target<0?0:target;if(!keep||!old||target<0)hour=target<0?12:clampHour(now.h);
 $('hour').value=hour;$('day').value=day;$('prev-day').disabled=day===0;$('next-day').disabled=day>=dates.length-1;
}
function setWeather(w,live=false){
 if(!validForecast(w))throw new Error('Réponse incomplète ou coordonnées incohérentes');
 const keep=!!weather;weather=limitForecast(w,localNow().date);fresh=live;cache.clear();displayWeekKey='';syncDate(keep);render();
}
function status(message,live=false){$('status').textContent=message;$('status').closest('.stamp').classList.toggle('live',live);$('freshness').textContent=message;$('freshness').classList.toggle('fresh',live)}
function ageText(){
 if(!weather)return 'Aucune donnée disponible';
 const age=(Date.now()-Date.parse(weather.fetchedAt))/3600000;
 const date=fmtDate(weather.fetchedAt,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
 const expired=currentDates().at(-1)<localNow().date;return (fresh?'Actualisé ':'Cache du ')+date+' · '+(expired?'prévisions expirées':age>3?'ancien (>3 h)':'heure NC');
}
let mfRecord=null,mfBusy=false;
function renderOfficial(){
 const card=$('mf-card'),status=$('mf-status'),dates=$('mf-dates'),map=$('mf-map'),v=mfRecord;
 const valid=v&&Date.parse(v.validUntil)>Date.now()&&[1,2,3,4].includes(v.level);
 const names=['','verte','jaune','orange','rouge'];
 const checked=valid&&v.status==='valid'&&Date.now()-Date.parse(v.checkedAt)<4*3600000;
 card.dataset.level=checked?String(v.level):'0';
 status.textContent=valid?(checked?'Vigilance Météo-France '+names[v.level]+(v.phenomena?.length?' : '+v.phenomena.join(', '):' (vent, pluie, vagues)'):'Dernière vigilance connue : '+names[v.level]+' · non revérifiée'):(v?.issuedAt?'Dernière archive expirée · vigilance actuelle à vérifier':'Vigilance officielle indisponible');
 dates.textContent=v?.issuedAt?'Émise '+fmtDate(v.issuedAt,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' · valable jusqu’au '+fmtDate(v.validUntil,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' (NC). Couleur la plus élevée du territoire. Cette vigilance ne couvre pas la chaleur.':'Consulter la vigilance en direct. Distincte de l’indice sportif.';
 map.hidden=!v?.mapUrl;if(v?.mapUrl)map.href=v.mapUrl;
}
async function refreshOfficial(){
 if(mfBusy)return;mfBusy=true;
 try{const r=await fetch('api/mf-vigilance.json',{cache:'no-store',signal:AbortSignal.timeout(22000)});if(!r.ok)throw Error('Archive indisponible');mfRecord=await r.json()}catch{if(mfRecord)mfRecord={...mfRecord,status:'last_known'}}finally{mfBusy=false;renderOfficial()}
}
let aromeData=null,aromeBusy=false;
function renderArome(){
 $('arome-compare').hidden=!aromeData;
 const c=getTown(),row=c?getRow(c,currentIdx(),true):null;
 const time=currentDates()[day]+'T'+String(hour).padStart(2,'0')+':00';
 const v=aromeData?.hours?.[time]?.[c?.id];
 const age=aromeAge();
 const valid=v&&age<=24&&Date.parse(time+'+11:00')>=Date.now()-3600000;
 const label=aromeData?'Run '+fmtDate(aromeData.runAt,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' NC':'';
 $('arome-indicator').textContent=valid?'Disponible':aromeData&&age>24?'Ancien':'Indisponible';
 $('arome-status').textContent=label+(valid?' · '+(c?.name??'')+' · '+hour+' h':aromeData?(age>24?' · cycle ancien, ne pas utiliser pour décider':' · échéance absente ou passée'):'Données AROME indisponibles');
 const values=[['arome-ot',row?.t,' °C'],['arome-orh',row?.rh,' %'],['arome-ow',row?.wind,' km/h'],['arome-t',valid?v.t:null,' °C'],['arome-rh',valid?v.rh:null,' %'],['arome-w',valid?v.wind:null,' km/h']];
 for(const [id,value,unit] of values)$ (id).textContent=Number.isFinite(value)?fmt(unit===' km/h'?value*3.6:value,unit===' °C'?1:0)+unit:'—';
}
async function refreshArome(){
 if(aromeBusy)return;aromeBusy=true;
 try{const r=await fetch('api/arome.json',{cache:'no-store',signal:AbortSignal.timeout(6000)});if(!r.ok)throw Error('AROME absent');aromeData=await r.json()}catch{aromeData=null}finally{aromeBusy=false;cache.clear();alternativeCache.clear();displayWeekKey='';if(weather)render();else renderArome()}
}
async function refresh(force=false){
 void refreshOfficial();void refreshArome();if(refreshing)return;refreshing=true;$('refresh').disabled=true;$('refresh').textContent='Actualisation…';status('Interrogation météo…');
 const p=new URLSearchParams({latitude:communes.map(x=>x.lat).join(','),longitude:communes.map(x=>x.lon).join(','),hourly:vars.join(','),timezone:'Pacific/Noumea',forecast_days:'4',wind_speed_unit:'ms',cell_selection:'land'});
 try{
  let w=null;
  try{const r=await fetch('api/forecast.json',{cache:'no-store',signal:AbortSignal.timeout(5000)});if(r.ok){const shared=await r.json();if(validForecast(shared)&&shared.data[0].hourly.time.includes(localNow().date+'T00:00')){centralStatus=shared.fetchedAt;if(force!==true&&Date.now()-Date.parse(shared.fetchedAt)<3*3600000)w=shared;}}}catch{}
  $('central-status').textContent=centralStatus?'Cache partagé : '+fmtDate(centralStatus,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' (heure NC)':'Cache partagé indisponible · interrogation directe';
  if(!w){const r=await fetch('https://api.open-meteo.com/v1/forecast?'+p,{signal:AbortSignal.timeout(25000)});if(!r.ok)throw new Error('HTTP '+r.status);w={fetchedAt:new Date().toISOString(),data:await r.json()};}
  setWeather(w,true);
  try{localStorage.setItem('vigie-chaleur-forecast-v1',JSON.stringify(w))}catch{}
  status(ageText(),true);if(selectedSite?.isSite)void refreshSite(true);
 }catch(e){fresh=false;if(weather&&currentDates()[0]!==localNow().date){try{setWeather(weather,false)}catch{weather=null;cache.clear();displayWeekKey='';syncDate(false);render()}}status(weather?ageText()+' · flux indisponible':'Flux météo indisponible. Réessayez.');console.warn('Prévisions indisponibles :',e.message);if(selectedSite?.isSite)void refreshSite(true)}
 finally{refreshing=false;$('refresh').disabled=false;$('refresh').textContent='↻ Actualiser'}
}
const field=(c,i)=>{const r=getRow(c,i);if(layer==='risk')return getRisk(c,i)?.score??null;if(!r)return null;return layer==='temp'?r.t:layer==='rh'?r.rh:layer==='wind'?(Number.isFinite(r.wind)?r.wind*3.6:null):r.ghi};
const scales={temp:{min:18,max:38,unit:'°C',stops:['#437ac7','#66c3c4','#e9d55b','#ee8b40','#c73450']},rh:{min:30,max:100,unit:'%',stops:['#f7c873','#b8dcdc','#55adbd','#266c9b']},wind:{min:0,max:45,unit:'km/h',stops:['#e4eef3','#76c2c1','#2b8e9a','#123d64']},solar:{min:0,max:1000,unit:'W/m²',stops:['#dde3ec','#f6e8a5','#f2a34f','#bb3d39']},risk:{min:1,max:4.9,stops:['#7fc7bf','#7fc7bf','#ffd23f','#f59331','#d92b1c'],unit:''}};
const rgb=h=>[parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)];
function color(v){
 if(!Number.isFinite(v))return colors[0];
 const s=scales[layer];
 if(layer==='risk')return colors[Math.min(4,Math.max(1,Math.floor(v)))];
 const f=Math.max(0,Math.min(1,(v-s.min)/(s.max-s.min)))*(s.stops.length-1),k=Math.min(s.stops.length-2,Math.floor(f)),a=rgb(s.stops[k]),b=rgb(s.stops[k+1]);
 return 'rgb('+a.map((x,i)=>Math.round(x+(b[i]-x)*(f-k))).join(',')+')'
}
// Interpolation neighbours never change: compute them once instead of at every redraw.
let idwCells=null;
function idwGrid(points){
 if(idwCells)return idwCells;
 const step=5,cells=[];
 for(let y=0;y<H;y+=step)for(let x=0;x<W;x+=step){
  if(!ctx.isPointInPath(mainPath,x+step/2,y+step/2,'evenodd')&&![[0,0],[step,0],[0,step],[step,step]].some(([a,b])=>ctx.isPointInPath(mainPath,x+a,y+b,'evenodd')))continue;
  const near=points.map((p,i)=>({i,d:(p.p[0]-x)**2+(p.p[1]-y)**2})).sort((a,b)=>a.d-b.d).slice(0,4).map(n=>({i:n.i,w:1/Math.max(4,n.d)}));
  cells.push({x,y,near,sum:near.reduce((s,n)=>s+n.w,0)});
 }
 return idwCells=cells;
}
function drawMap(){
 document.querySelector('.map-heading h2').textContent=layer==='risk'?'Carte du risque sportif':'Carte · '+({temp:'température',rh:'humidité',wind:'vent',solar:'rayonnement'}[layer]||'météo');
 ctx.clearRect(0,0,W,H);ctx.fillStyle='#10292d';ctx.fillRect(0,0,W,H);
 // Discrete graticule for geographical context
 ctx.strokeStyle='#1d3d42';ctx.lineWidth=.7;for(let x=164;x<=168;x++){let [px]=coords(x,-20);ctx.beginPath();ctx.moveTo(px,0);ctx.lineTo(px,H);ctx.stroke()}for(let y=-20;y>=-22;y--){let [,py]=coords(164,y);ctx.beginPath();ctx.moveTo(0,py);ctx.lineTo(W,py);ctx.stroke()}
 const points=communes.map(c=>({c,v:field(c,currentIdx()),p:coords(c.lon,c.lat)})),canopy=layer==='risk'&&exposure===null?points.find(p=>exposureOf(p.c)==='canopy'):null, mainland=points.filter(p=>!islandNames.has(p.c.name)&&Number.isFinite(p.v));
 if(mainland.length===communes.length-islandNames.size)idwGrid(mainland);
 ctx.save();ctx.clip(mainPath,'evenodd');ctx.fillStyle='#cbd5df';ctx.fillRect(0,0,W,H);
 if(mainland.length===communes.length-islandNames.size){
  const step=5;
  // A shade cloth is specific to its commune: neighbours are interpolated with the full-sun value.
  let open=null;if(canopy){exposure='sun';open=field(canopy.c,currentIdx());exposure=null}
  const values=mainland.map(p=>p===canopy?open:p.v);
  for(const cell of idwGrid(mainland)){let sv=0;for(const n of cell.near)sv+=n.w*values[n.i];ctx.fillStyle=color(sv/cell.sum);ctx.fillRect(cell.x,cell.y,step+1,step+1)}
 }
 if(canopy&&Number.isFinite(canopy.v)){ctx.fillStyle=color(canopy.v);ctx.fill(boundaries[canopy.c.idx],'evenodd')}
 ctx.restore();
 for(const item of islandPaths){ctx.fillStyle=color(points.find(p=>p.c.id===item.c.id)?.v);ctx.fill(item.path,'evenodd')}
 ctx.strokeStyle='#10292d90';ctx.lineWidth=.75;for(const p of boundaries)ctx.stroke(p);
 ctx.strokeStyle='#eadfc8';ctx.lineWidth=1;ctx.stroke(mainPath);for(const {path} of islandPaths)ctx.stroke(path);
 // Highlight selected municipality border.
 const idx=communes.findIndex(c=>c.name===selected);if(idx>=0){ctx.strokeStyle='#ffffff';ctx.lineWidth=2;ctx.stroke(boundaries[idx])}
 $('map-unavailable').hidden=points.some(p=>Number.isFinite(p.v));
 $('map-mode').textContent=(selectedSite?'Carte communale · ':'')+(layer==='risk'?modeTitle(venue):'Couche météo extérieure · indépendante du scénario');$('map-unavailable').textContent=venue==='indoor'&&layer==='risk'?'Terrain couvert : pas de score sur météo extérieure':'Données indisponibles pour cette heure';const nAvailable=points.filter(p=>Number.isFinite(p.v)).length;document.querySelector('.map-note').textContent=venue==='indoor'&&layer==='risk'?'Aucune estimation intérieure. Sélectionnez une couche météo extérieure pour le contexte.':nAvailable<33?'Données partielles : '+nAvailable+'/33 points disponibles. Les nappes de Grande Terre sont masquées si un point manque. Îles : valeur du point météo représentatif.':'Nappes indicatives interpolées entre points météo ; valeurs locales non mesurées. Îles : valeur du point représentatif, sans interpolation maritime.';if(layer==='risk')document.querySelector('.map-note').textContent+=' Indice sportif distinct de la vigilance Météo-France. Faible ≠ absence de risque.';const markerBox=$('map-markers');
 for(const btn of markerBox.children){const p=points.find(x=>x.c.id===btn.dataset.id);btn.classList.toggle('selected',p.c.name===selected);btn.setAttribute('aria-label',p.c.name+' : '+(Number.isFinite(p.v)?fmt(p.v,1)+' '+scales[layer].unit:'indisponible'));btn.title=btn.getAttribute('aria-label');btn.replaceChildren();if(prominent.has(p.c.name)||p.c.name===selected){const label=document.createElement('span');label.textContent=p.c.name;btn.append(label)}}
 const legend=$('legend');legend.replaceChildren();
 if(layer==='risk'){labels.slice(1).forEach((l,i)=>{const s=document.createElement('span'),el=document.createElement('i');el.style.background=colors[i+1];s.append(el,l);legend.append(s)})}
 else{const s=scales[layer],g=document.createElement('i');g.className='grad';g.style.background='linear-gradient(90deg,'+s.stops.join(',')+')';legend.append(s.min+' '+s.unit,g,s.max+' '+s.unit)}
 const s=document.createElement('span'),el=document.createElement('i');el.style.background=colors[0];s.append(el,'Indisponible');legend.append(s);
}
const tips=['Aucune estimation fiable pour cette heure : vérifier les conditions sur place et les consignes officielles.','Prévoir de l’eau, des vêtements respirants et des pauses. Un score faible ne garantit pas l’absence de risque.','Augmenter les pauses, réduire la durée ou l’intensité et prévoir des zones fraîches ou ombragées.','Adapter fortement la pratique, prévoir un refroidissement actif et envisager le report si les conditions ne sont pas maîtrisées.','Reporter ou suspendre l’activité et privilégier des conditions plus fraîches. Ne pas considérer ce score comme une autorisation de jouer.'];
function paintLocal(){
 const c=getTown();if(!c)return;const row=getRow(c,currentIdx()),r=getRisk(c,currentIdx()),lvl=r?.level??0;
 paintPlanner(c,lvl);
 $('place-title').textContent=c.name;paintSiteDetails();$('place-time').textContent=(row?.time?localDate(row.time.slice(0,10),{weekday:'long',day:'numeric',month:'long'})+' · '+String(hour).padStart(2,'0')+' h':'Prévision indisponible')+' · '+sport;
 $('options-summary').textContent=(!hasProfile(sport)||venue==='indoor')?'Indice non évalué':exposureNames[exposureOf(c)]+' · '+(venue==='reinforced'?'Prudence renforcée':venueFor(sport).names[venueModes.indexOf(venue)]);$('risk-caption').textContent=modeTitle(venue);$('risk-mode-detail').textContent=modeNotes[venue];$('venue-note').textContent=modeNotes[venue];$('risk-card').dataset.level=lvl;$('risk-score').textContent=r?fmt(r.score,1):'—';$('risk-label').textContent=venue==='indoor'||!hasProfile(sport)?'Non évalué':labels[lvl];
 $('temp').textContent=fmt(row?.t,1)+(Number.isFinite(row?.t)?' °C':'');$('rh').textContent=fmt(row?.rh)+(Number.isFinite(row?.rh)?' %':'');$('wind').textContent=fmt(Number.isFinite(row?.wind)?row.wind*3.6:null)+(Number.isFinite(row?.wind)?' km/h':'');$('solar').textContent=fmt(row?.ghi)+(Number.isFinite(row?.ghi)?' W/m²':'');
 $('guide-current').textContent=lvl?labels[lvl]+' · '+riskGuidance[lvl-1].action:'Voir les quatre niveaux de prévention';$('health-guide-button').dataset.level=lvl;
 $('advice').querySelector('p').textContent=!hasProfile(sport)?activity(sport).tip:venue==='indoor'?'Évaluer les conditions réelles sur le terrain couvert, notamment la chaleur rayonnante et la ventilation. Ne pas utiliser le score extérieur pour décider.':tips[lvl];
 $('exposure').value=exposureOf(c);paintRange(c);
 $('guard-note').hidden=!r?.guard;if(r?.guard)$('guard-note').textContent='Niveau relevé par prudence : chaleur et humidité (WBGT estimé '+fmt(r.guard)+' °C) au-dessus du repère pour cet effort'+(novice?' chez une personne non habituée':'')+'.';
 $('padel-note').hidden=sport!=='Padel';const p=activity(sport).profile;
 $('sport-note').textContent=activity(sport).reason;
 $('sport-spec').textContent=!p?activity(sport).reason+' Les prévisions terrestres ne décrivent pas le lieu de pratique.':'Hypothèses : '+p.met+' MET · '+p.clo+' clo · '+p.duration+' min · vitesse minimale '+p.vr+' m/s. '+(r?.fallback?'Un seuil de repli est utilisé par le modèle. ':'')+(Number.isFinite(r?.tr)?'Température radiante estimée : '+fmt(r.tr,1)+' °C.':'');
 $('forecast-place').textContent=c.name+' · '+sport+' · '+modeTitle(venue)+(c.isSite?' · point local':selectedSite?' · prévision communale':'');
 const sc=getScenarios(c,currentIdx());$('comparison').replaceChildren();$('comparison').closest('section').hidden=!p||venue==='indoor';
 if(p&&venue!=='indoor')for(const [i,k] of venueModes.entries()){const title=venueFor(sport).names[i];
  const x=sc[k],el=document.createElement('div');el.className='scenario-row';if(k===venue||(venue==='reinforced'&&sc.reinforced===x&&x))el.classList.add('active');
  const name=document.createElement('div'),b=document.createElement('b'),small=document.createElement('small'),score=document.createElement('strong');b.textContent=title;small.textContent=x?'Vent estimé : '+fmt(x.wind,1)+' m/s · air relatif min. '+fmt(Math.max(p.vr,x.wind),1)+' m/s':'Estimation indisponible';name.append(b,small);score.textContent=x?fmt(x.score,1):'—';score.style.color=textColors[x?.level??0];const thumb=makeButton('',()=>openVenueGuide(i),'scenario-thumb');thumb.setAttribute('aria-label','Voir un exemple : '+title);thumb.append(venueImage(i,title));
  const status=document.createElement('div');status.className='scenario-state';status.append(pill(x?.level??0),score);el.append(thumb,name,status);$('comparison').append(el);
 }
 const comparable=['Tennis','Pickleball'].includes(sport);const linkSport=comparable?sport.toUpperCase():sport==='Padel'?'TENNIS':null;
 $('sydney-link').href=linkSport?'https://sports-heat-tool.sydney.edu.au/?'+new URLSearchParams({sport:linkSport,loc:c.name+', New Caledonia',profile:'ADULT'}):'https://sports-heat-tool.sydney.edu.au/';
 $('sydney-link').textContent=sport==='Padel'?'Ouvrir Sydney : tennis (sport distinct, pas d’équivalent padel)':'Ouvrir le comparateur Sydney';
 $('sydney-context').textContent=comparable?c.name+' · '+sport+' · '+(row?.time??'heure indisponible')+' · '+exposureNames[exposureOf(c)].toLowerCase():'Pas de comparaison automatique pour ce sport.';
 $('compare-form').hidden=!comparable||!sc.open||shadeOf(c)!==false;
 $('compare-result').textContent='';
}
// The score depends mostly on court ventilation: always show both ends, whatever scenario is selected.
function paintRange(c){
 const box=$('risk-range'),s=getScenarios(c,currentIdx());box.replaceChildren();
 box.hidden=!s.open||!s.sheltered||venue==='indoor'||!hasProfile(sport);if(box.hidden)return;
 // Padel: court ventilation is known locally, so no range to show.
 if(sport==='Padel'){const p=document.createElement('p');p.className='range-note';p.textContent=exposureOf(c)==='canopy'?'Terrain partiellement protégé du vent, sous toile ombragère. Hypothèse prudente : la toile arrête la moitié du soleil.':'Terrain partiellement protégé du vent, comme les courts de padel calédoniens.';if(venue==='semi')box.append(p);box.hidden=venue!=='semi';return}
 for(const [name,x] of [['Terrain venté',s.open],['Terrain très abrité',s.sheltered]]){
  const row=document.createElement('span'),b=document.createElement('b');b.textContent=labels[x.level]+' · '+fmt(x.score,1);
  row.append(name+' ',b);box.append(row);
 }
 const shown=s[venue]?.level??0;
 if(s.sheltered.level>shown){const p=document.createElement('p');p.className='range-warning';p.textContent='Votre terrain est très abrité du vent ? Suivez le niveau « '+labels[s.sheltered.level]+' ».';box.append(p)}
}
const alternativeCache=new Map();
function paintPlanner(c,lvl){
 const box=$('planner'),primary=$('planner-primary'),more=$('planner-more'),alternatives=$('planner-alternatives');
 box.hidden=lvl<3;primary.replaceChildren();alternatives.replaceChildren();more.hidden=true;
 if(lvl<3)return;
 const msg=$('planner-message'),timestamp=c.isSite?siteForecast?.fetchedAt:weather?.fetchedAt;
 if(!isRecent(timestamp)){
  msg.textContent='Prévisions trop anciennes ou indisponibles pour suggérer un créneau. Actualisez la météo avant de planifier.';
  return;
 }
 const dates=currentDates(),now=localNow(),p=activity(sport).profile;
 if(!dates.includes(now.date)||!p)return;
 const params={dates,nowDate:now.date,nowHour:now.h,selectedIndex:currentIdx()};
 const find=(profile,riskAt)=>nextWindow({...params,duration:profile.duration,getRisk:riskAt});
 const slot=find(p,i=>getRisk(c,i));
 const when=w=>localDate(dates[w.day],{weekday:'long',day:'numeric',month:'short'})+' · '+String(w.hour).padStart(2,'0')+' h';
 const detail=w=>'Pic prévu '+labels[w.level].toLowerCase()+' · '+fmt(w.score,1)+' · '+w.duration+' min de pratique';
 function add(target,heading,w,description,action){
  const a=document.createElement('div');a.className='planner-option';
  const h=document.createElement('strong');h.textContent=heading;
  const t=document.createElement('b');t.textContent=when(w);t.className='planner-time';
  const sub=document.createElement('span');sub.textContent=detail(w);sub.className='planner-sub';
  const note=document.createElement('p');note.textContent=description;
  a.append(h,t,sub,note);
  if(action)a.append(makeButton('Voir ce créneau',action,'planner-select'));
  target.append(a);
 }
 msg.textContent=lvl===4?'Ne pas commencer ou suspendre la pratique. Rechercher une autre heure.':'Adapter fortement la séance ; si les précautions ne sont pas possibles, reporter.';
 if(slot)add(primary,'Prochain créneau moins risqué',slot,'Même sport, même lieu, mêmes hypothèses.',()=>{stopPlay();day=slot.day;setHour(slot.hour)});
 else{
  const p=document.createElement('p');p.className='planner-none';p.textContent='Aucun créneau ultérieur faible ou modéré trouvé sur les prévisions disponibles. Reporter et vérifier à la prochaine actualisation.';primary.append(p);
 }
 // More-open scenario is hypothetical, never a claim about another court.
 if(venue!=='open'&&sport!=='Padel'){
  const w=find(p,i=>getScenarios(c,i).open);
  if(w&&(!slot||w.day*24+w.hour<slot.day*24+slot.hour)){
   add(alternatives,'Si le terrain est réellement plus ventilé',w,'Hypothèse extérieure : '+venueFor(sport).names[0]+'. Vérifier le vent et l’exposition sur place ; aucun autre terrain n’est automatiquement déclaré moins risqué.');
  }
 }
 // A different activity uses its own existing profile, not an artificially reduced current score.
 const walk=activity('Marche').profile;
 if(p.met>walk.met){
  const key=[timestamp,c.id,exposure,novice].join('|');
  if(alternativeCache.size>20)alternativeCache.clear();
  if(!alternativeCache.has(key))alternativeCache.set(key,new Map());
  const memo=alternativeCache.get(key);
  const w=find(walk,i=>{if(!memo.has(i))memo.set(i,ventilationScenarios(getRow(c,i),forPlayer(walk),EXPOSURES[exposure??'sun']).reinforced);return memo.get(i)});
  if(w)add(alternatives,'Alternative : marche tranquille',w,'Profil exploratoire distinct, scénario prudent, météo du même point. Choisir un parcours réellement adapté ; le trajet et son microclimat ne sont pas évalués.');
 }
 const other=sitesFor(sport,c.isSite?c.town:selected).filter(x=>x.isSite&&x.id!==selectedSite?.id);
 if(other.length){
  const a=document.createElement('div');a.className='planner-option';
  const b=document.createElement('strong');b.textContent='Évaluer un autre lieu de pratique';
  const p=document.createElement('p');p.textContent='La météo sera recalculée au point choisi ; la ventilation réelle du site reste à vérifier.';
  const sel=document.createElement('select');sel.setAttribute('aria-label','Autre installation à évaluer');sel.append(new Option('Choisir un autre lieu…',''),...other.map(x=>new Option(x.name,x.id)));
  sel.addEventListener('change',()=>{if(sel.value){stopPlay();selectSite(sel.value)}});a.append(b,p,sel);alternatives.append(a);
 }
 more.hidden=!alternatives.childElementCount;
}
function makeButton(text,action,cls){const b=document.createElement('button');b.type='button';b.textContent=text;b.className=cls;
 if(cls==='marker'||cls==='site-pin'){
  // Capture the tap reliably even when a transformed map label overlaps another marker.
  let start=null; b.addEventListener('pointerdown',e=>{if(e.button!==0)return;start={id:e.pointerId,x:e.clientX,y:e.clientY};b.setPointerCapture(e.pointerId)});
  b.addEventListener('pointerup',e=>{const p=start;start=null;if(p&&p.id===e.pointerId&&Math.hypot(e.clientX-p.x,e.clientY-p.y)<12)action()});
  b.addEventListener('pointercancel',()=>{start=null});b.addEventListener('click',e=>{if(e.detail===0)action()});
 }else b.addEventListener('click',action);
 return b}
function pill(level,label=labels[level]){const s=document.createElement('span');s.className='pill';s.style.background=pale[level];s.style.color=textColors[level];s.textContent=label;return s}
function venueImage(i,description){const v=venueFor(sport),img=document.createElement('span');img.className='venue-illustration';img.setAttribute('role','img');img.setAttribute('aria-label',description+' — illustration de lieu type, non mesurée');img.style.backgroundImage='url(venues/sheet-'+v.sheet+'.webp)';img.style.backgroundPosition=(i*50)+'% '+(v.row*50)+'%';return img}
function openVenueGuide(focusIdx=-1){
 if(!hasProfile(sport))return;
 const d=$('venue-dialog'),v=venueFor(sport);$('venue-dialog-sport').textContent=sport;$('venue-cards').replaceChildren();
 venueModes.forEach((key,i)=>{const b=document.createElement('button');b.type='button';b.className='venue-card';b.dataset.mode=key;b.classList.toggle('chosen',venue===key);b.append(venueImage(i,v.names[i]));const title=document.createElement('b'),desc=document.createElement('span'),w=document.createElement('small');title.textContent=v.names[i];desc.textContent=v.descriptions[i];w.textContent=['Vent de jeu estimé à 65 % du vent extérieur','Vent supposé au plus à 1 m/s','Vent supposé au plus à 0,5 m/s'][i];b.append(title,desc,w);const action=document.createElement('span');action.className='choose-label';action.textContent=venue===key?'Scénario sélectionné':'Choisir ce scénario';b.append(action);b.addEventListener('click',()=>{chooseVenue(key);d.close()});$('venue-cards').append(b)});
 $('choose-indoor').hidden=!v.indoor;d.showModal();if(focusIdx>=0)$('venue-cards').children[focusIdx]?.focus();
}
function renderHealthGuide(){
 const r=getTown()?getRisk(getTown(),currentIdx()):null,lvl=r?.level??0;
 $('health-current').textContent=lvl?'Niveau affiché : '+labels[lvl]+' · '+sport+' · '+getTown().name+'. '+riskGuidance[lvl-1].summary+' Toutes les recommandations sont consultables ci-dessous.':'Niveau non disponible : consulter les mesures générales, mais évaluer les conditions réelles.';
 $('health-levels').replaceChildren();
 for(const g of riskGuidance){const a=document.createElement('article');a.className='health-level';a.style.setProperty('--risk-color',colors[g.level]);a.style.setProperty('--risk-pale',pale[g.level]);a.style.setProperty('--risk-text',textColors[g.level]);if(g.level===lvl)a.classList.add('current');const h=document.createElement('h3'),stat=document.createElement('span'),title=document.createElement('b'),list=document.createElement('ul');stat.className='level-marker';stat.textContent=g.title+(g.level===lvl?' · Votre niveau':'');title.textContent=g.icon+'  '+g.action;h.append(stat,title);for(const item of g.items){const li=document.createElement('li');li.textContent=item;list.append(li)}a.append(h,list);$('health-levels').append(a)}
 $('specific-title').textContent='Conseils pour '+sport;$('specific-reco').textContent=activity(sport).tip;
}
function openHealthGuide(){showView('prevention')}
$('venue-guide-button').addEventListener('click',()=>openVenueGuide());
$('health-guide-button').addEventListener('click',openHealthGuide);
$('choose-prudent').addEventListener('click',()=>{chooseVenue('reinforced');$('venue-dialog').close()});
$('choose-indoor').addEventListener('click',()=>{chooseVenue('indoor');$('venue-dialog').close()});
for(const d of document.querySelectorAll('.guide-dialog')){d.querySelector('.close-guide').addEventListener('click',()=>d.close());d.addEventListener('click',e=>{if(e.target===d){const b=d.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)d.close()}})}
function paintWeek(){
 const c=getTown(),dates=currentDates();if(!c)return;
 const wk=String(weather?.fetchedAt)+String(siteForecast?.fetchedAt)+sport+novice+exposureOf(c)+venue+c.id;
 if(displayWeekKey!==wk){
  displayWeekKey=wk;$('week').replaceChildren();
  for(let d=0;d<dates.length;d++){
   let rs=HOURS.map(h=>getRisk(c,24*d+h)?.score??null),available=rs.filter(Number.isFinite),peak=available.length===HOURS.length?Math.max(...available):null,level=peak===null?0:Math.min(4,Math.floor(peak));
   const b=makeButton('',()=>setDay(d),'day-card');b.dataset.day=d;const bold=document.createElement('b');bold.textContent=localDate(dates[d],{weekday:'short',day:'numeric',month:'short'});b.append(bold,pill(level,venue==='indoor'||!hasProfile(sport)?'Non évalué':labels[level]));
   let maxH=HOURS[rs.indexOf(peak)],s=document.createElement('span');const ts=HOURS.map(h=>getRow(c,d*24+h)?.t).filter(Number.isFinite);s.textContent=venue==='indoor'||!hasProfile(sport)?(ts.length===HOURS.length?'Air max. : '+fmt(Math.max(...ts),1)+' °C':'Météo incomplète'):available.length!==HOURS.length?'Prévision incomplète':'Pic : '+String(maxH).padStart(2,'0')+' h · '+fmt(peak,1);b.append(s);$('week').append(b);
  }
 }
 $('week').style.gridTemplateColumns='repeat('+Math.max(1,dates.length)+',minmax(0,1fr))';
 for(const b of $('week').children)b.classList.toggle('selected',Number(b.dataset.day)===day);
 $('hourly').replaceChildren();for(const h of HOURS){const r=getRisk(c,day*24+h),lvl=r?.level??0,b=makeButton('',()=>setHour(h),'hour-cell'),context=venue==='indoor'||!hasProfile(sport),t=getRow(c,day*24+h)?.t;b.classList.toggle('selected',h===hour);b.title=String(h).padStart(2,'0')+' h · '+(context?'Air extérieur '+fmt(t,1)+' °C · indice non évalué':labels[lvl]+(r?' · '+fmt(r.score,1):''));b.setAttribute('aria-label',b.title);const el=document.createElement('i');el.style.background=context?'#e4edf2':colors[lvl];el.style.setProperty('--bar-height',context?'36px':r?Math.max(12,r.score*13)+'px':'10px');if(context){el.style.color='#164362';el.textContent=Number.isFinite(t)?fmt(t)+'°':'—';el.style.display='grid';el.style.placeItems='center'}b.append(el,String(h).padStart(2,'0'));$('hourly').append(b)}
 $('hour-note').textContent=venue==='indoor'||!hasProfile(sport)?'Températures de l’air extérieur (6 h–22 h). Aucun indice de stress propre à cette activité.':'Échelle : faible (bleu-vert), modéré (jaune), élevé (orange), extrême (rouge), indisponible (gris). Scénario sélectionné ; aucune garantie de sécurité.';
}
function render(){
 if(!communes.length)return;
 $('map-hour').textContent=String(hour).padStart(2,'0')+' h';$('hour').value=hour;$('day').value=day;$('prev-day').disabled=day===0;$('next-day').disabled=day>=currentDates().length-1;
 paintLocal();renderArome();drawMap();paintWeek();renderSimple();paintSlot();if(activeView==='prevention')renderHealthGuide();
}
function populateSports(){
 const q=normalize($('sport-search').value.trim()),groups=new Map();
 const names=Object.keys(catalogue).filter(n=>!q||normalize(n+' '+catalogue[n].group).includes(q));
 for(const n of names){const group=catalogue[n].group;if(!groups.has(group)){const g=document.createElement('optgroup');g.label=group;groups.set(group,g)}
 const a=catalogue[n];groups.get(group).append(new Option(n+(!a.profile?' · météo seule':a.profile.experimental?' · approx.':''),n))}
 $('sport').replaceChildren(...groups.values());
 if(!names.includes(sport)){const g=document.createElement('optgroup');g.label='Sélection actuelle';g.append(new Option(sport,sport));$('sport').prepend(g)}
 $('sport').value=sport;$('sport-count').textContent=names.length+' activités'+(q?' trouvées':' disponibles');
}
$('sport-search').addEventListener('input',populateSports);
function configureSites(){
 const available=sitesFor(sport).sort((a,b)=>Number(b.town===selected)-Number(a.town===selected)||a.town.localeCompare(b.town,'fr')||a.name.localeCompare(b.name,'fr')),groups=new Map();
 for(const x of available){if(!groups.has(x.town)){const g=document.createElement('optgroup');g.label=x.town;groups.set(x.town,g)}groups.get(x.town).append(new Option(x.name+(x.isSite?'':' · météo communale'),x.id))}
 $('practice-site').replaceChildren(new Option('Prévision communale',''),...groups.values());$('practice-site').value=selectedSite?.id||'';
 $('site-count').textContent=available.length?available.filter(x=>x.isSite).length+' lieux géolocalisés · '+available.filter(x=>!x.isSite).length+' clubs (météo communale)':'Aucun club ou lieu référencé pour ce sport';
 $('practice-site').disabled=!available.length;
}
// Padel always starts from the partly protected court, at every visit, sport change or place change.
function resetPadelVenue(){if(sport==='Padel'&&venue!=='semi'){venue='semi';$('venue').value='semi'}}
function resetSite(){exposure=null;resetPadelVenue();siteToken++;selectedSite=null;siteForecast=null;siteElevation=null;siteLoading=false;siteMessage='';cache.clear();displayWeekKey='';configureSites()}
function setTown(name){count('commune',name);resetSite();selected=name;$('commune').value=name;configureSites();displayWeekKey='';savePreference();render()}
function selectSite(id){
 if(!id){resetSite();savePreference();render();return}
 const x=sitesFor(sport).find(z=>z.id===id);if(!x)return;count('commune',x.town);count('lieu',x.name);
 exposure=null;resetPadelVenue();siteToken++;selectedSite={...x,idx:communes.findIndex(c=>c.name===x.town)};selected=x.town;$('commune').value=selected;siteForecast=null;siteElevation=null;siteMessage=x.isSite?'Chargement du point météo et du relief…':'Prévision communale · terrain exact non géolocalisé';siteLoading=false;cache.clear();displayWeekKey='';configureSites();savePreference();render();if(x.isSite)void refreshSite()
}
async function refreshSite(keep=false){
 if(!selectedSite?.isSite||siteLoading)return;
 const site=selectedSite,token=++siteToken;siteLoading=true;
 if(!keep)siteMessage='Chargement du point météo et du relief…';else siteMessage='Actualisation du point météo…';paintSiteDetails();
 const points=terrainPoints(site);
 const q=new URLSearchParams({latitude:String(site.lat),longitude:String(site.lon),hourly:[...vars,'wind_direction_10m'].join(','),timezone:'Pacific/Noumea',forecast_days:'4',wind_speed_unit:'ms',cell_selection:'land'});
 const eq=new URLSearchParams({latitude:points.map(x=>x.lat.toFixed(6)).join(','),longitude:points.map(x=>x.lon.toFixed(6)).join(',')});
 const fetchJSON=async url=>{const r=await fetch(url,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('HTTP '+r.status);return r.json()};
 const weatherPromise=(async()=>{
  return {data:await fetchJSON('https://api.open-meteo.com/v1/forecast?'+q),fetchedAt:new Date().toISOString()}
 })().then(({data,fetchedAt})=>{
  const h=data?.hourly;if(!h||data.timezone!=='Pacific/Noumea'||Math.abs(data.latitude-site.lat)>.25||Math.abs(data.longitude-site.lon)>.25||!Array.isArray(h.time)||h.time.length!==96||!vars.every(v=>Array.isArray(h[v])&&h[v].length===h.time.length))throw Error('Point météo invalide');
  if(token!==siteToken)return;siteForecast={id:site.id,data,fetchedAt};siteMessage='Prévision au point demandée à '+fmtDate(siteForecast.fetchedAt,{hour:'2-digit',minute:'2-digit'})+' · heure NC.';cache.clear();displayWeekKey='';render()
 }).catch(()=>{if(token!==siteToken)return;siteMessage=siteForecast?'Actualisation impossible · dernière prévision locale du '+fmtDate(siteForecast.fetchedAt,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'Prévision du site indisponible · aucun score local affiché.';render()});
 const elevPromise=siteElevation?Promise.resolve():fetchJSON('https://api.open-meteo.com/v1/elevation?'+eq).then(data=>{if(token!==siteToken)return;if(terrainSummary(points,data.elevation,null))siteElevation={points,values:data.elevation};paintSiteDetails()}).catch(()=>{if(token===siteToken)paintSiteDetails()});
 await Promise.allSettled([weatherPromise,elevPromise]);if(token===siteToken){siteLoading=false;paintSiteDetails()}
}
function paintSiteDetails(){
 const x=selectedSite;$('site-details').hidden=!x;if(!x)return;
 $('site-name').textContent=x.name;$('site-address').textContent=x.address+' · '+x.town;
 $('site-info').textContent=x.info;$('site-weather-status').textContent=siteMessage;
 $('site-source').href=x.source;
 $('site-detail-label').textContent=x.isSite?'Relief et localisation du site':'Club et source';
 for(const id of ['terrain-metrics','terrain-summary','site-local-links','terrain-limit'])$(id).hidden=!x.isSite;
 if(!x.isSite){$('site-precision').textContent=x.precision;return}
 $('site-precision').textContent=x.precision+' · '+x.lat.toFixed(5)+', '+x.lon.toFixed(5)+' · coordonnées non vérifiées sur le terrain.';
 $('site-source').href=x.source;$('site-geo').href=x.geo;$('site-map').href='https://www.openstreetmap.org/?mlat='+x.lat+'&mlon='+x.lon+'#map=17/'+x.lat+'/'+x.lon;
 const direction=getRow(x,currentIdx())?.direction,summary=siteElevation?terrainSummary(siteElevation.points,siteElevation.values,direction):null;
 const meteoAlt=siteForecast?.data?.elevation;
 $('terrain-alt').textContent=summary?fmt(summary.z)+' m':Number.isFinite(meteoAlt)?fmt(meteoAlt)+' m (météo)':'—';
 $('terrain-range').textContent=summary?fmt(summary.min)+'–'+fmt(summary.max)+' m':'—';
 $('terrain-wind').textContent=summary&&Number.isFinite(summary.windward)?(summary.windward>0?'+'+fmt(summary.windward):fmt(summary.windward))+' m':'—';
 $('terrain-summary').textContent=summary?'Écart de relief maximal : '+(summary.highest>0?'+':'')+fmt(summary.highest)+' m vers '+summary.sector+'. '+(Number.isFinite(direction)?'Vent prévu venant du '+directions[Math.round(((direction%360)+360)%360/45)%8]+'. ':'Direction du vent non disponible. ')+'Indicateur de terrain, pas une mesure de ventilation.':siteLoading?'Relief en cours de chargement…':'Relief détaillé indisponible pour le moment ; aucune correction appliquée.';
}
$('practice-site').addEventListener('change',e=>selectSite(e.target.value));
function setHour(h){hour=clampHour(h);$('hour-window-note').textContent='Prévisions entre 6 h et 22 h, heure NC.';render()}
function setDay(d){day=Math.max(0,Math.min(currentDates().length-1,d));render()}
function stopPlay(){if(playing)clearInterval(playing);playing=null;$('play').textContent='▶ Lecture';$('play').setAttribute('aria-label','Animer les heures')}
async function init(){
 try{
 const r=await fetch('communes.json');if(!r.ok)throw Error('carte');communes=await r.json();communes.forEach((c,i)=>c.idx=i);
 mainPath=makePath(communes.filter(c=>!islandNames.has(c.name)));islandPaths=communes.filter(c=>islandNames.has(c.name)).map(c=>({c,path:makePath([c])}));boundaries=communes.map(c=>makePath([c]));
 for(const c of communes){const b=makeButton('',()=>setTown(c.name),'marker');b.dataset.id=c.id;const [x,y]=coords(c.lon,c.lat);b.style.left=x/W*100+'%';b.style.top=y/H*100+'%';$('map-markers').append(b);$('commune').append(new Option(c.name,c.name))}
 let pref={};try{pref=JSON.parse(localStorage.getItem('vigie-chaleur-preferences')||'{}')}catch{};if(Object.hasOwn(catalogue,pref.sport))sport=pref.sport;if(communes.some(c=>c.name===pref.town))selected=pref.town;novice=pref.novice===true;if(sport!=='Padel'&&cautious.includes(pref.venue))venue=pref.venue;populateSports();configureSites();$('sport').value=sport;$('commune').value=selected;configureVenue();
 let candidates=[];try{const w=JSON.parse(localStorage.getItem('vigie-chaleur-forecast-v1'));if(validForecast(w)&&w.data[0].hourly.time.includes(localNow().date+'T00:00'))candidates.push(w)}catch{}
 if(!candidates.length)try{const r=await fetch('api/forecast.json');const w=await r.json();if(validForecast(w)&&w.data[0].hourly.time.includes(localNow().date+'T00:00'))candidates.push(w)}catch{}
 candidates.sort((a,b)=>Date.parse(b.fetchedAt)-Date.parse(a.fetchedAt));
 if(candidates[0]){setWeather(candidates[0]);status(ageText())}else{render();status('Aucune donnée météo disponible')}
 if(pref.site&&sitesFor(sport).some(x=>x.id===pref.site))selectSite(pref.site);
 const shared=parseSlot(location.search);if(shared)openShared(shared);
 counting=true;
 await refresh();
 }catch(e){status('Impossible de charger la carte ou les prévisions.');console.error(e)}
}
$('venue').addEventListener('change',e=>chooseVenue(e.target.value));
$('compare-form').addEventListener('submit',e=>{e.preventDefault();const c=getTown(),row=getRow(c,currentIdx()),r=getScenarios(c,currentIdx()).open,s=Number($('sydney-score').value);if(!r||!row||!['Tennis','Pickleball'].includes(sport)||shadeOf(c)!==false||!Number.isFinite(s)||s<1||s>4.9)return;
 const entry={commune:c.name,sport,time:row.time,exposure:'soleil',forecast:weather.fetchedAt,local:r.base,sydney:s,recorded:new Date().toISOString()};
 try{const log=JSON.parse(localStorage.getItem('vigie-chaleur-comparisons')||'[]');log.push(entry);localStorage.setItem('vigie-chaleur-comparisons',JSON.stringify(log.slice(-500)));$('compare-result').textContent='Comparaison enregistrée sur cet appareil. Sport Chaleur '+fmt(r.base,1)+' · Sydney '+fmt(s,1)+' · écart '+fmt(r.base-s,1)+'.';}catch{$('compare-result').textContent='Impossible de sauvegarder sur cet appareil.'}
});
$('sport').addEventListener('change',e=>{sport=e.target.value;count('sport',sport);exposure=null;if(selectedSite&&!selectedSite.sports.includes(sport))resetSite();else configureSites();configureVenue(true);displayWeekKey='';savePreference();render()});
$('commune').addEventListener('change',e=>setTown(e.target.value));$('exposure').addEventListener('change',e=>{exposure=e.target.value;count('exposition',exposureNames[exposure]);displayWeekKey='';render()});
let hourFrame=0;$('hour').addEventListener('input',e=>{stopPlay();const h=Number(e.target.value);cancelAnimationFrame(hourFrame);hourFrame=requestAnimationFrame(()=>setHour(h))});
$('day').addEventListener('change',e=>{stopPlay();setDay(Number(e.target.value))});
$('prev-day').addEventListener('click',()=>{stopPlay();setDay(day-1)});$('next-day').addEventListener('click',()=>{stopPlay();setDay(day+1)});
$('now').addEventListener('click',()=>{stopPlay();const now=localNow(),d=currentDates().indexOf(now.date);if(d<0){status('Prévision actuelle absente · actualisation nécessaire');return}day=d;hour=clampHour(now.h);render();$('hour-window-note').textContent=now.h!==hour?'Heure actuelle hors plage ; '+hour+' h affichée.':'Prévisions entre 6 h et 22 h, heure NC.'});
$('play').addEventListener('click',()=>{if(playing){stopPlay();return}$('play').textContent='⏸ Pause';$('play').setAttribute('aria-label','Arrêter l’animation');playing=setInterval(()=>{if(hour===22){stopPlay();return}setHour(hour+1)},1000);if(hour===22)setHour(6)});
$('refresh').addEventListener('click',()=>refresh(true));
$('zoom').addEventListener('click',()=>{const panel=$('map-view');if(document.fullscreenElement){document.exitFullscreen?.();return}if(panel.requestFullscreen){panel.requestFullscreen().catch(()=>panel.classList.toggle('expanded'))}else panel.classList.toggle('expanded')});
for(const b of document.querySelectorAll('[data-layer]'))b.addEventListener('click',()=>{layer=b.dataset.layer;count('couche carte',b.textContent.trim());for(const x of document.querySelectorAll('[data-layer]'))x.classList.toggle('selected',x===b);drawMap()});
// Smartphone presentation layer; no changes to risk calculations or data sources.
let activeView='home',showSites=false,suggestedWindow=null,mapTransform={z:1,x:0,y:0};
function savePreference(){try{localStorage.setItem('vigie-chaleur-preferences',JSON.stringify({sport,town:selected,site:selectedSite?.id||'',venue:cautious.includes(venue)?venue:'',novice}))}catch{}}
function showView(view){
 if(!['home','map','prevention'].includes(view))return;if(view!=='home')count('onglet',view==='map'?'carte':'prévention');
 if(view==='map'){
  showSites=true;
  $('map-full-slot').append($('map-panel'));$('map-forecast-slot').append($('forecast-panel'));
 }else{
  $('main-stack').append($('forecast-panel'));$('home-map-slot').append($('map-panel'));
 }
 activeView=view;document.body.dataset.view=view;
 $('home-view').hidden=view!=='home';$('map-view-tab').hidden=view!=='map';$('prevention-view').hidden=view!=='prevention';
 $('selection-bar').hidden=view==='prevention';$('mf-card').hidden=view==='prevention';
 for(const b of document.querySelectorAll('.nav-item[data-view]')){const selected=b.dataset.view===view;b.classList.toggle('selected',selected);selected?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current')}
 if(view==='prevention'){stopPlay();renderHealthGuide()}
 if(view==='home'){showSites=false;layer=hasProfile(sport)&&venue!=='indoor'?'risk':'temp';for(const b of document.querySelectorAll('[data-layer]'))b.classList.toggle('selected',b.dataset.layer===layer);resetMapTransform()}
 if(communes.length)render();
 window.scrollTo({top:0,behavior:'instant'});
}
function renderSimple(){
 const c=getTown();if(!c)return;
 const r=getRisk(c,currentIdx()),lvl=r?.level??0,stamp=c.isSite?siteForecast?.fetchedAt:weather?.fetchedAt,
  fresh=isRecent(stamp),date=currentDates()[day],now=localNow(),past=date&&(date<now.date||date===now.date&&hour<now.h);
 $('sport-display').textContent=sport;$('location-display').textContent=selectedSite?.name||selected;
 $('quick-options').textContent=$('options-summary').textContent+(novice?' · pas habitué à la chaleur':'');for(const id of ['novice','slot-novice'])$(id).checked=novice;
 $('risk-context').textContent='Adulte en bonne santé, '+(novice?'non habitué':'habitué')+' à la chaleur · modèle pilote'+(activity(sport).profile?.experimental?' · profil exploratoire':'')+(past?' · heure passée':'')+(!fresh?' · prévision ancienne ou incomplète':'');
 // A visible status stays directly below the score when the local data is old.
 $('freshness').title=c.isSite?(siteMessage||'Prévision locale'):$('status').textContent;
 const guide=$('action-strip');guide.replaceChildren();
 const actions=lvl===4?[['⏸','Suspendre / reporter'],['❄','Se mettre au frais']]:lvl===3?[['💧','Hydratation'],['⏱','Pauses'],['❄','Refroidissement']]:lvl===2?[['💧','Hydratation'],['⏱','Pauses à l’ombre']]:lvl===1?[['💧','Hydratation'],['☀','Tenue respirante']]:[];
 for(const [icon,label] of actions){const b=makeButton('',openHealthGuide,'action-chip');const i=document.createElement('span');i.textContent=icon;i.setAttribute('aria-hidden','true');const t=document.createElement('span');t.textContent=label;b.append(i,t);guide.append(b)}guide.hidden=!actions.length;
 $('planner-disclosure').hidden=lvl<3;
 suggestedWindow=null;const p=activity(sport).profile;
 if(fresh&&p&&venue!=='indoor'&&r){
   suggestedWindow=nextWindow({dates:currentDates(),nowDate:now.date,nowHour:now.h,selectedIndex:currentIdx(),duration:p.duration,getRisk:i=>getRisk(c,i)});
 }
 $('best-window').hidden=!suggestedWindow;
 if(suggestedWindow){const w=suggestedWindow;$('best-time').textContent=(currentDates()[w.day]===now.date?'Aujourd’hui':localDate(currentDates()[w.day],{weekday:'short',day:'numeric',month:'short'}))+' · '+String(w.hour).padStart(2,'0')+' h – '+String(w.endHour).padStart(2,'0')+' h';$('best-detail').textContent='Pic estimé '+labels[w.level].toLowerCase()+' · à revérifier avant la séance.';}
 // If a high/extreme scenario has no lower-risk interval, keep the warning visible.
 else if(lvl>=3&&fresh){$('best-window').hidden=false;$('best-time').textContent='Aucun créneau faible ou modéré identifié';$('best-detail').textContent='Revoir les prévisions avant de pratiquer.'}
 $('best-select').hidden=!suggestedWindow;
 $('map-local-name').textContent=c.name;$('map-local-time').textContent=(date?localDate(date,{weekday:'short',day:'numeric',month:'short'}):'')+' · '+String(hour).padStart(2,'0')+' h'+(!fresh?' · données anciennes':'');
 $('map-local-risk').textContent=r?labels[lvl]+' · '+fmt(r.score,1):'Non évalué';$('map-local-risk').dataset.level=lvl;
 renderSiteMarkers();
}
function pickerRow(label,info,chosen,action){
 const b=makeButton('',action,'picker-row');const box=document.createElement('span'),a=document.createElement('strong');a.textContent=label;box.append(a);
 if(info){const sub=document.createElement('small');sub.textContent=info;box.append(sub)}
 const check=document.createElement('span');check.textContent=chosen?'✓':'';check.className='picker-check';b.append(box,check);b.classList.toggle('chosen',chosen);return b;
}
function pickerGroup(target,name){const h=document.createElement('h3');h.textContent=name;target.append(h)}
function renderSportPicker(){
 const q=normalize($('sport-search').value),target=$('sport-results');target.replaceChildren();
 const popular=['Padel','Tennis','Marche','Course à pied','Football','Rugby à XV','Cyclisme','Golf'];
 const add=n=>{const a=catalogue[n];target.append(pickerRow(n,a.profile?(a.profile.experimental?'Profil exploratoire':''):'Météo seule · indice non évalué',sport===n,()=>{$('sport').value=n;$('sport').dispatchEvent(new Event('change'));$('sport-picker').close()}))};
 if(!q){pickerGroup(target,'Fréquents');popular.filter(n=>catalogue[n]).forEach(add)}
 const groups=new Map();for(const [n,a] of Object.entries(catalogue)){if(!normalize(n+' '+a.group).includes(q)||(!q&&popular.includes(n)))continue;if(!groups.has(a.group))groups.set(a.group,[]);groups.get(a.group).push(n)}
 for(const [g,ls] of groups){pickerGroup(target,g);ls.forEach(add)}
 if(!target.children.length)pickerGroup(target,'Aucun sport trouvé');
}
function renderLocationPicker(){
 const q=normalize($('location-search').value),target=$('location-results');target.replaceChildren();
 const ss=sitesFor(sport).filter(x=>normalize(x.name+' '+x.town+' '+(x.address||'')).includes(q)).sort((a,b)=>Number(b.town===selected)-Number(a.town===selected)||a.name.localeCompare(b.name,'fr'));
 const cs=communes.filter(c=>normalize(c.name).includes(q)).sort((a,b)=>Number(b.name===selected)-Number(a.name===selected)||a.name.localeCompare(b.name,'fr'));
 const addSite=x=>target.append(pickerRow(x.name,x.town+(x.isSite?' · point local':' · météo communale'),selectedSite?.id===x.id,()=>{selectSite(x.id);$('location-picker').close()}));
 const addTown=c=>target.append(pickerRow(c.name,'Prévision communale',!selectedSite&&selected===c.name,()=>{setTown(c.name);$('location-picker').close()}));
 if(!q&&cs.length){pickerGroup(target,'Lieu actuel');addTown(cs.find(c=>c.name===selected)||cs[0])}
 if(ss.length){pickerGroup(target,'Installations et clubs · '+sport);ss.forEach(addSite)}
 if(cs.length){pickerGroup(target,'Communes');cs.forEach(addTown)}
 if(!target.children.length)pickerGroup(target,'Aucun lieu trouvé');
}
function resetMapTransform(){mapTransform={z:1,x:0,y:0};applyMapTransform()}
function applyMapTransform(){
 const {z}=mapTransform,v=$('map-view'),maxX=(z-1)*v.clientWidth/2,maxY=(z-1)*v.clientHeight/2;
 mapTransform.x=Math.max(-maxX,Math.min(maxX,mapTransform.x));mapTransform.y=Math.max(-maxY,Math.min(maxY,mapTransform.y));
 $('map-content').style.transform='translate('+mapTransform.x+'px,'+mapTransform.y+'px) scale('+z+')';
 $('map-content').style.setProperty('--inverse-scale',1/z);
 $('zoom-out').disabled=z<=1;$('zoom-in').disabled=z>=4;
}
function zoomMap(z){mapTransform.z=Math.max(1,Math.min(4,z));if(mapTransform.z===1)mapTransform.x=mapTransform.y=0;applyMapTransform()}
function renderSiteMarkers(){
 const box=$('site-markers');box.hidden=!showSites;
 $('map-site-toggle').setAttribute('aria-pressed',String(showSites));$('map-site-toggle').textContent=showSites?'Masquer les installations sportives':'Afficher les installations sportives';
 if(!showSites)return;
 // Stable marker nodes: a background forecast update must not interrupt a click/tap.
 const sites=sitesFor(sport).filter(s=>s.isSite),key=sites.map(s=>s.id).join('|');
 if(box.dataset.key!==key){
  box.replaceChildren();box.dataset.key=key;
  for(const site of sites){const b=makeButton('',()=>selectSite(site.id),'site-pin');const [x,y]=coords(site.lon,site.lat);b.dataset.site=site.id;b.style.left=x/W*100+'%';b.style.top=y/H*100+'%';b.title=site.name;b.setAttribute('aria-label',site.name+' · '+site.town);b.textContent='●';box.append(b)}
 }
 for(const b of box.children)b.classList.toggle('selected',selectedSite?.id===b.dataset.site);
}
function setupSimpleInterface(){
 document.body.dataset.view='home';
 for(const b of document.querySelectorAll('.nav-item[data-view]'))b.addEventListener('click',()=>showView(b.dataset.view));
 $('sport-open').addEventListener('click',()=>{$('sport-search').value='';populateSports();renderSportPicker();$('sport-picker').showModal()});
 $('sport-search').addEventListener('input',renderSportPicker);
 $('location-open').addEventListener('click',()=>{$('location-search').value='';renderLocationPicker();$('location-picker').showModal()});
 $('location-search').addEventListener('input',renderLocationPicker);
 $('options-open').addEventListener('click',()=>$('options-picker').showModal());$('options-done').addEventListener('click',()=>$('options-picker').close());
 $('settings-open').addEventListener('click',()=>$('settings-dialog').showModal());
 for(const b of document.querySelectorAll('.technical-open'))b.addEventListener('click',()=>{if($('settings-dialog').open)$('settings-dialog').close();$('technical-dialog').showModal()});
 $('map-open').addEventListener('click',()=>showView('map'));$('map-local-details').addEventListener('click',()=>showView('home'));
 $('best-select').addEventListener('click',()=>{if(suggestedWindow){const w=suggestedWindow;stopPlay();day=w.day;setHour(w.hour)}});
 $('map-site-toggle').addEventListener('click',()=>{showSites=!showSites;renderSiteMarkers()});
 $('zoom-in').addEventListener('click',()=>zoomMap(mapTransform.z*1.35));$('zoom-out').addEventListener('click',()=>zoomMap(mapTransform.z/1.35));$('zoom-reset').addEventListener('click',resetMapTransform);
 $('map-view').addEventListener('wheel',e=>{if(activeView!=='map'&&!e.ctrlKey)return;e.preventDefault();zoomMap(mapTransform.z*(e.deltaY<0?1.15:1/1.15))},{passive:false});
 const pointers=new Map();let previous=null;
 function geometry(){const a=[...pointers.values()];return a.length===1?{x:a[0].x,y:a[0].y,d:0}:a.length>=2?{x:(a[0].x+a[1].x)/2,y:(a[0].y+a[1].y)/2,d:Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y)}:null}
 const v=$('map-view');v.addEventListener('pointerdown',e=>{if((activeView!=='map'&&!document.fullscreenElement&&mapTransform.z===1)||e.target.closest('button'))return;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});previous=geometry();v.setPointerCapture(e.pointerId)});
 v.addEventListener('pointermove',e=>{if(!pointers.has(e.pointerId))return;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});const g=geometry();if(previous&&g){mapTransform.x+=g.x-previous.x;mapTransform.y+=g.y-previous.y;if(g.d&&previous.d)mapTransform.z=Math.max(1,Math.min(4,mapTransform.z*g.d/previous.d));applyMapTransform()}previous=g});
 for(const ev of ['pointerup','pointercancel','lostpointercapture'])v.addEventListener(ev,e=>{pointers.delete(e.pointerId);previous=geometry()});
 window.addEventListener('resize',applyMapTransform);applyMapTransform();
}
// « Mon créneau » : one booked session, its highest level, a cooler alternative and a message to share.
let slot=null,slotBetter=null,slotNotice='';
const slotDates=()=>currentDates();
function defaultSlot(){
 const dates=slotDates(),now=localNow();let d=day,h=hour;
 if(!dates[d]||dates[d]<now.date||(dates[d]===now.date&&h<=now.h))h=now.h+1;
 if(h>20){d=Math.min(dates.length-1,dates.indexOf(now.date)+1);h=17}
 return {date:dates[d]||now.date,start:Math.max(6,h),minutes:sport==='Padel'?90:60};
}
function slotLink(){
 const q=new URLSearchParams({s:sport,l:selectedSite?.id||selected,j:slot.date,h:String(slot.start),d:String(slot.minutes)});
 if(venue!=='semi')q.set('v',venue);if(exposure)q.set('e',exposure);if(novice)q.set('n','1');
 return location.origin+location.pathname+'?'+q;
}
const slotDay=(iso,long=true)=>localDate(iso,long?{weekday:'long',day:'numeric',month:'long'}:{weekday:'short',day:'numeric',month:'short'});
const slotRange=()=>hourLabel(slot.start)+' – '+endLabel(slot.start,slot.minutes);
const betterText=()=>slotBetter?(slotDates()[slotBetter.day]===slot.date?'à '+hourLabel(slotBetter.start):slotDay(slotDates()[slotBetter.day])+' à '+hourLabel(slotBetter.start))+' ('+labels[slotBetter.level]+')':'';
function paintSlot(){
 if(!slot||!$('slot-dialog').open)return;
 const c=getTown(),dates=slotDates(),now=localNow(),d=dates.indexOf(slot.date),rated=hasProfile(sport)&&venue!=='indoor';
 $('slot-sport').querySelector('strong').textContent=sport;$('slot-place').querySelector('strong').textContent=c.name;
 $('slot-day').replaceChildren(...(d<0?[new Option(slotDay(slot.date),slot.date)]:[]),...dates.map(x=>new Option(slotDay(x,false),x)));$('slot-day').value=slot.date;
 const starts=[];for(let h=6;h+slot.minutes/60<=22;h+=.5)starts.push(new Option(hourLabel(h),String(h)));
 $('slot-start').replaceChildren(...starts);$('slot-start').value=String(slot.start);$('slot-duration').value=String(slot.minutes);
 const riskAt=i=>getRisk(c,i),past=slot.date<now.date||(slot.date===now.date&&slot.start+slot.minutes/60<=now.h);
 const peak=rated&&d>=0&&!past?peakOf(riskAt,d,slot.start,slot.minutes):null;
 slot.peak=peak;slotBetter=peak&&peak.level>1?betterSlot({riskAt,dates,day:d,start:slot.start,minutes:slot.minutes,level:peak.level,now}):null;
 $('slot-result').dataset.level=peak?.level??0;$('slot-range').textContent=slotDay(slot.date)+' · '+slotRange();
 $('slot-level').textContent=peak?labels[peak.level]+' '+fmt(peak.score,1):past?'Créneau passé':!rated?'Non évalué':d<0?'Pas encore de prévision':c.isSite&&!siteForecast?'Chargement…':'Prévision indisponible';
 $('slot-advice').textContent=peak?slotAdvice[peak.level]:past?'Choisissez un autre jour ou une autre heure.':!rated?'Le site ne sait pas évaluer cette pratique ou ce lieu.':d<0?'Les prévisions couvrent aujourd’hui et les trois jours suivants. Rouvrez ce lien plus près de la date.':'';
 const stamp=c.isSite?siteForecast?.fetchedAt:weather?.fetchedAt,notes=[];
 if(peak&&slot.minutes>=90&&peak.level>=2)notes.push('Moment le plus risqué : vers '+hourLabel(peak.hour)+'.');
 if(peak&&sport!=='Padel'&&venue==='semi'){const s=peakOf(i=>getScenarios(c,i).sheltered,d,slot.start,slot.minutes);if(s&&s.level>peak.level)notes.push('Terrain très abrité du vent : '+labels[s.level]+'.')}
 if(peak&&!isRecent(stamp))notes.push('Prévision ancienne, à actualiser.');
 const v=mfRecord;if(v?.level>=3&&Date.parse(v.validUntil)>Date.now()&&slot.date===now.date)notes.push('Vigilance Météo-France '+['','','','orange','rouge'][v.level]+' en cours'+(v.phenomena?.length?' : '+v.phenomena.join(', '):'')+'.');
 $('slot-extra').textContent=notes.join(' ');$('slot-extra').hidden=!notes.length;
 $('slot-better').hidden=!slotBetter;if(slotBetter)$('slot-better-text').textContent='Moins chaud : '+betterText();
 for(const id of ['slot-share','slot-copy'])$(id).disabled=!peak;
 $('slot-whatsapp').hidden=!peak;if(peak)$('slot-whatsapp').href='https://wa.me/?text='+encodeURIComponent(slotMessage());
 $('slot-status').textContent=slotNotice;slotNotice='';
}
function slotMessage(){
 const c=getTown(),p=slot.peak,stamp=c.isSite?siteForecast?.fetchedAt:weather?.fetchedAt;
 return [sport+' '+slotDay(slot.date)+', '+slotRange()+', '+c.name,
  'Risque chaleur : '+labels[p.level]+' ('+fmt(p.score,1)+' au plus fort)',
  novice?'Calculé pour quelqu’un qui n’est pas habitué à la chaleur':'',
  'À prévoir : '+slotAdvice[p.level],
  slotBetter?'Moins chaud : '+betterText():'',
  'Prévision du '+fmtDate(stamp,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+', à revérifier avant de jouer : '+slotLink()].filter(Boolean).join('\n');
}
function openSlot(){if(!weather)return;slot=slot&&slotDates().includes(slot.date)?slot:defaultSlot();if(!$('slot-dialog').open)$('slot-dialog').showModal();paintSlot()}
function openShared(x){
 stat('créneau','lien partagé ouvert');
 if(Object.hasOwn(catalogue,x.sport)&&x.sport!==sport){sport=x.sport;resetSite();populateSports();$('sport').value=sport;configureVenue(true)}
 const site=sitesFor(sport).find(s=>s.id===x.place);
 if(site)selectSite(site.id);else if(communes.some(c=>c.name===x.place))setTown(x.place);
 if([...$('venue').options].some(o=>o.value===x.venue)){venue=x.venue;$('venue').value=venue}
 if(Object.hasOwn(EXPOSURES,x.exposure))exposure=x.exposure;novice=x.novice;
 cache.clear();slot={date:x.date,start:x.start,minutes:x.minutes};
 history.replaceState(null,'',location.pathname);
 $('slot-dialog').showModal();render();
}
function setupSlot(){
 for(const id of ['novice','slot-novice'])$(id).addEventListener('change',e=>{novice=e.target.checked;if(novice)count('profil','pas habitué à la chaleur');displayWeekKey='';savePreference();render()});
 $('slot-open').addEventListener('click',()=>{count('créneau','ouvert');openSlot()});
 $('slot-sport').addEventListener('click',()=>$('sport-open').click());$('slot-place').addEventListener('click',()=>$('location-open').click());
 const change=()=>{slot={date:$('slot-day').value,start:Number($('slot-start').value),minutes:Number($('slot-duration').value)};if(slot.start+slot.minutes/60>22)slot.start=22-slot.minutes/60;count('créneau','réglé');paintSlot()};
 for(const id of ['slot-day','slot-start','slot-duration'])$(id).addEventListener('change',change);
 $('slot-better-use').addEventListener('click',()=>{if(slotBetter){slot={date:slotDates()[slotBetter.day],start:slotBetter.start,minutes:slot.minutes};paintSlot()}});
 const copy=async()=>{count('créneau','copié');try{await navigator.clipboard.writeText(slotMessage());$('slot-status').textContent='Message copié.'}catch{$('slot-status').textContent='Copie refusée par le navigateur.'}};
 $('slot-copy').addEventListener('click',copy);
 $('slot-whatsapp').addEventListener('click',()=>count('créneau','partagé'));
 $('slot-share').addEventListener('click',async()=>{if(!navigator.share)return copy();count('créneau','partagé');try{await navigator.share({text:slotMessage()})}catch(e){if(e?.name!=='AbortError')await copy()}});
}
setupSlot();
setupSimpleInterface();
init();
setInterval(()=>{if(!document.hidden&&communes.length)refresh()},30*60*1000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&communes.length&&(!weather||Date.now()-Date.parse(weather.fetchedAt)>=30*60*1000||!currentDates().includes(localNow().date)))refresh()});


setInterval(()=>{if(!document.hidden)renderOfficial()},60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshOfficial()});

document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshArome()});
setInterval(()=>{if(!document.hidden)renderArome()},60000);
