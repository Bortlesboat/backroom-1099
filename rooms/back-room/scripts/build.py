"""Joins approved rows (card, form, box, cents) with the numbers in the vault and writes the IRS upload files.

stdin:  {"deal": "9f2c01ab", "year": 2026, "rows": [{"card": "C07", "form": "NEC", "box": "1a", "cents": 845000}]}
stdout: {"ok": true}, or which cards can't be used. The host reads the finished files itself and holds them against the plan.
"""
import csv
import io
import json
import os
import re
import sys

from common import VAULT, check_number, dashed, load_vault, plain, squeeze

HERE = os.path.dirname(os.path.abspath(__file__))
# The 2026 form calls it box 1a. The newest file layout the IRS has posted is for 2025 and says "Box 1".
BOXES = {("NEC", "1a"): "Box 1 - Nonemployee Compensation", ("MISC", "1"): "Box 1 - Rents", ("MISC", "3"): "Box 3 - Other income",
         ("MISC", "6"): "Box 6 - Medical and health care payments", ("MISC", "10"): "Box 10 - Gross proceeds paid to an attorney"}


SUFFIXES = {"jr": "Jr", "sr": "Sr", "ii": "II", "iii": "III", "iv": "IV"}


def fits(text, pattern, limit):
    text = squeeze(re.sub(pattern, " ", plain(text)))
    return text if 0 < len(text) <= limit else None


def person(name):
    """First, middle, last and suffix, or None if this isn't clearly one person's name in the usual order."""
    name, comma, tail = plain(name).replace("'", "").partition(",")
    parts = name.replace(".", " ").split() + tail.replace(".", " ").split()
    suffix = SUFFIXES.get(parts[-1].lower(), "") if parts else ""
    if suffix:
        parts.pop()
    if (comma and tail.strip(" .").lower() not in SUFFIXES) or len(parts) < 2 or "and" in parts or not all(re.fullmatch(r"[A-Za-z\-]+", p) for p in parts):
        return None  # "Smith, John", "Ann and Bob Lee", "John Smith 3rd"
    first, middle, last = parts[0], " ".join(parts[1:-1]), parts[-1]
    return (first, middle, last, suffix) if max(map(len, (first, middle, last))) <= 20 else None


def party(prefix, who, tin_kind, digits):
    """The name, number and address columns for the payer or a recipient. Returns (columns, problem)."""
    c = {f"{prefix} TIN Type": tin_kind, f"{prefix} Taxpayer ID Number": dashed(tin_kind, digits), f"{prefix} Country": "US"}
    if who["type"] == "individual":
        parts = person(who["name"])
        if not parts:
            return None, "name_does_not_fit"
        c[f"{prefix} Name Type"] = "I"
        c.update(zip((f"{prefix} First Name", f"{prefix} Middle Name", f"{prefix} Last Name (Surname)", f"{prefix} Suffix"), parts))
    else:
        name = fits(who["name"], r"[^A-Za-z0-9 \-#()&']", 40)
        if not name:
            return None, "name_does_not_fit"
        c[f"{prefix} Name Type"], c[f"{prefix} Business or Entity Name Line 1"] = "B", name
    street, city = fits(who["street"], r"[^A-Za-z0-9 /\-]", 35), fits(who["city"], r"[^A-Za-z ]", 40)
    if not (street and city and re.fullmatch(r"[A-Z]{2}", who["state"]) and re.fullmatch(r"\d{5}", who["zip"])):
        return None, "address_does_not_fit"
    c.update({f"{prefix} Address Line 1": street, f"{prefix} City/Town": city,
              f"{prefix} State/Province/Territory": who["state"], f"{prefix} ZIP/Postal Code": who["zip"]})
    return c, None


def main():
    order = json.load(sys.stdin)
    vault = load_vault()
    if order["deal"] != vault["deal"]:  # the cards were dealt again, so C07 may be somebody else now
        print(json.dumps({"ok": False, "problems": [{"card": r["card"], "problem": "cards_changed"} for r in order["rows"]]}))
        return 1
    pretend = vault["pretend"]
    with open(os.path.join(VAULT, "in", "company.json"), encoding="utf-8") as f:
        company = json.load(f)
    with open(os.path.join(HERE, "iris_columns_2025.json"), encoding="utf-8") as f:
        columns = json.load(f)
    payer, problem = party("Payer", {**company, "type": "company"}, "EIN", re.sub(r"\D", "", company["ein"]))
    if problem:
        print(json.dumps({"ok": False, "problems": [{"card": "company", "problem": problem}]}))
        return 1
    payer.update({"Payer Phone Type": "D", "Payer Phone": re.sub(r"\D", "", company["phone"])})

    problems, files = [], {"NEC": [], "MISC": []}
    for row in order["rows"]:
        who = vault["cards"].get(row["card"])
        if not who or not who["tin_kind"] or check_number(who["tin_kind"], who["tin"], pretend) != "ok":
            problems.append({"card": row["card"], "problem": "no_usable_number"})
            continue
        them, problem = party("Recipient", who, who["tin_kind"], who["tin"])
        if problem:
            problems.append({"card": row["card"], "problem": problem})
            continue
        box = BOXES[(row["form"], row["box"])]
        files[row["form"]].append({"Form Type": f"1099-{row['form']}", "Tax Year": str(order["year"]), **payer, **them,
                                   "2nd TIN Notice": "N", box: f"{row['cents'] / 100:.2f}"})
    if problems:  # all or nothing: never write a half-finished file
        print(json.dumps({"ok": False, "problems": problems}))
        return 1

    os.makedirs(os.path.join(VAULT, "out"), mode=0o700, exist_ok=True)
    for form, rows in files.items():
        path = os.path.join(VAULT, "out", f"1099-{form}.csv")
        if os.path.exists(path):
            os.remove(path)
        if not rows:
            continue
        text = io.StringIO()
        w = csv.DictWriter(text, fieldnames=columns[form], lineterminator="\r\n", extrasaction="raise")
        w.writeheader()
        w.writerows(rows)
        with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as f:
            f.write(text.getvalue().encode("utf-8"))
    print(json.dumps({"ok": True}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
