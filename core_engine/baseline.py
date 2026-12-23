"""
CHRONICLE — forensic baseline: is today unusual compared with this system's own record?

Pure arithmetic over the telemetry table, no model: the last 24 h of seismicity is compared with each of the preceding
`days` 24-hour windows, as a z-score on the count of M≥4.5 natural earthquakes (a magnitude every network catalogues
completely, so adding a new feed such as EMSC cannot fake a surge) and on their summed radiated energy (log scale).
Needs ≥ MIN_HISTORY_DAYS of data before it says anything. It cannot compare against ancient baselines: there is no
such data in the registry beyond the three seeded epoch checkpoints.
"""
import math
import statistics
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

import seismic
from models import TelemetryEvent

MIN_MAG = 4.5
MIN_HISTORY_DAYS = 7
Z_FLAG = 2.0


def _aware(t: datetime) -> datetime:
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


def _z(value: float, history: list[float], floor: float) -> float:
    return (value - statistics.fmean(history)) / max(statistics.pstdev(history), floor)


def seismic_baseline(db: Session, now: datetime | None = None, days: int = 30) -> dict:
    now = now or datetime.now(timezone.utc)
    first = db.query(TelemetryEvent.timestamp).filter(TelemetryEvent.event_type == "SEISMIC_EVENT").order_by(TelemetryEvent.timestamp).first()
    history_days = 0 if first is None else min(days, int((now - _aware(first[0])).total_seconds() // 86400) - 1)
    if history_days < MIN_HISTORY_DAYS:
        return {"ready": False, "history_days": max(history_days, 0), "needs_days": MIN_HISTORY_DAYS,
                "text": f"BASELINE: not enough history yet ({max(history_days, 0)} of {MIN_HISTORY_DAYS} days needed)."}
    rows = (db.query(TelemetryEvent.timestamp, TelemetryEvent.magnitude, TelemetryEvent.event_subtype)
            .filter(TelemetryEvent.event_type == "SEISMIC_EVENT", TelemetryEvent.timestamp >= now - timedelta(days=history_days + 1),
                    TelemetryEvent.timestamp <= now).all())
    counts = [0] * (history_days + 1)
    energy = [0.0] * (history_days + 1)
    blasts = [0] * (history_days + 1)
    top_mag = 0.0
    for ts, mag, kind in rows:
        i = int((now - _aware(ts)).total_seconds() // 86400)
        if i > history_days:
            continue
        if seismic.is_anomaly(kind):
            blasts[i] += 1
        elif mag is not None and mag >= MIN_MAG:
            counts[i] += 1
            energy[i] += seismic.quake_energy_joules(mag)
            if i == 0:
                top_mag = max(top_mag, mag)
    log_e = [math.log10(e) if e > 0 else 0.0 for e in energy]
    # a day with no M4.5+ at all is treated as the floor of the energy scale, not as -inf
    floor_e = min((x for x in log_e[1:] if x > 0), default=0.0)
    log_e = [x if x > 0 else floor_e for x in log_e]
    z_count = _z(counts[0], counts[1:], 1.0)
    z_energy = _z(log_e[0], log_e[1:], 0.25)
    mean_count = statistics.fmean(counts[1:])
    flags = []
    if abs(z_count) >= Z_FLAG:
        flags.append("count")
    if abs(z_energy) >= Z_FLAG:
        flags.append("energy")
    verdict = ("unusually busy" if z_count >= Z_FLAG or z_energy >= Z_FLAG
               else "unusually quiet" if z_count <= -Z_FLAG else "within the normal range")
    text = (f"BASELINE ({history_days}-day record): {counts[0]} quakes of M{MIN_MAG}+ in the last 24 h vs {mean_count:.1f}/day usually "
            f"({z_count:+.1f}σ); radiated energy {z_energy:+.1f}σ — {verdict}. "
            f"Anomalous packets: {blasts[0]} today vs {statistics.fmean(blasts[1:]):.1f}/day.")
    return {"ready": True, "history_days": history_days, "min_mag": MIN_MAG, "today_count": counts[0], "mean_daily_count": round(mean_count, 2),
            "z_count": round(z_count, 2), "z_energy": round(z_energy, 2), "max_mag_today": top_mag or None, "anomalies_today": blasts[0],
            "mean_daily_anomalies": round(statistics.fmean(blasts[1:]), 2), "flags": flags, "verdict": verdict, "text": text}
