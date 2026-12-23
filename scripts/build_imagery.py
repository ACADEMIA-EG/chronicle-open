#!/usr/bin/env python3
"""Builds interface_ui/src/data/imagery.json: a small, hand-picked set of real NASA images (public NASA Image and Video Library).

Every entry is chosen by hand (SPEC below), never by an automatic search, so each picture really shows the object it is attached to.
For each NASA id the script asks the library for the title, description, credit line, centre, date and the sizes of the file, and stores them
with a link back to the image's own page. Nothing is downloaded: the app shows the files straight from images-assets.nasa.gov.

    python3 scripts/build_imagery.py          (needs network; uses curl)

NASA's media usage guidelines: NASA content is not copyrighted unless it says so; credit NASA; do not imply NASA endorses anything.
https://www.nasa.gov/nasa-brand-center/images-and-media/
"""
import html
import json
import re
import subprocess
import sys
from datetime import date
from pathlib import Path

# app object id -> NASA Image and Video Library id (chosen and checked by hand)
SPEC = {
    "SOL": "PIA26681", "MERCURY": "PIA12051", "VENUS": "PIA00478", "EARTH": "GSFC_20171208_Archive_e001386", "LUNA": "GSFC_20171208_Archive_e001861",
    "MARS": "PIA01253", "JUPITER": "PIA04866", "SATURN": "PIA06193", "URANUS": "PIA18182", "NEPTUNE": "PIA02210",
    "IO": "PIA00282", "EUROPA": "PIA16827", "GANYMEDE": "PIA00706", "CALLISTO": "PIA03456", "TITAN": "PIA14602", "ENCELADUS": "PIA14858", "TRITON": "PIA02211",
        "GAL-M31": "PIA08787", "GAL-LMC": "PIA07137", "GAL-M51": "PIA04230", "GAL-M104": "PIA15226", "GAL-NGC4038": "GSFC_20171208_Archive_e001327",
    "GAL-M87": "PIA23122", "GAL-M101": "PIA15630", "GAL-CENA": "PIA04624", "GAL-M33": "PIA11970",
}
# One plain line per picture on what KIND of picture it is, written by hand from NASA's own description of it (not generated).
NOTES = {
    "SOL": "From NASA's Solar Dynamics Observatory. SDO sees the Sun mostly in ultraviolet light, where colours are assigned, not seen.",
    "MERCURY": "From NASA's MESSENGER, in enhanced colour that exaggerates real differences in the rock: a thin crescent on approach joined to the fuller view as it left.",
    "VENUS": "Not a photograph. Radar maps from NASA's Magellan, laid on a computer-made globe, because Venus's clouds hide its surface from cameras.",
    "EARTH": "A composite built from a satellite's VIIRS instrument, not a single photograph.",
    "LUNA": "A computer-made view: the shadows are worked out from the Moon's real elevation map, measured by NASA's Lunar Reconnaissance Orbiter.",
    "MARS": "Seen by the Hubble Space Telescope.",
    "JUPITER": "A true-colour mosaic from NASA's Cassini spacecraft, at its closest approach to Jupiter.",
    "SATURN": "A natural-colour mosaic of 126 images from NASA's Cassini spacecraft.",
    "URANUS": "Taken by NASA's Voyager 2 in 1986.",
    "NEPTUNE": "A contrast-enhanced colour picture from NASA's Voyager 2, August 1989.",
    "IO": "Io's face as seen by NASA's Galileo spacecraft.",
    "EUROPA": "A mosaic of NASA Galileo images: sharper regional views laid over a lower-resolution global view.",
    "GANYMEDE": "A global view of Ganymede.",
    "CALLISTO": "A colour image from NASA's Galileo spacecraft.",
    "TITAN": "A natural-colour view from NASA's Cassini: the orange is Titan's thick haze, not its surface.",
    "ENCELADUS": "From NASA Cassini's flyby of 1 October 2011, past the jets of water vapour and ice.",
    "TRITON": "A colour image taken by NASA's Voyager 2 in August 1989.",
    "GAL-M31": "A composite of ultraviolet (GALEX) and infrared (Spitzer) light; the colours are assigned.",
    "GAL-LMC": "An infrared mosaic of 300,000 tiles from NASA's Spitzer Space Telescope; the colours are assigned.",
    "GAL-M51": "From the Hubble Space Telescope: visible starlight and glowing hydrogen.",
    "GAL-M104": "From the Hubble Space Telescope.",
    "GAL-NGC4038": "The Hubble Space Telescope's best image so far of the Antennae galaxies (NASA/ESA).",
    "GAL-M87": "An infrared image from NASA's Spitzer. M87 is home to the black hole imaged by the Event Horizon Telescope.",
    "GAL-M101": "Combines data from four NASA space telescopes; colours are assigned.",
    "GAL-CENA": "An ultraviolet image from NASA's GALEX space telescope; the colours are assigned.",
    "GAL-M33": "An infrared image from NASA's Spitzer Space Telescope.",
}

OUT = Path(__file__).resolve().parents[1] / "interface_ui" / "src" / "data" / "imagery.json"
API = "https://images-api.nasa.gov"


def get(url: str) -> dict:
    r = subprocess.run(["curl", "-s", "-m", "30", url], capture_output=True, text=True)
    return json.loads(r.stdout)


def clean(text: str, limit: int = 320) -> str:
    text = html.unescape(re.sub(r"<[^>]+>", " ", text or ""))
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(" ", 1)[0].rstrip(",;:")
    return cut + "…"


def build() -> dict:
    out, failed = {}, []
    for obj, nid in SPEC.items():
        try:
            meta = get(f"{API}/search?nasa_id={nid}&media_type=image")["collection"]["items"][0]["data"][0]
            files = [i["href"] for i in get(f"{API}/asset/{nid}")["collection"]["items"] if i["href"].lower().endswith(".jpg")]
        except Exception as e:  # noqa: BLE001
            failed.append((obj, nid, str(e)[:80]))
            continue
        pick = lambda tag: next((f for f in files if f.endswith(f"~{tag}.jpg")), None)  # noqa: E731
        https = lambda u: u and u.replace("http://", "https://", 1).replace(" ", "%20")  # noqa: E731  (the asset API answers with http)
        small, medium, large = https(pick("small") or pick("thumb")), https(pick("medium") or pick("small")), https(pick("large") or pick("medium"))
        if not (small and medium and meta.get("nasa_id") == nid):
            failed.append((obj, nid, "no usable file or id mismatch"))
            continue
        for u in filter(None, (small, medium, large)):
            assert u.startswith("https://images-assets.nasa.gov/image/"), u
        out[obj] = {
            "nasaId": nid, "title": clean(meta["title"], 140), "note": NOTES[obj],
            "credit": clean(meta.get("secondary_creator") or "", 140) or f"NASA ({meta.get('center', '')})".replace(" ()", ""),
            "date": (meta.get("date_created") or "")[:10], "small": small, "medium": medium, "large": large or medium,
            "page": f"https://images.nasa.gov/details/{nid}",
        }
    if failed:
        print("FAILED:", *failed, sep="\n  ", file=sys.stderr)
    return {"source": "NASA Image and Video Library (images.nasa.gov). NASA content is not copyrighted unless stated; credit NASA.", "built": date.today().isoformat(), "images": out}


if __name__ == "__main__":
    assert set(NOTES) == set(SPEC), 'every picture needs its note'
    data = build()
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(data['images'])} of {len(SPEC)} images written to {OUT}")
