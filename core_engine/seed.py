"""
CHRONICLE — Seed Data
Populate the Node Registry with the Solar System baseline.
"""
from models import Base, UniversalNode, TelemetryEvent, EpochCheckpoint

SOLAR_SYSTEM_NODES = [
    {"node_id": "SOL", "name": "Sol", "node_type": "hardware_node", "spectral_class": "G2V",
     "temperature_k": 5778, "mass_kg": 1.989e30, "radius_km": 696340, "luminosity_solar": 1.0,
     "magnitude": -26.74, "data_source": "NASA_HORIZONS", "description": "Local star. Primary power source."},
    {"node_id": "MERCURY", "name": "Mercury", "node_type": "nested_system", "parent_node_id": "SOL",
     "semi_major_axis_au": 0.387, "orbital_period_days": 87.97, "eccentricity": 0.205,
     "mass_kg": 3.301e23, "radius_km": 2439.7, "temperature_k": 440, "data_source": "NASA_HORIZONS"},
    {"node_id": "VENUS", "name": "Venus", "node_type": "nested_system", "parent_node_id": "SOL",
     "semi_major_axis_au": 0.723, "orbital_period_days": 224.7, "eccentricity": 0.007,
     "mass_kg": 4.867e24, "radius_km": 6051.8, "temperature_k": 737, "data_source": "NASA_HORIZONS"},
    {"node_id": "EARTH", "name": "Earth", "node_type": "nested_system", "parent_node_id": "SOL",
     "semi_major_axis_au": 1.0, "orbital_period_days": 365.25, "eccentricity": 0.017,
     "mass_kg": 5.972e24, "radius_km": 6371, "temperature_k": 288,
     "data_source": "LOCAL_SENSORS", "description": "Local Node. Active User modification zone."},
    {"node_id": "EARTH_CORE", "name": "Earth Inner Core", "node_type": "power_supply", "parent_node_id": "EARTH",
     "radius_km": 1220, "temperature_k": 5400, "description": "Primary power supply of the Local Node."},
    {"node_id": "LUNA", "name": "Luna", "node_type": "peripheral_device", "parent_node_id": "EARTH",
     "semi_major_axis_au": 0.00257, "orbital_period_days": 27.32, "eccentricity": 0.0549,
     "mass_kg": 7.342e22, "radius_km": 1737.4, "data_source": "NASA_HORIZONS"},
    {"node_id": "MARS", "name": "Mars", "node_type": "nested_system", "parent_node_id": "SOL",
     "semi_major_axis_au": 1.524, "orbital_period_days": 687.0, "eccentricity": 0.093,
     "mass_kg": 6.417e23, "radius_km": 3389.5, "temperature_k": 210, "data_source": "NASA_HORIZONS"},
    {"node_id": "JUPITER", "name": "Jupiter", "node_type": "nested_system", "parent_node_id": "SOL",
     "semi_major_axis_au": 5.203, "orbital_period_days": 4332.59, "eccentricity": 0.049,
     "mass_kg": 1.898e27, "radius_km": 69911, "temperature_k": 165, "data_source": "NASA_HORIZONS"},
    {"node_id": "SATURN", "name": "Saturn", "node_type": "nested_system", "parent_node_id": "SOL",
     "semi_major_axis_au": 9.537, "orbital_period_days": 10759.22, "eccentricity": 0.057,
     "mass_kg": 5.683e26, "radius_km": 58232, "temperature_k": 134, "data_source": "NASA_HORIZONS"},
    {"node_id": "URANUS", "name": "Uranus", "node_type": "nested_system", "parent_node_id": "SOL",
     "semi_major_axis_au": 19.19, "orbital_period_days": 30688.5, "eccentricity": 0.047,
     "mass_kg": 8.681e25, "radius_km": 25362, "temperature_k": 76, "data_source": "NASA_HORIZONS"},
    {"node_id": "NEPTUNE", "name": "Neptune", "node_type": "nested_system", "parent_node_id": "SOL",
     "semi_major_axis_au": 30.07, "orbital_period_days": 60182, "eccentricity": 0.009,
     "mass_kg": 1.024e26, "radius_km": 24622, "temperature_k": 72, "data_source": "NASA_HORIZONS"},
    # Key satellites
    {"node_id": "ISS", "name": "ISS (Zarya)", "node_type": "signal_emitting_kinetic_node", "parent_node_id": "EARTH",
     "altitude_km": 420, "signal_frequency_mhz": 145.8, "inclination_deg": 51.6,
     "data_source": "NORAD_TLE", "description": "International Space Station. Multi-user orbital platform."},
    {"node_id": "JWST", "name": "James Webb Space Telescope", "node_type": "signal_emitting_kinetic_node",
     "parent_node_id": "SOL", "altitude_km": 1500000, "signal_frequency_mhz": 25900,
     "data_source": "NASA_HORIZONS", "description": "Deep-field observation node at Sun-Earth L2."},
    # Key stars
    {"node_id": "SIRIUS", "name": "Sirius", "node_type": "hardware_node", "spectral_class": "A1V",
     "temperature_k": 9940, "distance_ly": 8.6, "magnitude": -1.46, "ra": 101.287, "dec": -16.716,
     "data_source": "HIPPARCOS", "description": "Brightest star. Sothic Cycle anchor for Ancient Epoch."},
    {"node_id": "POLARIS", "name": "Polaris", "node_type": "hardware_node", "spectral_class": "F7Ib",
     "temperature_k": 6015, "distance_ly": 433, "magnitude": 1.98, "ra": 37.9546, "dec": 89.2641,
     "pm_ra_mas_yr": 44.48, "pm_dec_mas_yr": -11.85,
     "data_source": "HIPPARCOS", "description": "Current pole star (Epoch IV). Precession swaps this role over ~26,000yr."},
    {"node_id": "BETELGEUSE", "name": "Betelgeuse", "node_type": "hardware_node", "spectral_class": "M1Ia",
     "temperature_k": 3500, "distance_ly": 700, "magnitude": 0.42, "ra": 88.793, "dec": 7.407,
     "data_source": "HIPPARCOS", "description": "Red supergiant. Candidate for near-term supernova."},
    {"node_id": "THUBAN", "name": "Thuban", "node_type": "hardware_node", "spectral_class": "A0III",
     "temperature_k": 10500, "distance_ly": 303, "magnitude": 3.65, "ra": 211.0973, "dec": 64.3759,
     "pm_ra_mas_yr": -56.52, "pm_dec_mas_yr": 17.19,
     "data_source": "HIPPARCOS", "description": "Pole star of Epoch II (Old Kingdom Egypt), ~3000 BC. Precession target of the Great Pyramid's northern shaft."},
    {"node_id": "VEGA", "name": "Vega", "node_type": "hardware_node", "spectral_class": "A0V",
     "temperature_k": 9602, "distance_ly": 25, "magnitude": 0.03, "ra": 279.2347, "dec": 38.7837,
     "pm_ra_mas_yr": 200.94, "pm_dec_mas_yr": 286.23,
     "data_source": "HIPPARCOS", "description": "Future pole star, peaking ~13500 CE (Epoch V+ projection)."},
]

EPOCH_CHECKPOINTS = [
    {"checkpoint_id": "SOTHIC_SIRIUS_01", "epoch": "epoch_ii", "name": "Sirius Sothic Cycle Baseline",
     "node_id": "SIRIUS", "approximate_year": -3000, "data_source": "Egyptian_Sothic_Cycle",
     "description": "Heliacal rising of Sirius used as calendar anchor by Pharaonic civilization."},
    {"checkpoint_id": "PYRAMID_ALIGN_01", "epoch": "epoch_ii", "name": "Great Pyramid Stellar Alignment",
     "node_id": "THUBAN", "approximate_year": -2560, "data_source": "Pyramid_Orientation",
     "description": "Northern shaft of Great Pyramid aligned to Thuban, the pole star of that era (not Polaris). Verified by /epoch/sky precession model."},
    {"checkpoint_id": "SUMERIAN_VENUS", "epoch": "epoch_ii", "name": "Venus Tablet of Ammisaduqa",
     "node_id": "VENUS", "approximate_year": -1650, "data_source": "Sumerian_Records",
     "description": "Earliest known Venus observation records. Orbital parameters validated."},
]

def seed():
    """Destructive reseed of the database at DATABASE_URL (dev tool)."""
    from database import SessionLocal, engine
    Base.metadata.create_all(engine)
    session = SessionLocal()

    # Clear existing
    session.query(EpochCheckpoint).delete()
    session.query(TelemetryEvent).delete()
    session.query(UniversalNode).delete()
    session.commit()

    # Insert nodes
    for data in SOLAR_SYSTEM_NODES:
        session.add(UniversalNode(**{"epoch": "epoch_iv", **data}))
    session.commit()

    # Insert epoch checkpoints
    for data in EPOCH_CHECKPOINTS:
        session.add(EpochCheckpoint(**data))
    session.commit()

    count = session.query(UniversalNode).count()
    print(f"✓ Seeded {count} nodes and {len(EPOCH_CHECKPOINTS)} epoch checkpoints")
    session.close()

if __name__ == "__main__":
    seed()
