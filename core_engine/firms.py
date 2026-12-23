#!/usr/bin/env python3
"""
Chronicle — thermal anomalies from space (NASA FIRMS, VIIRS 375 m, near-real-time).

Earthquake catalogues (USGS/EMSC) miss most blasts, strikes and industrial explosions; a satellite sees the heat instead.
This module turns the raw detections of the last five days into "new heat sources": places that lit up in the last 24 hours
where nothing had been detected in the four days before. Persistent gas flares and long-running fires are therefore ignored.
Heat alone cannot tell a blast from a fire or a new flare, so every result says so; it is never reported as a tremor.
"""

import csv
import io
import math
import threading
from datetime import datetime, timedelta, timezone

URL = "https://firms.modaps.eosdis.nasa.gov/api/area/csv/{key}/VIIRS_SNPP_NRT/{area}/{days}"
DAYS = 5  # the FIRMS area API allows 1 to 5 days
CELL_DEG = 0.05  # ~5 km grid: "the same place" for a heat source
NEW_WINDOW = timedelta(hours=24)
STRONG_FRP_MW = 25.0  # fire radiative power of the hottest pixel: at or above this a heat source is flagged strong
MIN_TOTAL_MW = 20.0  # in the watch area the worker stores new heat sources at least this big in total (small agricultural burns are most of the noise)

_RANK = {"l": 0, "n": 1, "h": 2}


def parse(text: str) -> list[dict]:
    """FIRMS CSV → detections [{lat, lon, when, frp, conf}] (low-confidence detections dropped)."""
    return list(iter_parse(io.StringIO(text)))


def iter_parse(lines):
    """The same, one detection at a time from any iterable of CSV lines (so a big response can be streamed)."""
    for row in csv.DictReader(lines):
        try:
            conf = (row.get("confidence") or "n").strip().lower()[:1]
            if _RANK.get(conf, 1) == 0:
                continue
            hhmm = (row.get("acq_time") or "0").strip().zfill(4)
            when = datetime.strptime(f"{row['acq_date']} {hhmm}", "%Y-%m-%d %H%M").replace(tzinfo=timezone.utc)
            yield {"lat": float(row["latitude"]), "lon": float(row["longitude"]), "when": when, "frp": float(row.get("frp") or 0.0), "conf": conf}
        except (KeyError, ValueError):
            continue


def _cell(lat: float, lon: float) -> tuple[int, int]:
    return (math.floor(lat / CELL_DEG), math.floor(lon / CELL_DEG))


# The world is fetched in tiles (west, south, east, north) so no single response is huge; a worldwide five-day pull is ~100 MB.
TILES: list[tuple[int, int, int, int]] = [(w, s, w + 60, n) for w in range(-180, 180, 60) for s, n in ((-60, -15), (-15, 15), (15, 45), (45, 75))]
WATCH_AREA = "29,12,60,42"  # the Levant, Turkey, Iraq, Iran, the Gulf and Yemen: a lower size floor and push alerts apply here (FIRMS_WATCH overrides)
GLOBAL_MIN_TOTAL_MW = 250.0  # outside the watch area only the biggest new heat sources are kept: worldwide, ~7,000 appear a day and nearly all are crop and bush burns
MAX_PER_CYCLE = 150


def parse_box(text: str) -> tuple[float, float, float, float]:
    w, s, e, n = (float(x) for x in text.split(","))
    return (w, s, e, n)


def in_box(lat: float, lon: float, box: tuple[float, float, float, float]) -> bool:
    return box[1] <= lat <= box[3] and box[0] <= lon <= box[2]


class Grid:
    """Detections reduced on the fly to ~5 km cells, so a huge CSV never has to be held in memory."""

    def __init__(self) -> None:
        self.cells: dict[tuple[int, int], dict] = {}
        self._base: int | None = None  # day numbers are kept as bits relative to this ordinal (a pull spans at most 5 days)

    def _bit(self, when: datetime) -> int:
        o = when.toordinal()
        if self._base is None:
            self._base = o - 12
        return 1 << max(0, min(60, o - self._base))

    def add(self, d: dict) -> None:
        c = self.cells.get(_cell(d["lat"], d["lon"]))
        w = d["frp"] or 1.0
        if c is None:
            self.cells[_cell(d["lat"], d["lon"])] = {"first": d["when"], "last": d["when"], "n": 1, "frp": d["frp"], "max": d["frp"], "w": w,
                                                     "lat": d["lat"] * w, "lon": d["lon"] * w, "days": self._bit(d["when"])}
            return
        c["days"] |= self._bit(d["when"])
        c["first"], c["last"] = min(c["first"], d["when"]), max(c["last"], d["when"])
        c["n"] += 1
        c["frp"] += d["frp"]
        c["max"] = max(c["max"], d["frp"])
        c["w"] += w
        c["lat"] += d["lat"] * w
        c["lon"] += d["lon"] * w

    def add_csv(self, lines) -> int:
        """Feed CSV lines (header first). Returns the detections kept."""
        n = 0
        for d in iter_parse(lines):
            self.add(d)
            n += 1
        return n

    def day_ordinals(self, cell: tuple[int, int]) -> list[int]:
        """The separate UTC days (as date ordinals) on which this cell had a detection in this pull, oldest first."""
        c = self.cells.get(cell)
        if c is None or self._base is None:
            return []
        return [self._base + i for i in range(61) if c["days"] >> i & 1]

    def history_cells(self, tracked: set[tuple[int, int]], min_days: int = 2, min_frp: float = 10.0) -> list[dict]:
        """Cells worth remembering: those seen on at least `min_days` separate days with a pixel of at least `min_frp` MW (flares and
        other repeat sources), plus every cell in `tracked` (the spots of stored new-heat events)."""
        out = []
        for cell, c in self.cells.items():
            days = self.day_ordinals(cell)
            if cell not in tracked and not (len(days) >= min_days and c["max"] >= min_frp):
                continue
            w = c["w"] or 1.0
            out.append({"cell": cell, "lat": c["lat"] / w, "lon": c["lon"] / w, "first": c["first"], "last": c["last"], "days": days,
                        "max_frp": c["max"], "mean_frp": c["frp"] / max(1, c["n"]), "tracked": cell in tracked})
        return out

    def find_new(self, now: datetime) -> list[dict]:
        """Clusters of adjacent cells whose first detection in the window is within the last 24 h, strongest first."""
        fresh = {c: v for c, v in self.cells.items() if v["first"] >= now - NEW_WINDOW}
        seen: set[tuple[int, int]] = set()
        clusters = []
        for start in sorted(fresh):
            if start in seen:
                continue
            stack, members = [start], []
            seen.add(start)
            while stack:
                c = stack.pop()
                members.append(c)
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        nb = (c[0] + dy, c[1] + dx)
                        if nb in fresh and nb not in seen:
                            seen.add(nb)
                            stack.append(nb)
            vs = [fresh[c] for c in members]
            # (members are returned too: the history keeps every spot of an event)
            w = sum(v["w"] for v in vs)
            top = max(v["max"] for v in vs)
            clusters.append({
                "cell": min(members), "cells": len(members), "detections": sum(v["n"] for v in vs), "lat": sum(v["lat"] for v in vs) / w, "lon": sum(v["lon"] for v in vs) / w,
                "total_frp": sum(v["frp"] for v in vs), "max_frp": top, "first": min(v["first"] for v in vs), "last": max(v["last"] for v in vs),
                "strong": top >= STRONG_FRP_MW, "members": members,
            })
        return sorted(clusters, key=lambda c: (-c["strong"], -c["total_frp"]))


def find_new(dets: list[dict], now: datetime) -> list[dict]:
    g = Grid()
    for d in dets:
        g.add(d)
    return g.find_new(now)


def plain(total_frp: float, cells: int, strong: bool, near: str | None = None) -> str:
    """One everyday sentence, honest about what heat can and cannot say."""
    size = "a strong" if strong else "a small" if cells <= 1 and total_frp < 10 else "a"
    where = f" near {near}" if near else ""
    return (f"{size} new heat source seen from space{where}, where none had appeared in the previous four days (about {total_frp:.0f} megawatts of heat); "
            "heat alone cannot tell a blast or strike from a fire or a new industrial flare")


# ─── the whole picture, kept in memory (never stored): every new heat source, small ones included, for the "show small ones" view ───
REGIONS: dict[str, tuple[str, tuple[float, float, float, float]]] = {  # key -> (label, (west, south, east, north)); regions may overlap
    "middle-east": ("Middle East", (29, 12, 60, 42)), "europe": ("Europe", (-25, 35, 45, 72)), "africa": ("Africa", (-20, -35, 52, 35)),
    "south-asia": ("South Asia", (60, 5, 95, 37)), "east-asia": ("East & Southeast Asia", (95, -11, 150, 55)),
    "russia-central-asia": ("Russia & Central Asia", (45, 40, 180, 78)), "north-america": ("North America", (-170, 15, -50, 72)),
    "south-america": ("South America", (-92, -56, -30, 15)), "oceania": ("Australia & Pacific", (110, -50, 180, -5)),
}
_lock = threading.Lock()
_snap: dict = {"at": None, "items": []}


def store_snapshot(items: list[dict]) -> None:
    """items: [{id, lat, lon, mw, strong, detections, last (datetime), name}] — everything `find_new` found, before any size floor."""
    with _lock:
        _snap.update(at=datetime.now(timezone.utc), items=items)


def snapshot_view(regions: list[str], min_mw: float = 0.0, limit: int = 2000) -> dict:
    """The in-memory picture filtered to the chosen regions (empty list = nothing selected), biggest first. Always lists every region with its count."""
    with _lock:
        at, items = _snap["at"], list(_snap["items"])
    boxes = {k: REGIONS[k][1] for k in regions if k in REGIONS}
    chosen = [i for i in items if i["mw"] >= min_mw and any(in_box(i["lat"], i["lon"], b) for b in boxes.values())] if boxes else []
    chosen.sort(key=lambda i: (-i["strong"], -i["mw"]))
    return {
        "updated": at.isoformat() if at else None, "total": len(items), "matching": len(chosen),
        "regions": [{"key": k, "label": lab, "count": sum(in_box(i["lat"], i["lon"], b) for i in items)} for k, (lab, b) in REGIONS.items()],
        "items": chosen[:limit],
    }
