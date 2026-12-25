"""Collecte horaire : prévisions Open-Meteo (33 communes) et vigilance Météo-France NC.
En cas d'échec, la dernière donnée publiée est reprise avec sa vraie date."""
import datetime, json, os, pathlib, re, time, urllib.error, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent / "site"
VARS = ["temperature_2m", "relative_humidity_2m", "wind_speed_10m", "shortwave_radiation_instant",
        "direct_normal_irradiance_instant", "diffuse_radiation_instant", "wind_direction_10m"]


def get(url):
    with urllib.request.urlopen(url, timeout=60) as r:
        return json.load(r)


def check(data, towns):
    if not isinstance(data, list) or len(data) != len(towns):
        raise ValueError("nombre de communes incorrect")
    for d, c in zip(data, towns):
        h = d["hourly"]
        if d["timezone"] != "Pacific/Noumea" or abs(d["latitude"] - c["lat"]) > .25 or abs(d["longitude"] - c["lon"]) > .25:
            raise ValueError("point incohérent : " + c["name"])
        if len(h["time"]) != 96 or any(len(h[v]) != 96 for v in VARS):
            raise ValueError("série incomplète : " + c["name"])


def collect(towns):
    q = urllib.parse.urlencode({
        "latitude": ",".join(str(c["lat"]) for c in towns), "longitude": ",".join(str(c["lon"]) for c in towns),
        "hourly": ",".join(VARS), "timezone": "Pacific/Noumea", "forecast_days": 4,
        "wind_speed_unit": "ms", "cell_selection": "land"})
    data = get("https://api.open-meteo.com/v1/forecast?" + q)
    check(data, towns)
    now = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    return {"source": "Open-Meteo", "fetchedAt": now, "data": data}


VIGI = "https://files.data.gouv.fr/meteofrance/data/vigilance/dirnc/"
PHENOMENA = {1: "vent violent", 9: "vagues-submersion", 12: "fortes pluies et orages"}


def parse_vigilance(doc, folder, now):
    """Couleur la plus élevée du territoire. Toute valeur inattendue est refusée plutôt que devinée."""
    if doc.get("warning_type") != "vigilance":
        raise ValueError("type de document inattendu")
    domains = doc["timelaps"]["domain_ids"]
    if not any(d["domain_id"] == "VIGI988" for d in domains):
        raise ValueError("territoire absent")
    colors = [d["max_color_id"] for d in domains]
    phen = {}
    for d in domains:
        for p in d["phenomenon_items"]:
            c = p["phenomenon_max_color_id"]
            colors.append(c)
            phen[p["phenomenon_id"]] = max(phen.get(p["phenomenon_id"], 0), c)
    if any(type(c) is not int or c not in (1, 2, 3, 4) for c in colors):
        raise ValueError("couleur inattendue")
    start, end = (datetime.datetime.fromisoformat(doc[k].replace("Z", "+00:00")) for k in ("update_time", "end_validity_time"))
    if not start < end <= start + datetime.timedelta(days=3):
        raise ValueError("période incohérente")
    level = max(colors)
    return {"source": "Météo-France Nouvelle-Calédonie · archive officielle", "officialUrl": "https://meteo.nc/fr/vigilance",
            "checkedAt": now.isoformat(timespec="seconds").replace("+00:00", "Z"),
            "issuedAt": doc["update_time"], "validUntil": doc["end_validity_time"], "level": level,
            "phenomena": [PHENOMENA.get(i, "autre phénomène") for i, c in sorted(phen.items()) if c == level] if level > 1 else [],
            "mapUrl": folder + "CARTE_VIGILANCE_NOUVELLE_CALEDONIE.pdf", "status": "valid"}


def text(url):
    with urllib.request.urlopen(url, timeout=30) as r:
        return r.read().decode("utf-8")


def collect_vigilance(now):
    for back in range(3):
        day = VIGI + (now - datetime.timedelta(days=back)).strftime("%Y/%m/%d/")
        try:
            runs = sorted(re.findall(r'href="[^"]*/(\d{6})/"', text(day)))
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
            continue
        if runs:
            folder = day + runs[-1] + "/"
            return parse_vigilance(json.loads(text(folder + "CDP_CARTE_EXTERNE_NC.json")), folder, now)
    raise ValueError("aucune archive récente")


def save(name, value):
    out = ROOT / "api" / name
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def vigilance():
    try:
        v = collect_vigilance(datetime.datetime.now(datetime.timezone.utc))
    except Exception as e:
        print(f"::warning::vigilance : {e}")
        try:
            v = {**get(os.environ["SITE_URL"].rstrip("/") + "/api/mf-vigilance.json"), "status": "last_known"}
        except Exception as e2:
            print(f"::warning::ancienne vigilance non reprise : {e2}")
            return
    save("mf-vigilance.json", v)
    print("vigilance niveau", v["level"], v["phenomena"], "émise", v["issuedAt"], "valable", v["validUntil"], v["status"])


def main():
    vigilance()
    forecast()


def forecast():
    towns = json.loads((ROOT / "communes.json").read_text(encoding="utf-8"))
    result = None
    for attempt in range(3):
        try:
            result = collect(towns)
            break
        except Exception as e:
            print(f"::warning::Open-Meteo, essai {attempt + 1} : {e}")
            time.sleep(10 * attempt)
    if result is None and os.environ.get("SITE_URL"):
        try:
            result = get(os.environ["SITE_URL"].rstrip("/") + "/api/forecast.json")
            check(result["data"], towns)
        except Exception as e:
            print(f"::warning::ancienne prévision non reprise : {e}")
            result = None
    if result is None:
        print("::warning::aucune prévision partagée : les navigateurs interrogeront Open-Meteo directement")
        return
    save("forecast.json", result)
    print("prévision du", result["fetchedAt"])


if __name__ == "__main__":
    main()
