// Keep today and the next three calendar days in the local time zone.
// Exclude past snapshots rather than showing historical weather as a forecast.
export function limitForecast(w,date){
 const first=w.data[0].hourly.time.indexOf(date+'T00:00');
 if(first<0)throw Error('Prévisions disponibles hors de la période actuelle');
 return {...w,data:w.data.map(d=>({...d,hourly:Object.fromEntries(Object.entries(d.hourly).map(([k,v])=>[k,Array.isArray(v)?v.slice(first,first+96):v]))}))};
}
