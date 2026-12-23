"""Shared rules for the back room. Nothing here prints a taxpayer number."""
import json
import os
import re
import unicodedata

VAULT = os.environ.get("BACKROOM_VAULT", "/vault")

# IRS list of valid employer number prefixes (irs.gov, "How EINs are assigned and valid EIN prefixes").
EIN_PREFIXES = set(
    "01 02 03 04 05 06 10 11 12 13 14 15 16 20 21 22 23 24 25 26 27 30 31 32 33 34 35 36 37 38 39 "
    "40 41 42 43 44 45 46 47 48 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 65 66 67 68 71 72 73 74 "
    "75 76 77 80 81 82 83 84 85 86 87 88 90 91 92 93 94 95 98 99".split())


def real_number(kind, digits):
    """True if the IRS or SSA could have issued this number."""
    if kind == "EIN":
        return digits[:2] in EIN_PREFIXES
    area, group, serial = int(digits[:3]), int(digits[3:5]), int(digits[5:])
    if group == 0 or serial == 0:
        return False
    if area >= 900:  # ITIN, or an adoption number
        return group in range(50, 66) or group in range(70, 89) or group in range(90, 93) or group in range(93, 100)
    return area not in (0, 666)


def pretend_number(kind, digits):
    """True for the invented numbers in mock/. Real life never issues them, so they can't be somebody's."""
    if kind == "EIN":
        return digits[:2] not in EIN_PREFIXES
    return digits[0] == "9" and digits[3] == "1" and digits[4] in "0123456"


def check_number(kind, digits, pretend):
    if len(digits) != 9:
        return "invalid"
    return "ok" if (pretend_number if pretend else real_number)(kind, digits) else "invalid"


def dashed(kind, digits):
    return f"{digits[:2]}-{digits[2:]}" if kind == "EIN" else f"{digits[:3]}-{digits[3:5]}-{digits[5:]}"


def squeeze(text):
    return re.sub(r"\s+", " ", str(text or "")).strip()


# Letters that don't come apart into a plain letter and an accent.
LETTERS = str.maketrans({"ß": "ss", "æ": "ae", "Æ": "Ae", "œ": "oe", "Œ": "Oe", "ø": "o", "Ø": "O", "ł": "l", "Ł": "L", "đ": "d", "Đ": "D",
                         "’": "'", "‘": "'", "–": "-", "—": "-"})


def plain(text):
    """José Núñez becomes Jose Nunez. The IRS files only take plain letters."""
    return "".join(c for c in unicodedata.normalize("NFKD", squeeze(text).translate(LETTERS)) if not unicodedata.combining(c))


def clean_name(text, limit=40):
    """What a name on a card may look like: letters, digits, a few signs, 40 characters. Returns (text, changed)."""
    raw = plain(text)
    out = squeeze(re.sub(r"[^A-Za-z0-9 &'.,#()\-]", " ", raw))
    return out[:limit].strip(), out != raw or len(out) > limit


def drop_digits(text):
    """For a name line with a taxpayer number typed into it."""
    return squeeze(re.sub(r"\(\s*\)", " ", re.sub(r"\d[\d .\-]*", " ", text))).strip(" -.,#(")


def card_names(name, business, exempt=""):
    """The two names as the card may show them, and whether something was taken out."""
    # People do type their number on a name line. Count before the cut, or the start of a number could stay.
    typed_in = len(re.sub(r"\D", "", plain(f"{name} {business} {exempt}"))) > 4
    (name, changed1), (business, changed2) = clean_name(name), clean_name(business)
    if changed2:
        business = ""  # line 2 is optional, so a strange one is dropped, not shortened
    if typed_in:
        name, business = drop_digits(name), drop_digits(business)
    return name, business, changed1 or changed2 or typed_in


def load_vault():
    with open(os.path.join(VAULT, "vault.json"), encoding="utf-8") as f:
        return json.load(f)
