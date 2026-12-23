"""Reads the W-9s in /vault/in, locks the numbers in /vault/vault.json, prints cards.

A card says who sent the form and whether a usable number is on file. It never holds the number,
part of the number, or the street address.
"""
import json
import logging
import os
import pathlib
import re
import sys

from pypdf import PdfReader

from common import VAULT, card_names, check_number, squeeze

logging.disable(logging.CRITICAL)  # a PDF library warning could quote the form

TYPES = ["individual", "c_corp", "s_corp", "partnership", "trust_estate", "llc", "other"]


def field_values(path):
    """W-9 field name -> text or button state, using the short names on the IRS form."""
    out = {}
    for name, field in (PdfReader(path).get_fields() or {}).items():
        out[name.split(".")[-1]] = str(field.get("/V") or "")
    return out


def read_w9(path):
    f = field_values(path)
    if not any(k.startswith("f1_01") for k in f):
        return None  # a scan or some other PDF
    ticked = [i for i in range(7) if f.get(f"c1_1[{i}]", "/Off") not in ("", "/Off", "Off")]
    kind = TYPES[ticked[0]] if len(ticked) == 1 else "unclear"
    if kind == "llc":
        code = squeeze(f.get("f1_03[0]")).upper()[:1]
        kind = {"C": "llc_c_corp", "S": "llc_s_corp", "P": "llc_partnership"}.get(code, "unclear")
    ssn = re.sub(r"\D", "", f.get("f1_11[0]", "") + f.get("f1_12[0]", "") + f.get("f1_13[0]", ""))
    ein = re.sub(r"\D", "", f.get("f1_14[0]", "") + f.get("f1_15[0]", ""))
    exempt = squeeze(f.get("f1_05[0]"))
    m = re.match(r"^([A-Za-z .'-]+?),?\s+([A-Za-z]{2})\s+(\d{5})(?:-?(\d{4}))?$", squeeze(f.get("f1_08[0]")))
    return {
        "name": squeeze(f.get("f1_01[0]")), "business": squeeze(f.get("f1_02[0]")), "type": kind,
        "exempt": exempt if re.fullmatch(r"[1-9]|1[0-3]", exempt) else "",
        "tin_kind": "SSN" if ssn else "EIN" if ein else None, "tin": ssn or ein,
        "street": squeeze(f.get("f1_07[0]")),
        "city": m.group(1) if m else "", "state": m.group(2).upper() if m else "", "zip": m.group(3) if m else "",
    }


def main():
    pretend = "--pretend-numbers" in sys.argv
    deal = sys.argv[1]  # the host's name for this deal, so a plan made from older cards can't be built
    seen = []
    for path in sorted(p for p in pathlib.Path(VAULT, "in").rglob("*") if p.suffix.lower() == ".pdf"):
        try:
            w9 = read_w9(path)
        except Exception:  # never let a broken PDF's error text out of the room
            w9 = None
        if w9 is None:
            seen.append(({"name": "", "business": "", "type": "unclear", "number": "unreadable", "address": "missing", "exempt_code": "",
                          "flags": ["not_a_fillable_w9"]}, None))
            continue
        name, business, changed = card_names(w9["name"], w9["business"], w9["exempt"])
        w9["name"] = name  # the form gets the name the owner saw
        seen.append(({"name": name, "business": business, "type": w9["type"],
                      "number": check_number(w9["tin_kind"], w9["tin"], pretend) if w9["tin_kind"] else "missing",
                      "address": "ok" if w9["street"] and w9["zip"] else "missing", "exempt_code": w9["exempt"],
                      "flags": ["odd_text_removed"] if changed else []}, w9))
    # The hatch wants the cards in alphabetical order, so their order can't say anything about the forms.
    seen.sort(key=lambda s: "\n".join([s[0][k] for k in ("name", "business", "type", "number", "address", "exempt_code")] + s[0]["flags"]))
    vault, cards = {}, []
    for i, (card, w9) in enumerate(seen, 1):
        cards.append({"card": f"C{i:02d}", **card})
        if w9:
            vault[f"C{i:02d}"] = w9
    tmp = os.path.join(VAULT, "vault.json.tmp")
    with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
        json.dump({"deal": deal, "pretend": pretend, "cards": vault}, f)
    os.replace(tmp, os.path.join(VAULT, "vault.json"))
    print(json.dumps({"cards": cards}))


if __name__ == "__main__":
    main()
