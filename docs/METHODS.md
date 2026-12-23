# Methods and data

What Chronicle shows, where it comes from, how it is calculated, and what it cannot tell you.

## The rule everything follows

Every number is one of three things, and the page says which: **measured** (someone's instrument recorded it), **catalogued** (it comes from a published table) or **calculated here** (from the first two, with the method below). Drawings are labelled as drawings. When something is not held, the app says so instead of filling the gap.

## Download the data

Recorded events as CSV, newest first, each row with its source. Change `days` (1 to 30) or add `&format=json`.

- [Earthquakes and other seismic events, 7 days](/api/open-data?kind=quakes&days=7)
- [World hazards, 30 days](/api/open-data?kind=hazards&days=30)
- [New heat sources, 7 days](/api/open-data?kind=heat&days=7)
- [Geomagnetic activity (Kp), 30 days](/api/open-data?kind=geomagnetic&days=30)
- [Solar flares, 30 days](/api/open-data?kind=flares&days=30)

A download stops at 5,000 rows; the JSON version says whether it is complete. For research, take the data from the original provider: they correct their catalogues later, and those corrections do not always reach the copy here.

## Live sources

| What | Source | Checked | Good to know |
|---|---|---|---|
| Earthquakes | USGS | every minute | first locations and sizes are preliminary |
| Earthquakes, Europe and nearby | EMSC | every 2 minutes | two reports within 60 seconds and 100 km are treated as one event |
| Cyclones, floods, volcanoes, droughts, wildfires | GDACS | every 30 minutes | colours are GDACS's own estimate of human impact |
| Heat seen from space | NASA FIRMS (VIIRS, 375 m) | every 3 hours | shows heat, never its cause |
| Weather | Open-Meteo, with MET Norway as backup | every 30 minutes | 43 stations, model-based |
| Geomagnetic activity and solar flares | NOAA SWPC and GOES | every 5 minutes | Kp is a three-hour average |
| Planet positions | NASA JPL Horizons | every 6 hours | |
| Space station position | wheretheiss.at | every 30 seconds | |
| Satellite orbits | CelesTrak | daily copy | about 1,550 of the many thousands in orbit |
| Changing stars | ESA Gaia alerts | every 30 minutes | |

Small events may appear up to 30 minutes after they are received, because they are stored in batches.

## Catalogues

| What | Source |
|---|---|
| Confirmed exoplanets | NASA Exoplanet Archive, refreshed weekly |
| Stars brighter than magnitude 5.0 | HYG v4.1 (Hipparcos, Yale, Gliese), CC BY-SA 4.0 |
| About 3,300 galaxies | OpenNGC, CC BY-SA 4.0 |
| Spiral-arm distances | Reid et al. 2019, ApJ 885, 131 |
| Star counts near the Sun | ESA Gaia DR3 |
| Transit light curves | Kepler and TESS, from MAST |
| Planet spectra | NASA Exoplanet Archive, one paper per planet |
| Pictures | NASA Image and Video Library; sky surveys through CDS hips2fits |
| Coastlines | Natural Earth |

## How things are calculated

### The ancient sky
Earth's axis slowly swings round, so the stars that mark north change. The pole is moved with the IAU 2006 precession angles (Capitaine et al. 2003) and stars are moved in a straight line by their catalogued proper motion. The error is around arcminutes within 5,000 years of 2000. Beyond about 10,000 years it is only a rough guide, because the formula was never meant for a full 25,800-year cycle.

### Planets on a date
From 1700 to 2100, from low-precision orbital elements (Schlyter): about 1 to 2 arcminutes for planets and 0.3 degrees for the Moon. Constellations use the official IAU boundaries.

### Satellites and radio passes
Positions use the standard SGP4 method on published orbital elements. A pass is listed when the satellite climbs above 15 degrees. The expected radio frequency includes the Doppler shift from its speed towards or away from you.

### Earthquake energy
Energy comes from magnitude with the Gutenberg-Richter relation, log10 E = 1.5 M + 4.8, in joules. The comparison with TNT uses 4.184 million joules per kilogram. It is the energy carried by seismic waves, not everything the event released.

### Is today unusual?
The last 24 hours are compared with each of up to 30 earlier days, using natural earthquakes of magnitude 4.5 and above, as a z-score. It needs at least 7 days of history. It describes the record kept here and predicts nothing.

### New heat sources
A place counts as new when a 5 km square lights up after four days with no detection. Labels such as "one-off flash" describe how the heat behaved over days. They are never proof of a cause.

### Where changing stars appear
The sky is cut into 48 equal areas and the number of Gaia alerts in each is compared with an even spread. Differences are expected: most stars lie along the Milky Way, and Gaia does not look at every part of the sky equally often. A difference here is not a discovery.

### Galaxy distances
Distances for the OpenNGC galaxies are estimated from redshift with a Hubble constant of 70 km/s per megaparsec. Members of the Virgo and Fornax clusters take their cluster's distance. They can be well off for nearby galaxies, whose own motion matters.

### Kinds of planet
"Rocky", "gas giant" and the liquid-water zone are estimates from size and heat. Only a few planets have a measured atmosphere.

## What the pictures are not

- Planet orbits and star distances in the 3D view are squeezed so that everything fits. The ruler and the numbers use real distances.
- No one has photographed an exoplanet's surface. Those worlds are drawings.
- The faint spiral arms on the Milky Way map are an artist's impression. The coloured points on it are measured.
- The Big Bang scene is an illustration.

## Kronos

Kronos is the guide in the header. In this edition it uses no language model: it looks up the catalogues and live feeds, or runs the calculations above, and returns the result. It keeps no record of your question. A fuller Kronos is in development and will be opened step by step.

## Names

Standard scientific names come first. Some events also carry a Chronicle name in brackets, for example "Quarry blast (High-Energy Kinetic Pulse)". Those names belong to this project and should not be used in scientific writing.

## Not for safety decisions

This is for learning. Follow your national warning service in an emergency.
