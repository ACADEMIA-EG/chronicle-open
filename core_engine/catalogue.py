"""
CHRONICLE — the server's copy of the sky catalogues, and an honest ledger of what is (and is not) held.

The browser draws ~6,400 exoplanets, ~3,400 survey galaxies, the named galaxies, ~1,600 bright stars and the composition notes for our own
worlds. This module loads the very same files (exported by `interface_ui/scripts/export_catalogues.ts`, kept identical by a test), finds the thing a
question names, and computes plain facts from them.

Everything about what a world is MADE of is an estimate from size and heat (labelled so); only a few worlds have measured atmospheres;
nobody has a photograph of any exoplanet's surface, and Chronicle draws schematic renderings, not imagery. The ledger says so out loud.
"""
import functools
import json
import re
from pathlib import Path

DIR = Path(__file__).resolve().parent / "data" / "catalogues"
_CEN = re.compile(r"centauri", re.I)
_GAL_KINDS_PLAIN = {"spiral": "a spiral galaxy", "barred spiral": "a barred spiral galaxy", "elliptical": "an elliptical galaxy", "lenticular": "a lens-shaped galaxy",
                    "irregular": "an irregular galaxy", "dwarf": "a dwarf galaxy", "starburst": "a starburst galaxy", "merger": "a pair of galaxies merging", "ring": "a ring galaxy",
                    "radio galaxy": "a radio galaxy (a giant galaxy with jets)", "cluster": "a galaxy cluster", "quasar": "a quasar (a galaxy core blazing as its black hole feeds)"}


def _norm(t: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", _CEN.sub("cen", t).lower()).replace("messier", "m")  # "Messier 88" is "M88"


def _read(name: str):
    return json.loads((DIR / name).read_text(encoding="utf-8"))


@functools.lru_cache(maxsize=1)
def _data() -> dict:
    """Everything, loaded once (a second or less, a few MB)."""
    exo = _read("exoplanets.json")
    cols = exo["cols"]
    planets = []
    for r in exo["rows"]:
        d = dict(zip(cols, r))
        d["method"] = exo["methods"][d["method"]] if isinstance(d.get("method"), int) and d["method"] < len(exo["methods"]) else "unknown"
        planets.append(d)
    hosts: dict[str, list[dict]] = {}
    for p in planets:
        hosts.setdefault(p["host"], []).append(p)
    ngc_raw = _read("galaxies-ngc.json")
    ncols = ngc_raw["cols"]
    ngc = []
    for r in ngc_raw["rows"]:
        d = dict(zip(ncols, r))
        d["kind"] = ngc_raw["kinds"][d["kind"]]
        d["how_text"] = ngc_raw["how"][d["how"]] if d.get("how") is not None else ngc_raw["how"][0]
        d["des"] = re.sub(r"^(NGC|IC)", r"\1 ", d["id"])
        ngc.append(d)
    stars_raw = _read("stars.json")
    sf = stars_raw["fields"]
    stars = [dict(zip(sf, r)) for r in stars_raw["rows"]]
    derived = _read("derived.json")
    imagery = _read("imagery.json")["images"]
    masers = _read("masers.json")["rows"]
    lightcurves = _read("lightcurves.json")
    spectra = _read("spectra.json")
    gaia = _read("gaia_density.json")
    return {"imagery": imagery, "masers": masers, "lightcurves": lightcurves, "spectra": spectra, "gaia": gaia, "exo": exo, "planets": planets, "hosts": hosts, "ngc_raw": ngc_raw, "ngc": ngc, "stars_raw": stars_raw, "stars": stars, "derived": derived}


@functools.lru_cache(maxsize=1)
def _index() -> dict[str, tuple[str, object]]:
    """compact name → (kind, entity). Earlier entries win: exoplanets, their stars, named galaxies, survey galaxies, moons, our worlds, stars."""
    d = _data()
    idx: dict[str, tuple[str, object]] = {}

    def put(name: str, kind: str, ent) -> None:
        k = _norm(name)
        if len(k) >= 4 or (len(k) >= 3 and any(c.isdigit() for c in k)):
            idx.setdefault(k, (kind, ent))

    for p in d["planets"]:
        put(p["name"], "planet", p)
    for h, ps in d["hosts"].items():
        put(h, "host", (h, ps))
    for g in d["derived"]["galaxies_named"]:
        for n in [g["name"], *g["aliases"]]:
            put(n, "galaxy", g)
    for g in d["ngc"]:
        for n in [g["des"], g["id"], *([g["name"]] if g["name"] else []), *([f"M{g['m']}"] if g["m"] else [])]:
            put(n, "ngc", g)
    for mid, m in d["derived"]["moons"].items():
        put(m["name"], "body", mid)
    for bid in d["derived"]["body_facts"]:
        if bid not in d["derived"]["moons"]:
            put({"LUNA": "Luna"}.get(bid, bid.title()), "solar", bid)
    for s in d["stars"]:
        if s.get("name"):
            put(s["name"], "star", s)
    return idx


_COMPOSITION = re.compile(r"\b(made of|made up of|composition|composed|atmosphere|air|inside|interior|surface|ocean|core|ingredients|what is .{1,20} like)\b", re.I)
_WORD = re.compile(r"[A-Za-z0-9][A-Za-z0-9'\-.]*")


def detect(text: str) -> dict | None:
    """The catalogue entity a question names, as {kind, name, ent}; None if it names none. Our own planets and Luna only count when the
    question is about what they are made of (the live flows already answer the rest)."""
    if not text or len(text) > 240:
        return None
    toks = _WORD.findall(text)
    idx = _index()
    for n in (4, 3, 2, 1):
        for i in range(len(toks) - n + 1):
            chunk = toks[i:i + n]
            hit = idx.get(_norm("".join(chunk)))
            if not hit:
                continue
            kind, ent = hit
            letters_only = n == 1 and not any(c.isdigit() for c in chunk[0])
            if letters_only and not chunk[0][:1].isupper() and kind in ("star", "ngc", "galaxy", "body", "solar", "host", "planet"):
                continue  # a bare lower-case word is more likely English than a name ("vega" in a sentence, "mimosa")
            if kind == "solar" and not _COMPOSITION.search(text):
                continue
            return {"kind": kind, "name": _display(kind, ent), "ent": ent}
    return None


def _display(kind: str, ent) -> str:
    if kind == "planet":
        return ent["name"]
    if kind == "host":
        return ent[0]
    if kind == "galaxy":
        return ent["name"]
    if kind == "ngc":
        return ent["name"] or ent["des"]
    if kind == "star":
        return ent["name"]
    if kind == "body":
        return _data()["derived"]["moons"][ent]["name"]
    return ent.title() if ent != "LUNA" else "Luna"


# ─── facts ────────────────────────────────────────────────────────────────────────────────────────────────────────────

def _dist_ly(ly: float) -> str:
    return f"{ly:,.0f} light-years" if ly >= 100 else f"{ly:.1f} light-years"


def _mly(mly: float) -> str:
    if mly < 1:
        return f"{mly * 1000:,.0f} thousand light-years"
    if mly >= 1000:
        return f"{mly / 1000:.2f} billion light-years"
    return f"{mly:.0f} million light-years" if mly >= 10 else f"{mly:.1f} million light-years"


def planet_facts(p: dict) -> list[str]:
    d = _data()["derived"]
    kind, zone = d["planets"].get(p["name"], ["unknown", "unknown"])
    k = d["kinds"].get(kind, {"label": "Unknown type", "makeup": "too little is known to say"})
    sibs = [q["name"].replace(p["host"] + " ", "") for q in _data()["hosts"].get(p["host"], [])]
    out = [f"{p['name']} is an exoplanet {_dist_ly(p['ly'])} away, orbiting {p['host']} ({p.get('sptype') or 'star type not listed'}"
           + (f", about {p['teff']:,.0f} K" if p.get("teff") else "") + f"). Found in {p['year'] or 'an unrecorded year'} by {p['method']}. "
           f"{p['host']} has {len(sibs)} known planet{'s' if len(sibs) != 1 else ''} in the archive ({', '.join(sibs[:9])}{'…' if len(sibs) > 9 else ''})."]
    rows = []
    for label, key, unit, dig in (("Size", "radius", " × Earth's width", 2), ("Mass", "mass", " × Earth's mass", 2), ("Density", "density", " g/cm³", 1),
                                  ("Orbit", "a", " AU from its star (Earth = 1)", 3), ("Year", "period", " days", 1), ("Heat (equilibrium temperature)", "eqt", " K", 0),
                                  ("Starlight received", "insol", " × what Earth gets", 2)):
        v = p.get(key)
        if v is not None:
            rows.append(f"{label}: {v:,.{dig}f}{unit}")
    out.append("Archive values: " + "; ".join(rows) + "." if rows else "The archive lists no size, mass or orbit for it.")
    out.append(f"ESTIMATE (from size and heat, not measured): {k['label']}, probably {k['makeup']}. " + d["water_text"].get(zone, ""))
    m = d["measured"].get(p["name"])
    out.append(f"MEASURED atmosphere: {m['found']} ({m['note']})." if m else "Its atmosphere has not been measured, so what it is made of is only the estimate above. No image of any exoplanet's surface exists.")
    out.append(f"Source: NASA Exoplanet Archive snapshot {_data()['exo'].get('built')}.")
    return out


def host_facts(host: str, ps: list[dict]) -> list[str]:
    d = _data()["derived"]
    p0 = ps[0]
    out = [f"{host} is a star {_dist_ly(p0['ly'])} away ({p0.get('sptype') or 'type not listed'}"
           + (f", about {p0['teff']:,.0f} K" if p0.get("teff") else "") + f") with {len(ps)} known planet{'s' if len(ps) != 1 else ''} in the NASA Exoplanet Archive:"]
    for p in sorted(ps, key=lambda q: q.get("a") or 99):
        kind = d["kinds"].get(d["planets"].get(p["name"], ["unknown"])[0], {"label": "Unknown type"})["label"]
        bits = [kind + " (estimate)"]
        if p.get("radius"):
            bits.append(f"{p['radius']:.2f} × Earth's width")
        if p.get("a"):
            bits.append(f"{p['a']:.3f} AU out")
        if p.get("period"):
            bits.append(f"year {p['period']:.1f} days")
        out.append(f"- {p['name'].replace(host + ' ', '')}: " + ", ".join(bits))
    out.append(f"Source: NASA Exoplanet Archive snapshot {_data()['exo'].get('built')}; the kinds are estimates from size and heat.")
    return out


def galaxy_facts(g: dict) -> list[str]:
    plain = _GAL_KINDS_PLAIN.get(g["kind"], g["kind"])
    return [f"{g['name']} is {plain}, about {_mly(g['mly'])} away and roughly {g['kly']:,.0f} thousand light-years across. {g['note']}.",
            "Source: Chronicle's named-galaxy table (rounded published figures, accurate to a few percent), not survey data."]


def ngc_facts(g: dict) -> list[str]:
    name = g["name"] and f"{g['name']} ({g['des']})" or g["des"] + (f" (Messier {g['m']})" if g["m"] else "")
    plain = _GAL_KINDS_PLAIN.get(g["kind"], g["kind"])
    return [f"{name} is {plain}, about {_mly(g['mly'])} away (an approximate figure: its distance is {g['how_text']}) and roughly {g['kly']:,.0f} thousand light-years across; apparent brightness B {g['bmag']}.",
            "Source: OpenNGC survey (CC BY-SA 4.0, Mattia Verga and contributors); distances and sizes derived here, so treat them as approximate."]


def star_facts(s: dict) -> list[str]:
    bits = [f"magnitude {s['vmag']:.2f}" + (" (visible to the naked eye)" if s["vmag"] <= 6 else ""), _dist_ly(s["dist_ly"]) + " away"]
    if s.get("designation"):
        bits.append(f"catalogue designation {s['designation']}")
    pm = (s["pmra_mas_yr"] ** 2 + s["pmdec_mas_yr"] ** 2) ** 0.5 if s.get("pmra_mas_yr") is not None and s.get("pmdec_mas_yr") is not None else None
    if pm:
        bits.append(f"moves across the sky about {pm:,.0f} milliarcseconds a year")
    return [f"{s['name']} is a star: " + ", ".join(bits) + f". Position (J2000) RA {s['ra_deg']:.2f}°, Dec {s['dec_deg']:+.2f}°.",
            "Source: HYG database v4.1 (Hipparcos, Yale Bright Star, Gliese), CC BY-SA 4.0; only stars brighter than magnitude 5 are held, with no spectra or light curves."]


def body_facts(bid: str) -> list[str]:
    d = _data()["derived"]
    f = d["body_facts"].get(bid)
    if not f:
        return []
    moon = d["moons"].get(bid)
    head = f"{moon['name']} is a moon of {moon['parent'].title()}. " if moon else ""
    return [head + f["gloss"], *[f"{label}: {value}" for label, value in f["rows"]],
            "Source: rounded published figures (NASA planetary fact sheets and mission results) kept in Chronicle's composition notes."]


def facts(ent: dict) -> list[str]:
    k, e = ent["kind"], ent["ent"]
    if k == "planet":
        return planet_facts(e)
    if k == "host":
        return host_facts(*e)
    if k == "galaxy":
        return galaxy_facts(e)
    if k == "ngc":
        return ngc_facts(e)
    if k == "star":
        return star_facts(e)
    return body_facts(e)


# ─── the ledger ───────────────────────────────────────────────────────────────────────────────────────────────────────

def ledger() -> dict:
    """What Chronicle actually holds, with counts computed from the files (never hand-written), and what it does not hold."""
    d = _data()
    exo, ngc_raw, stars_raw, der = d["exo"], d["ngc_raw"], d["stars_raw"], d["derived"]
    measured = len(der["measured"])
    datasets = [
        {"name": "Exoplanets", "count": len(d["planets"]), "detail": f"{len(d['planets']):,} confirmed planets around {len(d['hosts']):,} stars (NASA Exoplanet Archive, snapshot {exo.get('built')}): size, mass, orbit, temperature, distance. "
                                                                    f"Kinds (rocky, super-Earth, gas giant…) and the liquid-water zone are ESTIMATES from size and heat; only {measured} worlds have a measured atmosphere on file.", "source": "NASA Exoplanet Archive"},
        {"name": "Named galaxies", "count": len(der["galaxies_named"]), "detail": f"{len(der['galaxies_named'])} well-known galaxies, clusters and extreme objects with rounded published distances and sizes.", "source": "published figures"},
        {"name": "Survey galaxies", "count": len(ngc_raw["rows"]), "detail": f"{len(ngc_raw['rows']):,} bright galaxies from OpenNGC (snapshot {ngc_raw.get('built')}); distances are estimated from redshift (cluster members take their cluster's distance), so they are approximate.", "source": "OpenNGC, CC BY-SA 4.0"},
        {"name": "Bright stars", "count": len(d["stars"]), "detail": f"{len(d['stars']):,} stars brighter than magnitude {stars_raw.get('limit_vmag')}: position, brightness, distance, colour, proper motion (HYG v4.1).", "source": "HYG v4.1, CC BY-SA 4.0"},
        {"name": "Our solar system", "count": len(der["body_facts"]), "detail": f"Composition notes for {len(der['body_facts'])} worlds (the 8 planets, Luna and {len(der['moons'])} big moons); live positions of the planets come from NASA Horizons.", "source": "NASA fact sheets"},
        {"name": "Live Earth and sky", "count": None, "detail": "Earthquakes (USGS, EMSC), world hazards (GDACS), surface weather and air quality at 43 stations, NASA FIRMS heat from space with a growing per-spot history, "
                                                                "NOAA space weather, the ISS, and about 1,550 satellites from a daily orbital snapshot.", "source": "live feeds"},
    ]
    names = {g["id"]: g["name"] for g in der["galaxies_named"]}
    shown = [names.get(k, k.title()) if k.startswith("GAL-") else {"SOL": "the Sun", "LUNA": "the Moon"}.get(k, k.title()) for k in d["imagery"]]
    datasets.append({"name": "Pictures", "count": len(d["imagery"]),
                     "detail": f"{len(d['imagery'])} hand-picked real NASA pictures, one each for: {', '.join(shown)}. Each is shown with its credit and a line saying what KIND of picture it is "
                               "(a photograph, a radar map, a mosaic, a computer-made view, false colour). They are shown, not analysed: only their titles and notes are held as text. "
                               "No exoplanet has ever been pictured, so the schematic renderings of exoplanets are drawn by the app and are not imagery.", "source": "NASA Image and Video Library"})
    masers = d["masers"]
    far_ly = max(1 / r[3] for r in masers) * 3261.56
    datasets.append({"name": "Measured spiral-arm points", "count": len(masers),
                     "detail": f"{len(masers)} radio-interferometry (VLBI) distance measurements to young star-forming regions (Reid et al. 2019), each with the catalogue's own arm label. They trace where the Milky Way's "
                               f"spiral arms really are, out to about {round(far_ly, -3):,.0f} light-years from the Sun. Distance is 1 / parallax, so the farthest are the least certain (no per-source uncertainty is held).",
                     "source": "Reid et al. 2019, ApJ 885, 131 (VizieR J/ApJ/885/131)"})
    lc = d["lightcurves"]["curves"]
    datasets.append({"name": "Transit light curves", "count": len(lc),
                     "detail": f"{len(lc)} planets whose dip as they cross their star is clearly measured in real Kepler and TESS brightness data (only dips well above the noise are kept). Each is shown as a folded curve with its depth, "
                               "length and number of transits. They are the survey's own measurements, not model fits; every other planet has no curve here. They are shown, not analysed.",
                     "source": "Kepler and TESS light curves from MAST (STScI); orbits from the NASA Exoplanet Archive"})
    sp = d["spectra"]["spectra"]
    datasets.append({"name": "Planet spectra", "count": len(sp),
                     "detail": f"{len(sp)} planets with a published transmission spectrum: how much of the star's light the planet blocks at each colour, one paper per planet (at most 80 points, large datasets averaged), "
                               "shown as a chart with its reference. They are measurements, not a verdict on what the air is made of: reading gases from them is specialist work and is not done here.",
                     "source": "NASA Exoplanet Archive, transmission spectra table (transitspec)"})
    ga = d["gaia"]
    est = round(ga["sampled"] * ga["total"] / ga["sample"] / 1e6)
    datasets.append({"name": "Gaia star density", "count": len(ga["cells"]),
                     "detail": f"{len(ga['cells'])} squares of {ga['cellLy']} light-years across the galactic plane round the Sun (out to {ga['extentLy']:,} light-years), counting about {est} million Gaia DR3 stars with a good distance, "
                               f"estimated from a random sample of {ga['sampled']:,} stars. It is a map of counts shown on the Milky Way map (from above only), never individual stars, so no single Gaia star can be named or looked up. "
                               "It shows how far Gaia can see, not the galaxy's shape: dust hides the plane beyond a few thousand light-years and the Sun sits in the middle of the patch.",
                     "source": "ESA Gaia DR3 (gaia_source)"})
    datasets.append({"name": "Sky survey pictures", "count": None,
                     "detail": "On request, a real survey photograph of the sky centred on any catalogued star, planet-host star or galaxy, in optical (DSS2), near-infrared (2MASS) or mid-infrared (WISE) light, "
                               "fetched live from the CDS hips2fits service and shown with its credit. Not for solar-system bodies. They are shown, not analysed.", "source": "DSS2, 2MASS and AllWISE via CDS hips2fits"})
    datasets.append({"name": "Milky Way map", "count": None,
                     "detail": "The map plots every catalogued star, planet-host star and measured arm point at its true place in the galaxy. The faint spiral arms, the bar and the glow behind them are an ARTIST'S IMPRESSION "
                               "(positions approximate) and can be switched off; no catalogue here holds the galaxy's other hundreds of billions of stars, so the sample is only a small cluster round the Sun.",
                     "source": "the catalogues above; the faint arms are illustrative"})
    # only things that EXIST but this system does not hold: nobody has a picture of an exoplanet's surface or a measured map of the whole galaxy, so those are not listed here
    not_held = [
        "Pictures of most stars (only the objects listed under Pictures have one).",
        "Spectra of stars and galaxies, spectra of any planet not listed under Planet spectra, and any planet's emission spectrum (only transmission spectra are held).",
        "Transit light curves for any planet not listed under Transit light curves, and brightness records of stars beyond those.",
        "Individual Gaia stars (only the counts per square under Gaia star density are held).",
        "Anything that happened beyond the live feeds' reach: anything not in the tables above is general knowledge and must be labelled as such.",
    ]
    return {"datasets": datasets, "not_held": not_held}
