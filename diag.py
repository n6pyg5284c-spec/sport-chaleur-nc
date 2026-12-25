import json,urllib.request as u,datetime as D,gzip,csv,io,math,re,collections,concurrent.futures as cf
def get(x,t=90):return u.urlopen(u.Request(x,headers={'User-Agent':'sport-chaleur-nc'}),timeout=t).read()
rs=[]
d=json.loads(get('https://www.data.gouv.fr/api/1/datasets/donnees-climatologiques-de-base-horaires/'))
print('licence',d['license'],len(d['resources']))
rs=[r for r in d['resources'] if '988' in (r['title']+r['url'])]
for r in rs:print(r['title'],r['url'],r.get('last_modified'))
r=[x for x in rs if 'latest' in x['url']][0]
rows=list(csv.DictReader(io.StringIO(gzip.decompress(get(r['url'])).decode('utf-8','replace')),delimiter=';'))
print(len(rows),max(x['AAAAMMJJHH'] for x in rows));print(list(rows[0])[:14])
rec=[x for x in rows if x['AAAAMMJJHH']>='2026121000']
st=collections.defaultdict(dict)
fl=lambda v:float(v) if v not in('',None) else None
for x in rec:
    st[(x['NUM_POSTE'],x['NOM_USUEL'].strip(),float(x['LAT']),float(x['LON']),x['ALTI'])][x['AAAAMMJJHH']]=(fl(x.get('T')),fl(x.get('U')),fl(x.get('FF')))
use=[]
for k,v in st.items():
    n=sum(1 for a in v.values() if a[2] is not None and a[0] is not None);
    if n>150:use.append(k);print(k,n,'max',max(v))
B='https://meteofrance-pnt.s3.rbx.io.cloud.ovh.net/'
def url(t,h):r=t.strftime('%Y-%m-%dT%H:00:00Z');return f'{B}pnt/{r}/arome-om/NCALED/0025/SP1/arome-om-NCALED__0025__SP1__{h:03d}H__{r}.grib2'
for back in range(0,20):
    t=D.datetime(2026,12,25,6)-D.timedelta(days=back)
    try:
        with u.urlopen(u.Request(url(t,1),method='HEAD'),timeout=20) as q:print('arome dispo',t,q.status)
    except Exception as e:print('arome',t,str(e)[:40]);break
json.dump([[list(k),v] for k,v in st.items() if k in use],open('obs.json','w'))
q='https://previous-runs-api.open-meteo.com/v1/forecast?latitude='+','.join(str(k[2]) for k in use)+'&longitude='+','.join(str(k[3]) for k in use)+'&hourly=wind_speed_10m_previous_day1,temperature_2m_previous_day1,relative_humidity_2m_previous_day1&wind_speed_unit=ms&timezone=UTC&start_date=2026-12-10&end_date=2026-12-25&cell_selection=land'
try:
    om=json.loads(get(q));om=om if isinstance(om,list) else [om]
    A=collections.defaultdict(list)
    for k,o in zip(use,om):
        h=o['hourly'];w=[];tt=[];hh=[]
        for i,s in enumerate(h['time']):
            key=s[:13].replace('-','').replace('T','');ob=st[k].get(key);loc=(int(s[11:13])+11)%24
            if not ob or not 8<=loc<=17:continue
            a,b,c=h['wind_speed_10m_previous_day1'][i],h['temperature_2m_previous_day1'][i],h['relative_humidity_2m_previous_day1'][i]
            if None in(a,b) or None in(ob[0],ob[2]):continue
            w.append((a,ob[2]));tt.append((b,ob[0]));
            if c is not None and ob[1] is not None:hh.append((c,ob[1]))
        f=lambda z:(round(sum(p-q for p,q in z)/len(z),2),round(sum(abs(p-q) for p,q in z)/len(z),2)) if z else None
        if w:print('OM',k[1],'obs vent moy',round(sum(q for _,q in w)/len(w),1),'vent biais/ecart',f(w),'T',f(tt),'HR',f(hh),len(w))
except Exception as e:print('om',e)
