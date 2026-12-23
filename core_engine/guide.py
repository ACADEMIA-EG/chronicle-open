"""
KRONOS, open edition — a guide that answers only from what is held or can be calculated here. No language model, no memory, nothing stored.

It understands three kinds of question: the sky on a date ("planets on 21 December 2012"), a place now ("what's happening in Japan") and an
object in the catalogues ("tell me about TRAPPIST-1"). Every line it returns is measured, catalogued or computed, and it says so when it has
no answer. A fuller Kronos is in development and will be opened step by step.
"""
import re

from sqlalchemy.orm import Session

import catalogue
import places
import skydate

EXAMPLES = ["Tell me about TRAPPIST-1", "Where were the planets on 21 December 2012?", "What's happening in Japan?", "How far is Andromeda?"]
MAX_CHARS = 200
_NAME = re.compile(r"^\s*(?:hey |ok |okay )?kronos[,:]?\s+", re.I)


def ask(db: Session, question: str) -> dict:
    q = _NAME.sub("", re.sub(r"\s+", " ", question)).strip()[:MAX_CHARS]
    if q:
        when = skydate.detect(q)
        if when:
            lines = skydate.facts(when)
            if skydate.YEAR_MIN <= when.year <= skydate.YEAR_MAX:
                lines += skydate.focus_stays(when, skydate.named_constellation(q))
            year = when.year + (when.timetuple().tm_yday - 1) / 365.25
            return _answer("sky", lines, "Calculated here from orbital elements (see Methods).", {"type": "epoch", "epoch": "ANCIENT", "year": round(year, 2)})
        place = places.detect(q)
        if place:
            return _answer("place", places.facts(db, place), "Live feeds: USGS, EMSC, GDACS, NASA FIRMS, Open-Meteo.",
                           {"type": "place", "name": place.name, "lat": place.clat, "lon": place.clon})
        ent = catalogue.detect(q)
        if ent:
            return _answer("object", catalogue.facts(ent), "This site's own catalogues (see Methods for each source).", {"type": "find", "name": ent["name"]})
    return {**_answer("none", ["I can only answer from the data held here: an object in the catalogues, a place right now, or the sky on a date."], None, None),
            "examples": EXAMPLES}


def _answer(topic: str, lines: list[str], source: str | None, action: dict | None) -> dict:
    return {"topic": topic, "lines": lines, "source": source, "action": action}
