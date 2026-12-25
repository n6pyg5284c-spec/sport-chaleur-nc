"""Collecte horaire des prévisions Open-Meteo pour les 33 communes.
En cas d'échec, la dernière prévision publiée est reprise avec sa vraie date."""
import datetime, json, os, pathlib, sys, time, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent / "site"
OUT = ROOT / "api" / "forecast.json"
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


def main():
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
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("prévision du", result["fetchedAt"])


if __name__ == "__main__":
    main()
