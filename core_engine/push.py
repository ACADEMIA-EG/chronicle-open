"""
CHRONICLE — Web Push delivery (VAPID).

Env:
  VAPID_PUBLIC_KEY   base64url uncompressed P-256 public key (sent to browsers)
  VAPID_PRIVATE_KEY  base64url raw P-256 private key
  VAPID_SUBJECT      mailto:you@example.com  (required by push services)

Generate a key pair with:  python push.py
"""
import base64
import hashlib
import json
import logging
import os

from sqlalchemy.orm import Session

import seismic
from models import PushSubscription

log = logging.getLogger("chronos.push")

# Upper bound on notifications per quake-sync pass, so a swarm can't spam devices.
MAX_ALERTS_PER_SYNC = 3
MAX_ANOMALY_ALERTS_PER_SYNC = 5  # anomalies are rare; a cap still protects against a feed glitch


def vapid_public_key() -> str | None:
    return os.getenv("VAPID_PUBLIC_KEY") or None


def is_configured() -> bool:
    return bool(os.getenv("VAPID_PUBLIC_KEY") and os.getenv("VAPID_PRIVATE_KEY"))


def config_problems() -> list[str]:
    """Empty list = push is correctly configured. Signs a throwaway VAPID JWT, so a bad key,
    a mismatched pair or a non-mailto subject is caught at boot rather than at the first alert."""
    pub, priv = os.getenv("VAPID_PUBLIC_KEY"), os.getenv("VAPID_PRIVATE_KEY")
    if not pub and not priv:
        return []  # push simply not enabled
    if not (pub and priv):
        return ["VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must both be set."]
    try:
        from py_vapid import Vapid01
        from cryptography.hazmat.primitives import serialization

        vapid = Vapid01.from_string(priv)
        derived = vapid.public_key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
        if _b64url(derived) != pub.strip():
            return ["VAPID_PUBLIC_KEY does not match VAPID_PRIVATE_KEY (regenerate both with `python push.py`)."]
        vapid.sign({"sub": os.getenv("VAPID_SUBJECT", "mailto:admin@chronos-oracle.app"), "aud": "https://push.example.net"})
    except Exception as e:
        return [f"VAPID config invalid: {e} (VAPID_SUBJECT must be a mailto: address)."]
    return []


def subscription_id(endpoint: str) -> str:
    return hashlib.sha256(endpoint.encode()).hexdigest()


def _send(sub: PushSubscription, payload: dict) -> bool:
    """Deliver one notification. Returns False if the subscription is dead (404/410)."""
    from pywebpush import WebPushException, webpush

    try:
        webpush(
            subscription_info={"endpoint": sub.endpoint, "keys": {"p256dh": sub.p256dh, "auth": sub.auth}},
            data=json.dumps(payload),
            vapid_private_key=os.environ["VAPID_PRIVATE_KEY"],
            vapid_claims={"sub": os.getenv("VAPID_SUBJECT", "mailto:admin@chronos-oracle.app")},
            ttl=3600,
            timeout=10,
        )
        return True
    except WebPushException as e:
        status = e.response.status_code if e.response is not None else None
        if status in (404, 410):
            return False
        log.warning("Push delivery failed (%s) for %s…", status, sub.subscription_id[:8])
        return True


def send_to(db: Session, subs: list[PushSubscription], payload: dict) -> int:
    """Send payload to subs; prune dead ones. Returns delivered count."""
    if not is_configured():
        return 0
    delivered = 0
    for sub in subs:
        if _send(sub, payload):
            delivered += 1
        else:
            db.delete(sub)
    db.commit()
    return delivered


SHOW_ACTION = [{"action": "show", "title": "Show it"}]


def _quake_link(q: dict) -> str:
    from urllib.parse import quote
    return f"/?tab=earth&quake={quote(str(q['id']), safe='')}"


def notify_quakes(db: Session, quakes: list[dict]) -> int:
    """quakes: newly ingested [{id, mag, place, time_ms, kind?, depth_km?}].
    Earthquakes alert each subscriber above their magnitude threshold. Anything USGS says is NOT a natural quake
    (explosion, quarry blast, collapse…) alerts every subscriber with `anomalies` on, at any magnitude, in Chronicle terms."""
    if not is_configured() or not quakes:
        return 0
    subs = db.query(PushSubscription).all()
    if not subs:
        return 0
    delivered = 0
    try:  # people who switched on "my spot" hear about everything near them, at any size, first; the general alerts below skip them
        import home_alerts
        home = home_alerts.notify_quakes(db, quakes)
    except Exception as e:  # noqa: BLE001 - one feature must never break the other
        log.warning("Home alerts failed: %s", type(e).__name__)
        home = {}
    subs = db.query(PushSubscription).all()
    anomalies = [q for q in quakes if seismic.is_anomaly(q.get("kind"))]
    natural = [q for q in quakes if not seismic.is_anomaly(q.get("kind"))]
    for q in sorted(anomalies, key=lambda q: q["mag"] or 0, reverse=True)[:MAX_ANOMALY_ALERTS_PER_SYNC]:
        targets = [s for s in subs if s.anomalies is not False and s.subscription_id not in home.get(str(q['id']), set())]
        if targets:
            delivered += send_to(db, targets, {
                "title": f"{seismic.standard_name(q.get('kind'))} · M{q['mag']:.1f}" if q["mag"] is not None else seismic.standard_name(q.get("kind")),
                "body": seismic.describe(q.get("kind"), q["mag"], q["place"], q.get("depth_km")),
                "tag": f"anomaly-{q['id']}", "url": _quake_link(q), "timestamp": q["time_ms"],
                "actions": SHOW_ACTION, "vibrate": [200, 100, 200, 100, 400], "requireInteraction": True,
            })
            subs = db.query(PushSubscription).all()  # reflect pruning
    for q in sorted(natural, key=lambda q: q["mag"] or 0, reverse=True)[:MAX_ALERTS_PER_SYNC]:
        targets = [s for s in subs if (q["mag"] or 0) >= s.min_magnitude and s.subscription_id not in home.get(str(q['id']), set())]
        if not targets:
            continue
        delivered += send_to(db, targets, {
            "title": f"M{q['mag']:.1f} earthquake" if q["mag"] is not None else "Earthquake",
            "body": q["place"] or "Unknown location",
            "tag": f"quake-{q['id']}",
            "url": _quake_link(q),
            "timestamp": q["time_ms"],
            "actions": SHOW_ACTION,
            **({"vibrate": [300, 100, 300], "requireInteraction": True} if (q["mag"] or 0) >= 6.0 else {}),
        })
        subs = db.query(PushSubscription).all()  # reflect pruning
    return delivered


def _b64url(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def generate_keys() -> tuple[str, str]:
    """Return (public_key, private_key) as base64url strings."""
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    key = ec.generate_private_key(ec.SECP256R1())
    priv = key.private_numbers().private_value.to_bytes(32, "big")
    pub = key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return _b64url(pub), _b64url(priv)


if __name__ == "__main__":
    pub, priv = generate_keys()
    print(f"VAPID_PUBLIC_KEY={pub}\nVAPID_PRIVATE_KEY={priv}\nVAPID_SUBJECT=mailto:you@example.com")
