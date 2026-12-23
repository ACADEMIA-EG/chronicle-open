"""
CHRONICLE — The Chronicle: a tamper-evident, hash-chained archive.

Every archived telemetry event (all types except ephemeral ISS pings) is sealed
into a block. block_hash = sha256(prev_hash + canonical(events)). Verification
recomputes every block from the live rows, so any edit, deletion or insertion
after sealing is detected and located.

Versions: v1 blocks hash 12 event fields; v2 (all new blocks) also hash `event_subtype` and `is_critical`, so a
quake can't be silently relabelled from "explosion" to "earthquake" after sealing. Each block records its version and
verification recomputes it the way it was sealed, so old blocks stay valid.

Archiving (opt-in, CHRONICLE_ARCHIVE_DAYS): the free database cannot hold every quake forever. `archive()` deletes the
rows of the oldest blocks and keeps the blocks themselves (hash, link, event count). Verification still checks the whole
chain of links, but archived blocks can no longer be re-derived from data: that guarantee is traded for space, and the
verify report says how many blocks are archived.
"""
import hashlib
import json
from datetime import timezone

from sqlalchemy.orm import Session

from models import ChronicleBlock, TelemetryEvent

GENESIS = "0" * 64
EPHEMERAL_TYPES = ("TELEMETRY_PING",)
MAX_BLOCK_EVENTS = 5000


def _canon_ts(ts) -> str | None:
    if ts is None:
        return None
    if ts.tzinfo is not None:
        ts = ts.astimezone(timezone.utc).replace(tzinfo=None)
    return ts.isoformat(timespec="microseconds")


def _canon_num(v) -> str | None:
    return None if v is None else repr(float(v))


CURRENT_VERSION = 2


def canonical(events: list[TelemetryEvent], version: int = CURRENT_VERSION) -> bytes:
    rows = []
    for e in sorted(events, key=lambda e: e.event_id):
        row = [e.event_id, e.node_id, _canon_ts(e.timestamp), e.event_type, e.sub_definition,
               _canon_num(e.magnitude), _canon_num(e.raw_value), e.unit, _canon_num(e.latitude),
               _canon_num(e.longitude), _canon_num(e.depth_km), e.data_source]
        if version >= 2:
            row += [e.event_subtype, bool(e.is_critical)]
        rows.append(row)
    return json.dumps(rows, separators=(",", ":"), ensure_ascii=False).encode()


def block_hash(prev_hash: str, events: list[TelemetryEvent], version: int = CURRENT_VERSION) -> str:
    return hashlib.sha256(prev_hash.encode() + canonical(events, version)).hexdigest()


def seal(db: Session) -> ChronicleBlock | None:
    """Seal all unsealed archived events into the next block. Returns the block, or None if nothing to seal."""
    pending = (db.query(TelemetryEvent)
               .filter(TelemetryEvent.chronicle_height.is_(None), TelemetryEvent.event_type.notin_(EPHEMERAL_TYPES))
               .order_by(TelemetryEvent.event_id).limit(MAX_BLOCK_EVENTS).all())
    if not pending:
        return None
    tip = db.query(ChronicleBlock).order_by(ChronicleBlock.height.desc()).first()
    height = (tip.height + 1) if tip else 0
    prev = tip.block_hash if tip else GENESIS
    block = ChronicleBlock(height=height, prev_hash=prev, block_hash=block_hash(prev, pending, CURRENT_VERSION),
                           event_ids=[e.event_id for e in pending], event_count=len(pending), version=CURRENT_VERSION)
    db.add(block)
    for e in pending:
        e.chronicle_height = height
    db.commit()
    return block


def archive(db: Session, older_than_days: int) -> int:
    """Drop the event rows of the oldest blocks sealed more than `older_than_days` ago (keeping the blocks). Returns blocks archived.
    Only a contiguous run from the start of the chain is archived, so verification never has a gap in the middle."""
    from datetime import datetime, timedelta
    cutoff = datetime.now(timezone.utc) - timedelta(days=older_than_days)
    done = 0
    for b in db.query(ChronicleBlock).order_by(ChronicleBlock.height).all():
        if b.archived:
            continue
        sealed = b.sealed_at if b.sealed_at is None or b.sealed_at.tzinfo else b.sealed_at.replace(tzinfo=timezone.utc)
        if sealed is None or sealed > cutoff:
            break
        ids = list(b.event_ids or [])
        for i in range(0, len(ids), 500):
            db.query(TelemetryEvent).filter(TelemetryEvent.event_id.in_(ids[i:i + 500])).delete(synchronize_session=False)
        b.event_ids, b.archived = [], True
        db.commit()
        done += 1
    return done


def verify(db: Session) -> dict:
    """Recompute the whole chain. Reports the first broken block and why."""
    prev = GENESIS
    blocks = db.query(ChronicleBlock).order_by(ChronicleBlock.height).all()
    total = 0
    archived = sum(1 for b in blocks if b.archived)
    for b in blocks:
        if b.prev_hash != prev:
            return {"valid": False, "blocks": len(blocks), "events": total, "archived_blocks": archived, "broken_height": b.height,
                    "reason": "chain link broken (prev_hash mismatch)"}
        if not b.archived:
            events = db.query(TelemetryEvent).filter(TelemetryEvent.event_id.in_(b.event_ids)).all()
            if len(events) != len(b.event_ids):
                return {"valid": False, "blocks": len(blocks), "events": total, "archived_blocks": archived, "broken_height": b.height,
                        "reason": f"{len(b.event_ids) - len(events)} sealed event(s) missing"}
            if block_hash(b.prev_hash, events, b.version or 1) != b.block_hash:
                return {"valid": False, "blocks": len(blocks), "events": total, "archived_blocks": archived, "broken_height": b.height,
                        "reason": "sealed event data altered"}
        total += b.event_count
        prev = b.block_hash
    return {"valid": True, "blocks": len(blocks), "events": total, "archived_blocks": archived, "tip": prev, "broken_height": None, "reason": None}
