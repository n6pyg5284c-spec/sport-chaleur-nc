"""Prévisions AROME-NC (Météo-France, Licence Ouverte 2.0) : air, humidité et vent aux points du site.
Sans argument : extrait le dernier cycle complet. --check : code 0 si le cycle publié est déjà le plus récent.
Un échec ne bloque jamais la publication : le navigateur garde Open-Meteo."""
import concurrent.futures, datetime as dt, json, os, pathlib, sys, urllib.error, urllib.request

HERE = pathlib.Path(__file__).resolve().parent.parent
OUT = HERE / "site" / "api" / "arome.json"
BASE = "https://meteofrance-pnt.s3.rbx.io.cloud.ovh.net/pnt/"
LEADS = range(1, 49)
NI, NJ, LAT0, LON0, STEP = 521, 491, -13.75, 158.5, .025
KEEP = {"10si": "wind", "2t": "t", "2r": "rh"}


def url(run, lead):
    r = run.strftime("%Y-%m-%dT%H:00:00Z")
    return f"{BASE}{r}/arome-om/NCALED/0025/SP1/arome-om-NCALED__0025__SP1__{lead:03d}H__{r}.grib2"


def exists(u):
    try:
        with urllib.request.urlopen(urllib.request.Request(u, method="HEAD"), timeout=30) as r:
            return r.status == 200
    except urllib.error.HTTPError:
        return False


def latest():
    now = dt.datetime.now(dt.timezone.utc)
    run = now.replace(hour=now.hour // 6 * 6, minute=0, second=0, microsecond=0)
    for _ in range(5):
        if exists(url(run, 48)) and exists(url(run, 1)):
            return run
        run -= dt.timedelta(hours=6)
    raise RuntimeError("aucun cycle complet récent")


def published():
    with urllib.request.urlopen(os.environ["SITE_URL"].rstrip("/") + "/api/arome.json", timeout=60) as r:
        return json.load(r)


def save(v):
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(v, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def cells(points):
    out = {}
    for p in points:
        i, j = round((LAT0 - p["lat"]) / STEP), round((p["lon"] - LON0) / STEP)
        if not (0 <= i < NJ and 0 <= j < NI):
            raise ValueError("point hors domaine : " + p["id"])
        out[p["id"]] = i * NI + j
    return out


def extract(run, lead, where):
    import eccodes as e
    with urllib.request.urlopen(url(run, lead), timeout=120) as r:
        blob = r.read()
    got, pos = {}, blob.find(b"GRIB")
    while pos >= 0:
        size = int.from_bytes(blob[pos + 8:pos + 16], "big")
        g = e.codes_new_from_message(blob[pos:pos + size])
        try:
            name = e.codes_get(g, "shortName")
            if name in KEEP:
                grid = (e.codes_get(g, "Ni"), e.codes_get(g, "Nj"), e.codes_get(g, "latitudeOfFirstGridPointInDegrees"), e.codes_get(g, "longitudeOfFirstGridPointInDegrees"))
                if grid != (NI, NJ, LAT0, LON0):
                    raise ValueError(f"grille inattendue {grid}")
                v = e.codes_get_values(g)
                got[KEEP[name]] = {k: float(v[c]) for k, c in where.items()}
        finally:
            e.codes_release(g)
        pos = blob.find(b"GRIB", pos + size)
    if set(got) != set(KEEP.values()):
        raise ValueError(f"variables manquantes à {lead} h")
    out = {}
    for k in where:
        t, rh, w = got["t"][k] - 273.15, got["rh"][k], got["wind"][k]
        if not (-5 < t < 50 and 0 <= rh <= 101 and 0 <= w < 80):
            raise ValueError(f"valeur invraisemblable : {k} {t} {rh} {w}")
        out[k] = {"t": round(t, 1), "rh": round(min(rh, 100)), "wind": round(w, 1)}
    return out


def main():
    points = json.loads((HERE / "points.json").read_text())
    ids = {p["id"] for p in points}
    old = None
    try:
        old = published()
    except Exception as e:
        print("pas de fichier AROME publié :", e)
    run = latest()
    stamp = run.strftime("%Y-%m-%dT%H:00:00Z")
    current = old and old["runAt"] == stamp and set(next(iter(old["hours"].values()))) == ids
    if "--check" in sys.argv:
        if current:
            save(old)
            print("cycle déjà publié", stamp)
        sys.exit(0 if current else 3)
    try:
        where, hours = cells(points), {}
        local = {lead: run + dt.timedelta(hours=lead + 11) for lead in LEADS}
        leads = [k for k in LEADS if 6 <= local[k].hour <= 22]
        with concurrent.futures.ThreadPoolExecutor(6) as ex:
            for lead, v in zip(leads, ex.map(lambda k: extract(run, k, where), leads)):
                hours[local[lead].strftime("%Y-%m-%dT%H:00")] = v
        now = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        save({"source": "Météo-France AROME-NC SP1", "runAt": stamp, "collectedAt": now, "hours": hours})
        print("AROME cycle", stamp, len(hours), "heures", len(ids), "points")
    except Exception as e:
        print(f"::warning::AROME : {e}")
        if old:
            save(old)


if __name__ == "__main__":
    main()
