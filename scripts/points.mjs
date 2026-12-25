// Liste des points à extraire d'AROME : 33 communes et installations géolocalisées.
import fs from 'node:fs';
const root=new URL('../site/',import.meta.url);
const {sites}=await import(new URL('sites.js',root));
const towns=JSON.parse(fs.readFileSync(new URL('communes.json',root)));
const points=[...towns.map(c=>({id:c.id,lat:c.lat,lon:c.lon})),...sites.filter(s=>s.isSite).map(s=>({id:s.id,lat:s.lat,lon:s.lon}))];
if(new Set(points.map(p=>p.id)).size!==points.length)throw Error('identifiants en double');
fs.writeFileSync(new URL('../points.json',import.meta.url),JSON.stringify(points));
console.log(points.length,'points');
