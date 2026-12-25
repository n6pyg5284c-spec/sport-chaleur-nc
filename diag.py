import json,urllib.request as u,datetime as D,time,re,collections
B='https://meteofrance-pnt.s3.rbx.io.cloud.ovh.net/'
def head(x):
    try:
        with u.urlopen(u.Request(x,method='HEAD'),timeout=30) as r:return r.status,r.headers.get('Content-Length'),r.headers.get('Last-Modified')
    except Exception as e:return str(e)[:80]
try:
    d=json.load(u.urlopen('https://www.data.gouv.fr/api/1/datasets/donnees-arome-outre-mer-nouvelle-caledonie-resolution-0-025deg/',timeout=60))
    print('licence',d.get('license'),'maj',d.get('last_update'));rs=d['resources'];print(len(rs))
    k=collections.Counter(re.sub(r'\d{3}H','NNNH',re.sub(r'\d{4}-\d\d-\d\dT\d\d:00:00Z','RUN',r['url'])) for r in rs);print(k.most_common(12))
    print(sorted({re.search(r'\d{4}-\d\d-\d\dT\d\d',r['url']).group(0) for r in rs if re.search(r'\d{4}-\d\d-\d\dT\d\d',r['url'])}))
    print((d.get('description') or '')[:1500])
except Exception as e:print('api',e)
now=D.datetime.now(D.timezone.utc);print('now',now)
ok=None
for back in range(0,36,3):
    t=now-D.timedelta(hours=back);t=t.replace(hour=t.hour//3*3,minute=0,second=0);r=t.strftime('%Y-%m-%dT%H:00:00Z')
    f=lambda p,h:f'{B}pnt/{r}/arome-om/NCALED/0025/{p}/arome-om-NCALED__0025__{p}__{h:03d}H__{r}.grib2'
    a=[head(f('SP1',h)) for h in(1,24,48)];print(r,a)
    if ok is None and isinstance(a[0],tuple):ok=(r,f)
r,f=ok
import eccodes as e
t0=time.time();open('x.grib2','wb').write(u.urlopen(f('SP1',6),timeout=120).read());print('dl s',time.time()-t0)
with open('x.grib2','rb') as h:
    while (g:=e.codes_grib_new_from_file(h)) is not None:
        G=lambda k:e.codes_get(g,k)
        try:print(G('shortName'),G('name'),G('typeOfLevel'),G('level'),G('stepRange'),G('Ni'),G('Nj'),G('latitudeOfFirstGridPointInDegrees'),G('longitudeOfFirstGridPointInDegrees'),G('latitudeOfLastGridPointInDegrees'),G('longitudeOfLastGridPointInDegrees'),[round(x['value'],2) for x in e.codes_grib_find_nearest(g,-22.27,166.45)])
        except Exception as x:print('?',x)
        e.codes_release(g)
for p in('SP2','SP3'):print(p,head(f(p,6)))
