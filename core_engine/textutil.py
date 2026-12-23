"""Tiny text helpers shared by the modules that build user-facing sentences."""


def cap(text: str) -> str:
    """Capitalise the first letter only ("a tropical cyclone (…)" → "A tropical cyclone (…)"); the plain-language glosses are written to sit
    inside a sentence, and several are shown on their own."""
    return text[:1].upper() + text[1:]
