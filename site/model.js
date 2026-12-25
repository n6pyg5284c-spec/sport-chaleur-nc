// MIT adaptation of pythermalcomfort (Federico Tartarini, 2019), PHS ISO 7933:2023.
// Code: https://github.com/pythermalcomfort/pythermalcomfort ; licence included.
// Independent JavaScript port of the fixed adult scalar and sports threshold logic.
export const sports={
 'Padel':{clo:.4,met:7,vr:.5,duration:60,experimental:true},
 'Tennis':{clo:.4,met:7,vr:.75,duration:60},
 'Pickleball':{clo:.4,met:6.5,vr:.5,duration:60},
 'Football':{clo:.47,met:7.5,vr:1,duration:45},
 'Rugby à XV':{clo:.47,met:7.5,vr:.75,duration:45},
 'Rugby à XIII':{clo:.47,met:7.5,vr:.75,duration:45},
 'Touch rugby':{clo:.4,met:7.5,vr:.75,duration:45},
 'Course à pied':{clo:.37,met:7.5,vr:2,duration:60},
 'Athlétisme (terrain)':{clo:.3,met:7,vr:1,duration:60},
 'Cyclisme':{clo:.4,met:7,vr:3,duration:60},
 'VTT':{clo:.55,met:7.5,vr:3,duration:60},
 'Basketball (extérieur)':{clo:.37,met:7.5,vr:.75,duration:45},
 'Volley-ball (extérieur)':{clo:.37,met:6.8,vr:.75,duration:60},
 'Cricket':{clo:.7,met:6,vr:.75,duration:120},
 'Golf':{clo:.5,met:5,vr:.5,duration:180},
 'Marche / randonnée douce':{clo:.5,met:5,vr:.5,duration:180},
 'Pétanque (profil bowls)':{clo:.5,met:5,vr:.5,duration:180,experimental:true},
 'Tir à l’arc':{clo:.75,met:4.5,vr:.5,duration:180},
 'Baseball':{clo:.7,met:6,vr:.75,duration:120},
 'Hockey sur gazon':{clo:.6,met:7.4,vr:.75,duration:45},
 'Équitation':{clo:.9,met:7.4,vr:3,duration:60},
 'Escalade':{clo:.6,met:7.5,vr:1,duration:45}
};
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v)), finite=(...x)=>x.every(Number.isFinite);
const cEq=Math.exp(-.1), cSk=Math.exp(-1/3), cSw=cEq;
const metFactor=58.15;
export function phs(tdb,tr,rh,v,sport){
 if(!finite(tdb,tr,rh,v,sport.met,sport.clo,sport.duration)||rh<0||rh>100||v<0)return null;
 const met=sport.met*metFactor, clo=sport.clo, duration=sport.duration;
 const pa=.6105*Math.exp(17.27*tdb/(tdb+237.3))*rh/100;
 const area=.202*75**.425*1.8**.725, spHeat=metFactor*75/area;
 const swMax=500, wMax=1, fcl=1+.28*clo, iaSt=.111, itotSt=clo*.155+iaSt/fcl;
 const walk=Math.min(.0052*(met-58),.7), vux=Math.min(v,3), wax=Math.min(walk,1.5);
 const corrCl=Math.min(1,1.044*Math.exp((.066*vux-.398)*vux+(.094*wax-.378)*wax));
 const corrIa=Math.min(1,Math.exp((.047*v-.472)*v+(.117*wax-.342)*wax));
 const corrTot=clo<=.6?((.6-clo)*corrIa+clo*corrCl)/.6:corrCl;
 const itotDyn=itotSt*corrTot, iclDyn=itotDyn-corrIa*iaSt/fcl;
 const imDyn=Math.min(.4*((2.6*corrTot-6.5)*corrTot+4.9),.9), rt=itotDyn/imDyn/16.7;
 const tExp=28.56+.115*tdb+.641*pa, cres=.001516*met*(tExp-tdb), eres=.00127*met*(59.34+.53*tdb-11.63*pa);
 const z=v>1?8.7*v**.6:3.5+5.2*v;
 const hc=Math.max(2.38*Math.abs(tr+.1-tdb)**.25,z), auxR=5.67e-8*.77, fclr=(1-.54)*.97+.54*(1-.42);
 const tCrEqMet=.0036*met+36.6, skClBase=12.165+.02017*tdb+.04361*tr+.19354*pa-.25315*v+.005346*met, skNuBase=7.191+.064*tdb+.061*tr+.198*pa-.348*v;
 let sk=34.1,cr=36.8,re=36.8,crEq=36.8,wg=.3,evap=0,sw=0;
 for(let minute=1;minute<=duration;minute++){
  const sk0=sk,re0=re,cr0=cr,eq0=crEq,wg0=wg;
  crEq=eq0*cEq+tCrEqMet*(1-cEq);
  const storedEq=spHeat*(crEq-eq0)*(1-wg0);
  const skCl=skClBase+.51274*re,skNu=skNuBase+.616*re;
  const skEq=clo>=.6?skCl:clo<=.2?skNu:skNu+2.5*(skCl-skNu)*(clo-.2);
  sk=minute===1?skEq:sk0*cSk+skEq*(1-cSk);
  const psk=.6105*Math.exp(17.27*sk/(sk+237.3));
  let tcl=tr+.1,hr=0,converged=false;
  for(let i=0;i<=1000;i++){
   const tk=tcl+273,rk=tr+273;
   hr=fclr*auxR*(tk**2+rk**2)*(tk+rk);
   const next=iclDyn===0?sk:(fcl*(hc*tdb+hr*tr)+sk/iclDyn)/(fcl*(hc+hr)+1/iclDyn);
   if(Math.abs(tcl-next)<=.001){converged=true;break} tcl=(tcl+next)/2;
  }
  if(!converged)return null;
  const convection=fcl*hc*(tcl-tdb), radiation=fcl*hr*(tcl-tr);
  let eMax=(psk-pa)/rt;if(eMax===0)eMax=.001;
  let eReq=met-storedEq-cres-eres-convection-radiation, wReq=eReq/eMax, swReq;
  if(eReq<=0){eReq=0;swReq=0}else if(eMax<=0){eMax=0;swReq=swMax}else if(wReq>=1.7){swReq=swMax}
  else{const eff=Math.max(.05,wReq>1?(2-wReq)**2/2:1-wReq**2/2);swReq=Math.min(eReq/eff,swMax)}
  sw=sw*cSw+swReq*(1-cSw);let ep=0;
  if(sw<=0){sw=0}else{const k=eMax/Math.max(sw,1e-6);let wp=k>=.5?-k+Math.sqrt(k*k+2):1;wp=Math.min(wp,wMax);ep=wp*eMax}
  const ds=eReq-ep+storedEq;
  let nextCr=cr0;converged=false;
  for(let i=0;i<=1000;i++){
   wg=clamp(.3-.09*(nextCr-36.8),.1,.3);
   cr=(ds/spHeat+sk0*wg0/2-sk*wg/2+cr0*(1-wg0/2))/(1-wg/2);
   if(Math.abs(cr-nextCr)<=.001){converged=true;break}nextCr=(nextCr+cr)/2;
  }
  if(!converged)return null;
  re=re0+(2*cr-1.962*re0-1.31)/9;evap+=sw+eres;
 }
 return {core:cr,sweat:evap*2.67*area/1.8/60};
}
// Bracketed root search (Illinois false position + bisection guard): same roots as plain bisection, fewer PHS runs.
function root(f){
 for(const [aa,bb] of [[0,36],[20,50]]){
  let a=aa,b=bb,fa=f(a),fb=f(b);
  if(!finite(fa,fb))continue;if(fa===0)return a;if(fb===0)return b;if(fa*fb>0)continue;
  let side=0,last=NaN;
  for(let i=0;i<60;i++){
   let m=i%5===4?(a+b)/2:(a*fb-b*fa)/(fb-fa);
   if(!(m>a&&m<b))m=(a+b)/2;
   const fm=f(m);if(!Number.isFinite(fm))return null;
   if(fm===0||Math.abs(m-last)<.0002)return m;
   last=m;
   if(fa*fm>0){a=m;fa=fm;if(side===1)fb/=2;side=1}
   else{b=m;fb=fm;if(side===-1)fa/=2;side=-1}
   if(b-a<.0005)return (a+b)/2;
  }
  return (a+b)/2;
 }
 return null;
}
// Same threshold definitions as current pythermalcomfort sports_heat_stress_risk; unrounded roots.
export function risk(t,tr,rh,wind,sport){
 if(!finite(t,tr,rh,wind)||rh<0||rh>100||wind<0||!sport)return null;
 if(t<23)return {level:1,score:1,thresholds:[23,25,26]};
 const v=Math.max(wind,sport.vr);
 // PHS validity outside ISO input envelope is uncertain; do not silently extrapolate beyond plausible forecast.
 if(t>50||tr>80||tr<0||v>10)return null;
 const mediumRoot=root(x=>{const q=phs(x,tr,rh,v,sport);return q?q.sweat/sport.duration*45-850:NaN});
 const extremeRoot=root(x=>{const q=phs(x,tr,rh,v,sport);return q?q.core-40:NaN});
 const med=mediumRoot??34.5,ext=extremeRoot??43.5;
 const m=clamp(med,23,34.5), h=clamp((med+ext)/2,25,39), e=clamp(ext,26,43.5);
 const raw=t<m?1+(t-23)/(m-23):t<h?2+(t-m)/(h-m):t<e?3+(t-h)/(e-h):4+(t-e)/5*.9;
 const s=clamp(raw,1,4.9);
 return {level:Math.min(4,Math.floor(s)),score:Math.floor((s+1e-9)*10)/10,thresholds:[m,h,e],fallback:mediumRoot===null||extremeRoot===null};
}
// Independent local MRT approximation. Direct beam: projected area factor of a standing person as a function
// of solar altitude (VDI 3787-2 / Fanger fit), so a high midday sun hits a small body area. Diffuse and
// ground-reflected: view factors 0.5, shortwave absorptivity 0.7, emissivity 0.95, albedo 0.2.
// Longwave background assumed air temperature; shaded scenario excludes shortwave.
const RAD=Math.PI/180;
export const projectedArea=alt=>{const g=clamp(alt,0,90);return .308*Math.cos(g*(1-g*g/48402)*RAD)};
// Solar altitude in degrees. time: local New Caledonia time 'YYYY-MM-DDTHH:MM' (UTC+11).
export function solarAltitude(lat,lon,time){
 const ms=Date.parse(time+':00Z');if(!finite(lat,lon,ms))return null;
 const d=new Date(ms),n=(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate())-Date.UTC(d.getUTCFullYear(),0,0))/864e5;
 const g=2*Math.PI/365*(n-1+(d.getUTCHours()-12)/24);
 const eot=229.18*(.000075+.001868*Math.cos(g)-.032077*Math.sin(g)-.014615*Math.cos(2*g)-.040849*Math.sin(2*g));
 const de=.006918-.399912*Math.cos(g)+.070257*Math.sin(g)-.006758*Math.cos(2*g)+.000907*Math.sin(2*g)-.002697*Math.cos(3*g)+.00148*Math.sin(3*g);
 const solar=d.getUTCHours()+d.getUTCMinutes()/60+(eot+4*(lon-165))/60, w=15*(solar-12)*RAD;
 return Math.asin(clamp(Math.sin(lat*RAD)*Math.sin(de)+Math.cos(lat*RAD)*Math.cos(de)*Math.cos(w),-1,1))/RAD;
}
// shade: false = full sun, true = ideal shade, number = share of sunlight passing through (shade cloth).
export function mrt(t,ghi,dni,dhi,shade=false,alt=null){
 if(!finite(t,ghi,dni,dhi)||[ghi,dni,dhi].some(x=>x<0))return null;
 // Unknown sun position: keep the larger, more cautious area.
 const fp=Number.isFinite(alt)?projectedArea(alt):.308;
 const passing=shade===true?0:typeof shade==='number'?clamp(shade,0,1):1;
 const absorbed=passing*.7*(fp*dni+.5*dhi+.1*ghi);
 return ((t+273.15)**4+absorbed/(.95*5.670374419e-8))**.25-273.15;
}
export function calc(row,sport,shade=false){
 if(!row)return null;
 const tr=mrt(row.t,row.ghi,row.dni,row.dhi,shade,row.alt);
 if(tr===null||!finite(row.wind,row.rh))return null;
 const v=row.wind*.65; // estimated at playing height, distinct from official SMA wind downscaling
 const r=risk(row.t,tr,row.rh,v,sport);
 return r?{...r,tr,wind:v}:null;
}

// Sensitivity scenarios, not venue forecasts or calibrated thresholds.
export function ventilationScenarios(row,sport,shade=false){
 const open=calc(row,sport,shade);
 if(!open)return {open:null,semi:null,sheltered:null,reinforced:null,indoor:null};
 const capped=cap=>{
  const wind=Math.min(open.wind,cap);
  if(wind===open.wind)return open;
  const r=risk(row.t,open.tr,row.rh,wind,sport);
  return r?{...r,tr:open.tr,wind}:null;
 };
 const semi=capped(1),sheltered=capped(.5);
 const all=[open,semi,sheltered];
 const reinforced=all.every(Boolean)?all.reduce((a,b)=>b.score>a.score?b:a):null;
 return {open,semi,sheltered,reinforced,indoor:null};
}
