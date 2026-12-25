// Statistiques anonymes (GoatCounter, sans cookie). Tant que CODE est vide, rien n'est chargé ni envoyé.
const CODE='sport-chaleur-nc';
const seen=new Set(),queue=[];
let ready=false;
function send(path,title){try{window.goatcounter.count({path,title,event:true})}catch{}}
// Un même choix n'est compté qu'une fois par visite.
export function stat(kind,name){
 if(!CODE||!name)return;
 const path=kind+'/'+name;if(seen.has(path))return;seen.add(path);
 if(ready)send(path,kind+' : '+name);else if(queue.length<50)queue.push([path,kind+' : '+name]);
}
if(CODE){
 const s=document.createElement('script');s.async=true;s.src='https://gc.zgo.at/count.js';
 s.dataset.goatcounter='https://'+CODE+'.goatcounter.com/count';
 s.addEventListener('load',()=>{ready=true;for(const q of queue.splice(0))send(...q)});
 document.head.append(s);
 const n=document.getElementById('stats-note');if(n)n.hidden=false;
 window.addEventListener('appinstalled',()=>stat('installation','application installée'));
 document.getElementById('share-native')?.addEventListener('click',()=>stat('partage','bouton partager'));
 document.getElementById('share-copy')?.addEventListener('click',()=>stat('partage','lien copié'));
}
