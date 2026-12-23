"""
CHRONICLE — Database Models (SQLAlchemy)
The Relational Node Registry.
"""
from sqlalchemy import (
    Column, String, Float, Integer, Boolean, DateTime, Text, JSON, false,
    ForeignKey, Index, Date,
)
from sqlalchemy.orm import declarative_base, relationship
from sqlalchemy.sql import func

Base = declarative_base()

class UniversalNode(Base):
    __tablename__ = "universal_nodes"
    node_id = Column(String(64), primary_key=True)
    name = Column(String(256), nullable=False, index=True)
    node_type = Column(String(64), nullable=False, index=True)
    epoch = Column(String(32), default="epoch_iv")
    ra = Column(Float)
    dec = Column(Float)
    distance_ly = Column(Float)
    latitude = Column(Float)
    longitude = Column(Float)
    altitude_km = Column(Float)
    spectral_class = Column(String(16))
    mass_kg = Column(Float)
    radius_km = Column(Float)
    temperature_k = Column(Float)
    luminosity_solar = Column(Float)
    magnitude = Column(Float)
    signal_frequency_mhz = Column(Float)
    orbital_period_days = Column(Float)
    semi_major_axis_au = Column(Float)
    eccentricity = Column(Float)
    inclination_deg = Column(Float)
    # Heliocentric ecliptic position (AU) from NASA Horizons
    pos_x_au = Column(Float)
    pos_y_au = Column(Float)
    pos_z_au = Column(Float)
    pm_ra_mas_yr = Column(Float)   # proper motion, RA*cos(dec), milliarcsec/yr (Hipparcos convention)
    pm_dec_mas_yr = Column(Float)  # proper motion, Dec, milliarcsec/yr
    parent_node_id = Column(String(64), ForeignKey("universal_nodes.node_id"))
    children = relationship("UniversalNode", backref="parent", remote_side=[node_id])
    sub_definition = Column(String(128))
    data_source = Column(String(128))
    confidence = Column(Float, default=1.0)
    description = Column(Text)
    last_updated = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    __table_args__ = (
        Index("idx_node_type_epoch", "node_type", "epoch"),
        Index("idx_parent_node", "parent_node_id"),
    )

class TelemetryEvent(Base):
    __tablename__ = "telemetry_events"
    event_id = Column(String(64), primary_key=True)
    node_id = Column(String(64), ForeignKey("universal_nodes.node_id"), nullable=False, index=True)
    timestamp = Column(DateTime(timezone=True), nullable=False, index=True)
    event_type = Column(String(64), nullable=False, index=True)
    sub_definition = Column(String(128))
    magnitude = Column(Float)
    raw_value = Column(Float)
    unit = Column(String(32))
    latitude = Column(Float)
    longitude = Column(Float)
    depth_km = Column(Float)
    correlation_score = Column(Float)
    data_dissonance = Column(Boolean, default=False)
    data_source = Column(String(128))
    event_subtype = Column(String(48))  # USGS `type` for seismic rows (NULL = earthquake): explosions are anomalies, alerted at any magnitude
    is_critical = Column(Boolean, default=False)
    chronicle_height = Column(Integer, index=True)  # ledger block that sealed this event (None = unsealed)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    node = relationship("UniversalNode")
    __table_args__ = (
        Index("idx_event_time", "timestamp"),
        Index("idx_node_event", "node_id", "timestamp"),
    )

class HeatSite(Base):
    """Memory of a ~5 km spot where NASA FIRMS has seen heat: how many separate days, since when, how strong. Derived state (not a sealed event),
    kept only for repeat-detection spots above a power floor and for every spot of a stored new-heat event, so that after a few days the
    two can be told apart: a flare burns night after night, a blast lights up once."""
    __tablename__ = "heat_sites"
    cell_y = Column(Integer, primary_key=True)
    cell_x = Column(Integer, primary_key=True)
    lat = Column(Float, nullable=False)
    lon = Column(Float, nullable=False)
    first_seen = Column(DateTime(timezone=True), nullable=False)
    last_seen = Column(DateTime(timezone=True), nullable=False, index=True)
    days_seen = Column(Integer, nullable=False, default=1)  # separate UTC days with at least one detection
    last_day = Column(Integer)  # ordinal of the latest day counted in days_seen
    max_frp = Column(Float)  # strongest pixel ever seen here, megawatts
    recent_frp = Column(Float)  # mean pixel strength in the latest pull
    tracked = Column(Boolean, default=False)  # belongs to a stored new-heat event

class EpochCheckpoint(Base):
    __tablename__ = "epoch_checkpoints"
    checkpoint_id = Column(String(64), primary_key=True)
    epoch = Column(String(32), nullable=False, index=True)
    name = Column(String(256), nullable=False)
    description = Column(Text)
    node_id = Column(String(64), ForeignKey("universal_nodes.node_id"))
    approximate_year = Column(Integer)
    data_source = Column(String(256))
    confidence = Column(Float, default=0.5)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

class PushSubscription(Base):
    """A browser Web Push subscription (one per device/browser)."""
    __tablename__ = "push_subscriptions"
    subscription_id = Column(String(64), primary_key=True)  # sha256(endpoint)
    endpoint = Column(Text, nullable=False)
    p256dh = Column(String(256), nullable=False)
    auth = Column(String(128), nullable=False)
    min_magnitude = Column(Float, nullable=False, default=5.0)
    notices = Column(Boolean, nullable=False, default=True)  # scheduled briefings (weekly digest etc.)
    anomalies = Column(Boolean, nullable=False, default=True)  # explosions & other non-earthquake events, any magnitude
    # Opt-in "my spot" alerts: a ROUNDED location (about 5 km), a radius and the kinds of event to hear about. All null = off; deleted with the subscription.
    home_lat = Column(Float)
    home_lon = Column(Float)
    home_radius_km = Column(Float)
    home_kinds = Column(String(64))  # comma-separated: quake,heat,hazard,weather
    created_at = Column(DateTime(timezone=True), server_default=func.now())






class ChronicleBlock(Base):
    """Tamper-evident ledger: each block hashes a batch of archived events plus the previous block's hash."""
    __tablename__ = "chronicle_blocks"
    height = Column(Integer, primary_key=True, autoincrement=False)
    prev_hash = Column(String(64), nullable=False)
    block_hash = Column(String(64), nullable=False, unique=True)
    event_ids = Column(JSON, nullable=False)
    event_count = Column(Integer, nullable=False)
    version = Column(Integer, nullable=False, default=1, server_default="1")  # canonical form used when sealing (see chronicle.py)
    archived = Column(Boolean, nullable=False, default=False, server_default=false())  # rows dropped; block kept as a chain link
    sealed_at = Column(DateTime(timezone=True), server_default=func.now())


class SkyAlert(Base):
    """A real-time transient/variable-star alert (Gaia Science Alerts) — the raw material
    the Anisotropy Engine buckets into equal-area sectors to detect non-uniform sky activity."""
    __tablename__ = "sky_alerts"
    alert_name = Column(String(32), primary_key=True)  # e.g. Gaia25aeh — natural dedupe key
    ra = Column(Float, nullable=False)
    dec = Column(Float, nullable=False)
    sector = Column(String(16), nullable=False, index=True)
    galactic_lat = Column(Float, nullable=False)
    alert_mag = Column(Float)
    historic_mag = Column(Float)
    delta_mag = Column(Float)  # alert_mag - historic_mag; sign = brightening/fading
    alert_class = Column(String(32))
    alert_time = Column(DateTime(timezone=True), nullable=False, index=True)
    data_source = Column(String(64), nullable=False, default="GAIA_ALERTS")
    ingested_at = Column(DateTime(timezone=True), server_default=func.now())


class SdrPass(Base):
    """A predicted radio contact window (SGP4 + Doppler), awaiting a real SDR reading to validate against."""
    __tablename__ = "sdr_passes"
    pass_id = Column(String(40), primary_key=True)  # f"{node_id}:{aos.isoformat()}"
    node_id = Column(String(64), ForeignKey("universal_nodes.node_id"), nullable=False, index=True)
    beacon_freq_hz = Column(Float, nullable=False)
    aos = Column(DateTime(timezone=True), nullable=False, index=True)
    tca = Column(DateTime(timezone=True), nullable=False)
    los = Column(DateTime(timezone=True), nullable=False)
    max_el_deg = Column(Float, nullable=False)
    tca_az_deg = Column(Float, nullable=False)
    tca_doppler_hz = Column(Float, nullable=False)  # ≈0 by definition (range-rate is zero at closest approach)
    aos_doppler_hz = Column(Float)  # the meaningful figure: shift at acquisition of signal
    ground_lat = Column(Float, nullable=False)
    ground_lon = Column(Float, nullable=False)
    tle_epoch = Column(DateTime(timezone=True))
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class SdrObservation(Base):
    """A real RF reading submitted for validation against a predicted pass — the Epoch V
    'bite the air' check. data_dissonance mirrors TelemetryEvent's Sovereign Logic Gate."""
    __tablename__ = "sdr_observations"
    observation_id = Column(String(64), primary_key=True)
    pass_id = Column(String(40), ForeignKey("sdr_passes.pass_id"))
    node_id = Column(String(64), nullable=False)
    observed_at = Column(DateTime(timezone=True), nullable=False, index=True)
    freq_hz = Column(Float, nullable=False)
    power_db = Column(Float)
    expected_freq_hz = Column(Float)
    freq_delta_hz = Column(Float)
    data_dissonance = Column(Boolean, default=False)
    dissonance_reason = Column(String(128))
    notes = Column(String(256))
    created_at = Column(DateTime(timezone=True), server_default=func.now())












