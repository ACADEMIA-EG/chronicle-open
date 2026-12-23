"""The lesson's printed numbers and the reading pages must stay true to the code and the Markdown they come from."""
import importlib.util
import re
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("pole", ROOT / "lessons" / "moving-pole" / "pole.py")
pole = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pole)


def test_the_lesson_table_matches_what_the_code_prints():
    text = (ROOT / "lessons" / "moving-pole" / "README.md").read_text()
    rows = re.findall(r"^\| (\d+)( BCE)? \| ([\d.]+) \| ([\d.]+) \| ([\d.]+) \|$", text, re.M)
    assert len(rows) == 4
    for year, bce, *shown in rows:
        y = -int(year) if bce else int(year)
        assert [float(x) for x in shown] == [pytest.approx(pole.distance_from_pole(s, y), abs=0.006) for s in ("Polaris", "Thuban", "Vega")]


def test_the_answers_for_teachers_are_right():
    year, d = pole.closest_year("Thuban", -4000, 0)
    assert abs(year + 2800) <= 50 and d < 0.15
    assert 24 < pole.distance_from_pole("Polaris", -2560) < 26


def test_pages_are_built_from_the_current_markdown():
    r = subprocess.run([sys.executable, str(ROOT / "scripts" / "build_pages.py"), "--check"], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
