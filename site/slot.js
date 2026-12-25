// « Mon créneau » : logique pure, sans affichage. Les heures sont des nombres (9.5 = 9 h 30), de 6 h à 22 h.
export const hourLabel=h=>Math.floor(h)+' h'+(h%1?' 30':'');
export const endLabel=(start,minutes)=>{const m=Math.round(start*60+minutes),r=m%60;return Math.floor(m/60)+' h'+(r?' '+String(r).padStart(2,'0'):'')};
// Niveau le plus élevé sur toutes les heures touchées par la séance. null si une heure manque.
export function peakOf(riskAt,day,start,minutes){
 const end=start+minutes/60;if(day<0||start<6||end>22)return null;
 let peak=null;
 for(let h=Math.floor(start);h<=Math.ceil(end);h++){const r=riskAt(day*24+h);if(!r||!Number.isFinite(r.score))return null;const b=r.base??r.score;if(!peak||r.score>peak.score||(r.score===peak.score&&b>peak.base))peak={level:r.level,score:r.score,base:b,hour:Math.max(h,start)}}
 return peak;
}
// Créneau de niveau inférieur : le même jour au plus près de l'heure prévue, sinon un autre jour à la même heure.
export function betterSlot({riskAt,dates,day,start,minutes,level,now}){
 const future=(d,h)=>dates[d]>now.date||(dates[d]===now.date&&h>now.h);
 const list=[];
 for(let h=6;h+minutes/60<=22;h+=.5){if(h===start||!future(day,h))continue;const p=peakOf(riskAt,day,h,minutes);if(p&&p.level<level)list.push({day,start:h,...p})}
 if(list.length){const ok=list.filter(x=>x.level<=2),pool=ok.length?ok:list;return pool.sort((a,b)=>Math.abs(a.start-start)-Math.abs(b.start-start)||a.score-b.score)[0]}
 for(let d=0;d<dates.length;d++){if(d===day||!future(d,start))continue;const p=peakOf(riskAt,d,start,minutes);if(p&&p.level<level)return {day:d,start,...p}}
 return null;
}
export const slotAdvice=['',
 'Eau, tenue légère et pauses habituelles.',
 'Pauses plus longues à l’ombre et de l’eau pour chacun.',
 'Séance plus courte, pauses longues et de quoi se refroidir : serviettes mouillées, eau fraîche. Sinon, décaler.',
 'Reporter la séance.'];
// Paramètres d'un lien partagé. Tout ce qui est inattendu est ignoré.
export function parseSlot(search){
 const q=new URLSearchParams(search),date=q.get('j'),start=Number(q.get('h')),minutes=Number(q.get('d'));
 if(!/^\d{4}-\d\d-\d\d$/.test(date||'')||!(start>=6&&start<22&&start*2%1===0)||![60,90,120].includes(minutes)||start+minutes/60>22)return null;
 return {date,start,minutes,sport:q.get('s')||'',place:q.get('l')||'',venue:q.get('v')||'',exposure:q.get('e')||'',novice:q.get('n')==='1'};
}
