/** Row shapes returned by the Core Engine. */

export interface RegistryNode {
  node_id: string
  name: string
  node_type: string
  epoch?: string | null
  ra?: number | null
  dec?: number | null
  distance_ly?: number | null
  latitude?: number | null
  longitude?: number | null
  altitude_km?: number | null
  spectral_class?: string | null
  mass_kg?: number | null
  radius_km?: number | null
  temperature_k?: number | null
  magnitude?: number | null
  signal_frequency_mhz?: number | null
  orbital_period_days?: number | null
  semi_major_axis_au?: number | null
  pos_x_au?: number | null
  pos_y_au?: number | null
  pos_z_au?: number | null
  parent_node_id?: string | null
  description?: string | null
  last_updated?: string | null
}

export interface TelemetryStats {
  seismic_count: number
  seismic_24h: number
  max_mag_24h: number | null
  active_nodes: number
  orbital_nodes: number
  iss_altitude_km: number | null
  iss_velocity_kmh: number | null
  iss_last_sync: string | null
}

export interface SeismicEvent {
  id: string
  time: string
  magnitude: number | null
  place: string | null
  latitude: number | null
  longitude: number | null
  depth_km: number | null
  /** USGS event type ('earthquake', 'explosion', 'quarry blast', …). Absent on very old rows. */
  kind?: string
  /** True when the catalogue says this is NOT a natural earthquake. */
  anomaly?: boolean
  /** The name a seismologist would use ("Quarry blast"). Shown first; the Chronicle term comes second. */
  standard_name?: string
  /** Chronicle term: Geometric_Node_Reconfiguration, High-Energy_Kinetic_Pulse, … */
  classification?: string
  /** Everyday-English gloss: what it is, how big, how much energy. */
  plain?: string
  /** The Lexicon term this event belongs to (a coined name, e.g. a swarm), with its everyday meaning. */
  lexicon?: { term: string; kind: string; gloss: string } | null
}

export interface WeatherExtreme { kind: string; value: number; unit: string; text: string }

/** Current surface weather at one station (Open-Meteo), or at the visitor's home. */
export interface WeatherStation {
  id: string
  name: string
  lat: number
  lon: number
  temp: number | null
  feels: number | null
  humidity: number | null
  precip: number | null
  wind: number | null
  gust: number | null
  dir: number | null
  code: number | null
  summary: string
  plain: string
  time: string
  extremes: WeatherExtreme[]
}

export interface HomePass { node_id: string; description: string; aos: string; tca: string; los: string; max_el_deg: number }

export type HazardAlert = 'green' | 'orange' | 'red'

/** A new heat source seen from space (NASA FIRMS): a place that lit up where nothing had been detected for four days. Heat alone cannot tell a blast from a fire. */
export interface Thermal {
  id: string
  latitude: number
  longitude: number
  time: string
  megawatts: number | null
  detections: number
  strong: boolean
  name: string
  plain: string
  /** What it has turned out to be, from how the spot behaved afterwards (null until its history exists). A behaviour, never a proven cause. */
  verdict?: { verdict: string; label: string; plain: string; days_seen: number; first_seen: string; last_seen: string; evidence: string[] } | null
}

/** A worldwide hazard from GDACS (cyclone, flood, volcano, drought, wildfire, tsunami): the latest advisory plus earlier positions. */
export interface Hazard {
  id: string
  event: string
  kind: string
  name: string
  alert: HazardAlert
  latitude: number
  longitude: number
  value: number | null
  unit: string | null
  time: string
  plain: string
  track: [number, number][]
}


export interface RawEvent {
  id: string
  time: string
  type: string
  node_id: string
  sub_definition: string | null
  magnitude: number | null
  raw_value: number | null
  unit: string | null
  latitude: number | null
  longitude: number | null
  depth_km: number | null
  source: string | null
  critical: boolean
  sealed_in: number | null
}

export interface RawEventsResponse {
  event_types: string[]
  events: RawEvent[]
  next_before: string | null
}


export interface ChronicleStatus {
  valid: boolean
  blocks: number
  events: number
  archived_blocks?: number
  tip?: string
  broken_height: number | null
  reason: string | null
  unsealed: number
}

export interface EpochStarPosition {
  node_id: string
  name: string
  ra_j2000: number
  dec_j2000: number
  ra: number
  dec: number
  pm_shift_arcsec: number
}

export interface EpochSky {
  year: number
  pole_ra_j2000: number
  pole_dec_j2000: number
  pole_star: { node_id: string; name: string; separation_deg: number } | null
  stars: EpochStarPosition[]
}

export interface AnisotropySector {
  sector: string
  count: number
  expected: number
  z_score: number
  dec_min: number
  dec_max: number
  ra_min: number
  ra_max: number
}

export interface AnisotropyReport {
  total_alerts: number
  sectors: AnisotropySector[]
  anomalous_sectors: string[]
  chi_square: number | null
  degrees_of_freedom?: number
  note: string | null
}

export interface SdrPredictedPass {
  id: string
  node_id: string
  beacon_freq_hz: number
  aos: string
  tca: string
  los: string
  max_el_deg: number
  tca_az_deg: number
  tca_doppler_hz: number
  aos_doppler_hz: number | null
}

export interface SdrPassesResponse {
  ground_station: { lat: number; lon: number; alt_m: number }
  beacons: Record<string, { freq_hz: number; description: string }>
  passes: SdrPredictedPass[]
}

export interface SdrObservationResult {
  observation_id: string
  pass_id: string | null
  expected_freq_hz: number | null
  freq_delta_hz: number | null
  dissonance: boolean
  reason: string | null
}

