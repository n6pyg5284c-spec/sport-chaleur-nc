import json,urllib.request as u,datetime as D,gzip,csv,io,math,re,collections,concurrent.futures as cf
SKIP={'SURPRISE','CHESTERFIELD','PHARE AMEDEE'}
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
    kk=(D.datetime.strptime(x['AAAAMMJJHH'],'%Y%m%d%H')-D.timedelta(hours=11)).strftime('%Y%m%d%H')
    st[(x['NUM_POSTE'],x['NOM_USUEL'].strip(),float(x['LAT']),float(x['LON']),x['ALTI'])][kk]=(fl(x.get('T')),fl(x.get('U')),fl(x.get('FF')))
use=[]
for k,v in st.items():
    n=sum(1 for a in v.values() if a[2] is not None and a[0] is not None);
    if n>150:use.append(k);print(k,n,'max',max(v))
B='https://meteofrance-pnt.s3.rbx.io.cloud.ovh.net/'
def url(t,h):r=t.strftime('%Y-%m-%dT%H:00:00Z');return f'{B}pnt/{r}/arome-om/NCALED/0025/SP1/arome-om-NCALED__0025__SP1__{h:03d}H__{r}.grib2'
json.dump([[list(k),v] for k,v in st.items() if k in use],open('obs.json','w'))
q='https://previous-runs-api.open-meteo.com/v1/forecast?latitude='+','.join(str(k[2]) for k in use)+'&longitude='+','.join(str(k[3]) for k in use)+'&hourly=wind_speed_10m_previous_day1,temperature_2m_previous_day1,relative_humidity_2m_previous_day1&wind_speed_unit=ms&timezone=UTC&start_date=2026-12-10&end_date=2026-12-25&cell_selection=land'
import eccodes as e,numpy as np
om=json.loads(get(q))
runs=[D.datetime(2026,12,d,6) for d in range(11,25)]
def load(a):
    t,h=a
    try:b=get(url(t,h),120)
    except Exception as x:return a,None
    out={}
    for m in b.split(b'GRIB')[1:]:
        g=e.codes_new_from_message(b'GRIB'+m);n=e.codes_get(g,'shortName')
        if n in('10si','2t','2r'):out[n]=e.codes_get_values(g).reshape(491,521).astype('f4')
        e.codes_release(g)
    return a,out
jobs=[(t,h) for t in runs for h in range(15,25)]
with cf.ThreadPoolExecutor(8) as ex:G=dict(ex.map(load,jobs))
print('fichiers',sum(v is not None for v in G.values()),'/',len(jobs))
def cells(la,lo):
    i=(-13.75-la)/.025;j=(lo-158.5)/.025;return [(a,b) for a in(int(i),int(i)+1) for b in(int(j),int(j)+1)]
def near(la,lo):return (round((-13.75-la)/.025),round((lo-158.5)/.025))
tot=collections.defaultdict(list)
f=lambda z:(round(sum(p-q for p,q in z)/len(z),2),round(sum(abs(p-q) for p,q in z)/len(z),2)) if z else None
for k,o in zip(use,om):
    if k[1] in SKIP:continue
    c=cells(k[2],k[3]);T=np.array([[G[(runs[-1],h)]['2t'][x] for h in range(15,25)] for x in c]);land=c[int(np.argmax(T.max(1)))]
    h=o['hourly'];ix={s[:13].replace('-','').replace('T',''):i for i,s in enumerate(h['time'])};R=collections.defaultdict(list)
    for (t,l),g in G.items():
        if g is None:continue
        key=(t+D.timedelta(hours=l)).strftime('%Y%m%d%H');ob=st[k].get(key);i=ix.get(key)
        if not ob or i is None or None in(ob[0],ob[2]) or h['wind_speed_10m_previous_day1'][i] is None:continue
        R['w om'].append((h['wind_speed_10m_previous_day1'][i],ob[2]));R['w aro'].append((float(g['10si'][near(k[2],k[3])]),ob[2]));R['w aroT'].append((float(g['10si'][land]),ob[2]))
        R['t om'].append((h['temperature_2m_previous_day1'][i],ob[0]));R['t aro'].append((float(g['2t'][near(k[2],k[3])])-273.15,ob[0]));R['t aroT'].append((float(g['2t'][land])-273.15,ob[0]))
        if ob[1] is not None and h['relative_humidity_2m_previous_day1'][i] is not None:
            R['h om'].append((h['relative_humidity_2m_previous_day1'][i],ob[1]));R['h aro'].append((float(g['2r'][near(k[2],k[3])]),ob[1]));R['h aroT'].append((float(g['2r'][land]),ob[1]))
    if not R:continue
    print(k[1].ljust(24),'vent obs',round(sum(q for _,q in R['w om'])/len(R['w om']),1),' '.join(n+str(f(R[n])) for n in R),len(R['w om']))
    for n in R:tot[n]+=R[n]
print('TOTAL',{n:f(v) for n,v in tot.items()},len(tot['w om']))
hi=lambda n:[(p,q) for p,q in tot[n]]
