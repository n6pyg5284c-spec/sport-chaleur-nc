// Planning layer only: never modifies risk scores, categories or profiles.
export function isRecent(fetchedAt, now=Date.now()){
 const age=now-Date.parse(fetchedAt);
 return Number.isFinite(age)&&age>=-5*60000&&age<=3*3600000;
}
// Require all hourly samples including the rounded-up end of the session.
// Never suggest past starts, cross-midnight/overnight sessions, or missing/high-risk hours.
export function nextWindow({dates, nowDate, nowHour, selectedIndex, duration, getRisk}){
 if(!Number.isFinite(duration)||duration<=0||dates.length===0)return null;
 const span=Math.ceil(duration/60);
 for(let d=0;d<Math.min(dates.length,4);d++){
  if(dates[d]<nowDate)continue;
  for(let h=6;h+span<=22;h++){
   const start=d*24+h;
   if(start<=selectedIndex||(dates[d]===nowDate&&h<=nowHour))continue;
   let peak=0,level=0,ok=true;
   for(let i=0;i<=span;i++){
    const r=getRisk(start+i);
    if(!r||!Number.isFinite(r.score)||![1,2].includes(r.level)||r.score<1||r.score>=3){ok=false;break}
    peak=Math.max(peak,r.score);level=Math.max(level,r.level);
   }
   if(ok)return {day:d,hour:h,endHour:h+span,level,score:peak,duration};
  }
 }
 return null;
}
