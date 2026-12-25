import {regionalPoints,regionalClubs} from './regional-sites.js';
// Point représentatif des établissements (WGS84), et non localisation de chaque court.
// Le nombre de pistes indiqué par le gestionnaire prévaut sur la liste de la Ligue.
const L='https://www.liguetennis-caledonie.com/ou-pratiquer-le-padel/', P='https://www.padelnc.nc/', M='https://www.noumea.nc/noumea-dynamique/sport/equipements-sportifs-municipaux';
const pilotSites=[
 {id:'tco',name:'TC Olympique – Vallée-des-Colons',town:'Nouméa',lat:-22.27735,lon:166.45854,sports:['Padel','Tennis','Squash'],address:'57 rue Taragnat',info:'5 pistes de padel extérieures (Padel NC).',source:P,geo:'https://www.cartes-2-france.com/sport/E005I988180037/terrain-de-padel-n-1.php',precision:'Point d’une piste répertoriée'},
 {id:'tcr',name:'TC Receiving – Anne-Marie Morault',town:'Nouméa',lat:-22.29237,lon:166.44567,sports:['Padel','Tennis','Football à 5 (extérieur)','Beach-volley'],address:'1 rue Marcel-Kollen',info:'5 pistes extérieures selon Padel NC ; la Ligue et le Tennis Social Club en indiquent 3.',source:P,geo:'https://mapcarta.com/W68552112',precision:'Centre du complexe OSM'},
 {id:'tcmc',name:'TC Mont-Coffyn',town:'Nouméa',lat:-22.27984,lon:166.44488,sports:['Padel','Tennis','Football à 5 (extérieur)'],address:'11 rue du Général Sarrail',info:'4 pistes selon le site du club (5e annoncée), 5 selon la Ligue : nombre effectivement ouvert à confirmer.',source:'https://www.tcmc.nc/padel',geo:'https://www.cartes-2-france.com/activites/I988180067/centre-tennistique-du-mont-coffyn.php',precision:'Point du complexe Data ES'},
 {id:'ligue',name:'Centre de Ligue – Ouen Toro',town:'Nouméa',lat:-22.30867,lon:166.45133,sports:['Padel','Tennis'],address:'1 promenade Pierre-Vernier',info:'2 pistes de padel (Ligue).',source:'https://www.liguetennis-caledonie.com/les-infrastructures/',geo:'https://www.cartes-2-france.com/activites/I988180040/centre-tennistique-marie-louise-lhuillier.php',precision:'Point du complexe Data ES'},
 {id:'auteuil',name:'TC d’Auteuil – Philippe Blasco',town:'Dumbéa',lat:-22.207284174,lon:166.476499389,sports:['Padel','Tennis'],address:'29 avenue d’Auteuil, Koutio',info:'2 pistes de padel (Ligue).',source:L,geo:'https://data.gouv.nc/explore/dataset/atlas-equipements-publics-serail/table/',precision:'Point du complexe SERAIL'},
 {id:'boulari',name:'Padel Mont-Dore – Boulari',town:'Mont-Dore',lat:-22.22724,lon:166.51684,sports:['Padel','Pétanque (profil bowls)'],address:'Boulodrome de Boulari',info:'2 pistes extérieures selon le gestionnaire ; 3e annoncée et recensée par un annuaire, à confirmer.',source:P,geo:'https://mapcarta.com/fr/W642015087',precision:'Point du boulodrome proche ; piste à confirmer'},
 {id:'numa',name:'Stade Numa-Daly – Magenta',town:'Nouméa',lat:-22.26551,lon:166.46784,sports:['Football','Rugby à XV','Rugby à XIII','Rugby à 7','Athlétisme (terrain)','Course à pied','Touch rugby'],address:'Complexe sportif de Magenta',info:'Stade extérieur polyvalent.',source:'https://djs.gouv.nc/equipements-et-sites/les-equipements-de-la-nouvelle-caledonie',geo:'https://www.cartes-2-france.com/sport/E001I988180003/stade-de-football-numa-daly.php',precision:'Point du terrain Data ES'},
 {id:'vernier',name:'Promenade Pierre-Vernier',town:'Nouméa',lat:-22.29648,lon:166.45833,sports:['Marche','Marche rapide','Marche nordique','Marche / randonnée douce','Course à pied','Cyclisme','Fitness / renforcement extérieur','Skateboard / trottinette / roller'],address:'Côte-Blanche – promenade littorale',info:'Parcours du bord de mer ; un seul point représentatif, pas tout l’itinéraire.',source:'https://www.noumea.nc/noumea-dynamique/lieux-incontournables/promenade-pierre-vernier',geo:'https://mapcarta.com/fr/W548268615',precision:'Point représentatif du parcours'},
 {id:'ouentoro',name:'Parc naturel du Ouen-Toro – sommet',town:'Nouméa',lat:-22.305,lon:166.45454,sports:['Marche','Marche rapide','Marche nordique','Marche / randonnée douce','Randonnée sportive','Trail','Course à pied'],address:'Parc Albert-Etuvé et Lucien-Audet',info:'Point haut du parc ; le relief et l’ombre varient selon le sentier.',source:'https://www.noumea.nc/noumea-dynamique/parcs-jardins/parc-naturel-du-ouen-toro',geo:'https://mapcarta.com/fr/16624018',precision:'Point sommital approximatif OSM'},
 {id:'boules',name:'Boulodrome du Ouen-Toro',town:'Nouméa',lat:-22.30721,lon:166.45169,sports:['Pétanque (profil bowls)'],address:'Val-Plaisance',info:'Boulodrome répertorié.',source:M,geo:'https://mapcarta.com/W552239142',precision:'Point du boulodrome OSM'},
 {id:'rivland',name:'Rivland Padel Club',town:'Païta',lat:-22.159381,lon:166.369408,sports:['Padel'],address:'Rue Frédéric Martin / route de Gadji, Rivland Resort',info:'4 pistes. Point cartographique local (sortir.nc) ; un autre annuaire positionne le club à environ 160 m de ce repère. Terrain partiellement protégé du vent, signalé localement.',source:'https://www.rivlandpadel.nc/',geo:'https://sortir.nc/fr/lieux/rivland-padel-club',precision:'Repère du complexe, non centre de piste'},
 {id:'koutio-padel',name:'Padel Social Club – Padel Foot Dumbéa',town:'Dumbéa',lat:-22.2163946,lon:166.4713753,sports:['Padel','Football à 5 (extérieur)'],address:'Promenade de Koutio, complexe sportif Dumbéa Centre',info:'3 pistes recensées par Padelduels ; permis de construire pour 5 dont 3 couvertes, en deux tranches. Vérifier le nombre ouvert et choisir le scénario couvert non évalué si nécessaire.',source:'https://www.ville-dumbea.nc/sites/default/files/2025-07/Extrait%20PC_2025_0015%20publie%20le%20250725.pdf',geo:'https://padelduels.com/nl/court/padel-social-club-39d9710b',precision:'Point du club publié, centre de piste non vérifié'},
].map(x=>({...x,isSite:true}));
const bacoPadel={id:'kone-padel-baco',name:'Padel Koné – Baco (Shell / Stone Grill)',town:'Koné',sports:['Padel'],lat:-21.099590,lon:164.896592,address:'Secteur Shell Baco / Stone Grill, 875 rue Camu ni Xa, GDPL de Baco',info:'Emplacement des pistes signalé par un utilisateur : proximité immédiate de la station Shell Baco et du Stone Grill. Coordonnées du Stone Grill publiées par Nouvelle-Calédonie Tourisme ; position exacte et nombre de pistes à confirmer. Pistes sous toile ombragère, signalé localement.',source:'https://www.nouvellecaledonie.travel/offres/stone-grill-steakhouse-kone-fr-4085936/',geo:'https://www.nouvellecaledonie.travel/offres/korail-station-shell-pacific-energy-baco-kone-fr-3914429/',precision:'Repère météo du Stone Grill voisin (pas le centre des pistes)',isSite:true,regional:true};
export const sites=[...pilotSites,...regionalPoints,...regionalClubs,bacoPadel];
export const sitesFor=(sport,town)=>sites.filter(x=>x.sports.includes(sport)&&(!town||x.town===town));
export const directions=['N','NE','E','SE','S','SO','O','NO'];
// WGS84 approximation for a radius <=1 km; 8 bearings, two rings.
// Copernicus GLO-90 grid values characterize terrain, not obstacles/buildings.
export function terrainPoints(site){
 const out=[{lat:site.lat,lon:site.lon,distance:0,bearing:null}];
 for(const distance of [300,900])for(let j=0;j<8;j++){
  const rad=j*Math.PI/4;out.push({lat:site.lat+distance*Math.cos(rad)/111320,lon:site.lon+distance*Math.sin(rad)/(111320*Math.cos(site.lat*Math.PI/180)),distance,bearing:j*45});
 }
 return out;
}
export function terrainSummary(points,elevations,bearing){
 if(!Array.isArray(elevations)||elevations.length!==points.length||!elevations.every(Number.isFinite))return null;
 const z=elevations[0],min=Math.min(...elevations),max=Math.max(...elevations);
 let highest=null,windward=null,sector=null;
 for(let j=0;j<8;j++){
  const matches=points.map((p,i)=>({...p,z:elevations[i]})).filter(p=>p.bearing===j*45);
  const highestHere=Math.max(...matches.map(p=>p.z-z));
  if(highest===null||highestHere>highest){highest=highestHere;sector=directions[j]}
  if(Number.isFinite(bearing)&&j===Math.round(((bearing%360)+360)%360/45)%8)windward=highestHere;
 }
 return {z,min,max,highest,sector,windward};
}
