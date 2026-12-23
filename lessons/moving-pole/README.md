# Lesson: the star that marks north

**For:** ages 14 and up, or an introductory astronomy or programming class. **Time:** about 50 minutes. **Needs:** one phone or computer between two; Python 3 for the last part, with nothing to install.

## What you will learn

- The sky's north pole moves, so the North Star has not always been Polaris.
- How to test a claim about the past with a calculation.
- How far to trust a calculation, and why.

## Start with a question (5 minutes)

The Great Pyramid was built around 2560 BCE. Its builders lined it up closely with north. **Could they have used Polaris?** Write down your guess and one reason.

## Look (10 minutes)

1. Open [the ancient sky](/?tab=temporal) and choose **II · Ancient**.
2. Set the year to 2560 BCE. Find the pole marker, then the nearest bright star.
3. Move the year slowly to today. Watch which star the pole moves towards.

Write down the star nearest the pole in 2560 BCE, and the star nearest it now.

## Why it happens (10 minutes)

Earth spins like a top that leans. The Sun and Moon pull on its bulging middle, so the axis swings slowly round in a circle that takes about 25,800 years. This is called **precession**. The stars stay almost where they are; the point that Earth's axis aims at moves among them.

## Check it with code (20 minutes)

The whole program is `lessons/moving-pole/pole.py`. This is the part that matters:

```python
def distance_from_pole(star, year):
    ra, dec, pm_ra, pm_dec = STARS[star]
    ra, dec = astro.apply_proper_motion(ra, dec, pm_ra, pm_dec, year - 2000)
    return astro.separation_deg(*astro.pole_of_date(year), ra, dec)
```

It moves the star to where it was in that year, finds where the pole was, and measures the angle between them. From the repository's folder, run:

```bash
python3 lessons/moving-pole/pole.py
```

You should see the distance of each star from the pole, in degrees:

| Year | Polaris | Thuban | Vega |
|---|---|---|---|
| 2560 BCE | 25.25 | 1.34 | 47.18 |
| 1000 BCE | 17.20 | 10.05 | 50.43 |
| 2000 | 0.74 | 25.62 | 51.22 |
| 3000 | 5.05 | 30.19 | 49.84 |

**Tasks**

1. Your fist at arm's length covers about 10 degrees of sky. How many fists from the pole was Polaris in 2560 BCE?
2. In which year was Thuban closest to the pole? The program prints it.
3. Add a star of your choice to `STARS`. Has it ever been a good pole star?

## How sure are we? (5 minutes)

- The precession formula is very good within about 5,000 years of 2000. The pyramid is inside that range.
- Try the year 14000. The program still gives an answer, but the formula was not made for it. **A number is not automatically a good number.**
- The calculation shows where Thuban was. It does not show which method the builders used. That is still debated, and it needs different evidence.

## Answers for teachers

- Polaris was about 25 degrees from the pole, about two and a half fists. It could not have marked north.
- Thuban was about 1.3 degrees away in 2560 BCE, and nearest around 2800 BCE at about 0.1 degrees.
- Good answers separate what was calculated from what is guessed about the builders.
- A common mistake is to say that the stars moved. Proper motion is tiny here; the axis moved.

## Use this lesson

You may copy and change it under the licence in the repository. Please say where it came from. If you teach with it, tell us what worked and what did not.
