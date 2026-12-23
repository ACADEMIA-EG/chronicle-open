<p align="center"><img src="docs/images/banner.svg" alt="Chronicle: the sky and the Earth, live, with the source of every number" width="100%"></p>

Chronicle is a free web app for exploring space and the Earth together: live earthquakes, storms, satellites and space weather beside real catalogues of stars, planets and galaxies. It runs in a browser on a phone or a computer. It is made for students, teachers and anyone curious.

[![test](https://github.com/CHONOS-ORACLE/chronicle-open/actions/workflows/test.yml/badge.svg)](https://github.com/CHONOS-ORACLE/chronicle-open/actions/workflows/test.yml)

**Try it:** <https://chronos-oracle-public.pages.dev>

| Ask about a star and fly there | The living Earth | On a phone |
|---|---|---|
| <img src="docs/images/kronos.jpg" alt="The TRAPPIST-1 system in 3D with Kronos listing its seven planets" width="420"> | <img src="docs/images/earth.jpg" alt="A see-through Earth with live earthquakes at their depth and world hazards" width="420"> | <img src="docs/images/phone.jpg" alt="The Andromeda Galaxy on a phone screen" width="150"> |

## What makes it different

- **It shows its sources.** Each number is measured, catalogued or calculated here, and the [methods page](docs/METHODS.md) says how.
- **It says what it does not know.** It keeps a list of what it does not hold, and labels drawings as drawings.
- **It puts the sky and the Earth in one place**, from an earthquake an hour ago to the pole star of 2800 BCE.

## What you can do

| | |
|---|---|
| **Space** | Fly through about 1,600 stars, 6,000 planets around other stars and 3,300 galaxies in their real directions |
| **Time** | See the sky of any year from 13,000 BCE and watch the pole star change |
| **Earth** | Follow live earthquakes at their depth, storms, floods, volcanoes, heat seen from space and weather |
| **Satellites** | Track about 1,550 objects and find when the space station passes over you |
| **Ask Kronos** | Ask about an object, a place or a date, and get an answer from the data held here |
| **Download** | Take the recorded events as CSV or JSON |

## Kronos

Kronos is Chronicle's guide. In this edition it answers only from the catalogues, the live feeds and calculations, with no language model, and it keeps no record of what you ask. A fuller Kronos is in development and will be opened step by step.

## Teach with it

Start with [The star that marks north](lessons/moving-pole/README.md): a 50-minute lesson on why the North Star changes, with a short Python program that students can run and change. It needs nothing installed beyond Python 3.

## Run it yourself

You need Python 3.13 and Node 22 or newer.

```bash
python3 -m venv venv && venv/bin/pip install -r core_engine/requirements.txt
```

```bash
cd core_engine && ../venv/bin/python -m uvicorn chronicle_main:app --port 8000
```

In a second terminal:

```bash
cd interface_ui && npm ci && npm run dev
```

Open <http://localhost:5173>. Live data fills in within a few minutes. Everything works without keys; for heat seen from space, get a free [NASA FIRMS key](https://firms.modaps.eosdis.nasa.gov/api/map_key/) and set `FIRMS_MAP_KEY`. Data is kept in a local SQLite file unless you set `DATABASE_URL`.

## Check it

```bash
venv/bin/pip install -r core_engine/requirements-dev.txt && venv/bin/python -m pytest core_engine/tests
```

```bash
cd interface_ui && npm run lint && npm test && npm run build
```

## How it is built

- `core_engine/`: Python (FastAPI). `open_api.py` holds every public route, `workers/` collects the feeds, `astro.py` holds the astronomy.
- `interface_ui/`: React and three.js.
- `docs/METHODS.md`: sources, formulas and limits.
- `lessons/`: lessons with their code.
- `scripts/`: rebuild each catalogue from its original source.

## Limits

This is for learning, not for safety decisions. Follow your national warning service in an emergency. For research, take the data from the original providers.

## Licence and citation

The code, lessons and pages are under the [MIT licence](LICENSE): use, change and share them, and keep the copyright notice.

The bundled data keeps its own terms and is **not** covered by the MIT licence:

- Stars (`stars.json`): from the [HYG database](https://github.com/astronexus/HYG-Database), CC BY-SA 4.0.
- Galaxies (`galaxies-ngc.json`): from [OpenNGC](https://github.com/mattiaverga/OpenNGC) by Mattia Verga and contributors, CC BY-SA 4.0. Distances were estimated here.
- Everything else: credited to its source in the [methods page](docs/METHODS.md).

To cite Chronicle, use [CITATION.cff](CITATION.cff), and also cite the data provider you relied on.

## Take part

Report a wrong number, an unclear sentence or an idea for a lesson by opening an issue. If you used Chronicle in a class, tell us what worked and what did not: that helps most.
