"""Build sheet-data.json from the hero sheet PDF: per-hero stat breakdowns
(Starting value + labelled modifiers) and feat rules text with parsed stat bonuses.

Usage: python tools/extract_sheet_data.py   (requires `pip install pypdf` and the PDF next to heroes.json)
"""
import json
import re
from pathlib import Path

import pypdf

ROOT = Path(__file__).resolve().parent.parent
PDF = ROOT / "blood-throne-all-hero-sheets.pdf"

STATS = {
    "hp": "hp", "accuracy": "accuracy", "metaphysics": "metaphysics", "finesse": "finesse",
    "denial": "denial", "evasion": "evasion", "fortitude": "fortitude", "will": "will",
    "initiative": "initiative", "movement": "movement", "class skills": "class_skills",
    "damage reduction": "dr",     "dr": "dr", "pd": "pd", "power": "power",
}


def clean(text):
    text = re.sub(r"\s+", " ", text).strip().lower().replace("’", "'")
    text = re.sub(r"(^|[.!?]\s+)([a-z])", lambda m: m.group(1) + m.group(2).upper(), text)
    for a, b in ((" hp", " HP"), ("dr+", "DR +"), (" dr ", " DR "), (" rd", " RD"), (" pd", " PD"), (" dd", " DD")):
        text = text.replace(a, b)
    return re.sub(r"^(Pd|Dr|Hp) ", lambda m: m.group(1).upper() + " ", text)


def parse_bonuses(desc):
    """Only treat a description as a stat bonus when it is purely 'stat[, stat] +N'."""
    m = re.fullmatch(r"([a-z ,]+?)\s*([+-]\d+)\.?", desc.lower().strip())
    if not m:
        return {}
    names = [n.strip().replace("and ", "") for n in m.group(1).split(",")]
    if not all(n in STATS for n in names):
        return {}
    return {STATS[n]: int(m.group(2)) for n in names}


ANCHORS = {
    "HP": "hp", "ACCURACY": "accuracy", "METAPHYSICS": "metaphysics", "FINESSE": "finesse",
    "DENIAL": "denial", "EVASION": "evasion", "FORTITUDE": "fortitude", "WILL": "will",
    "INITIATIVE": "initiative", "MOVEMENT": "movement", "CLASS SKILLS": "class_skills",
    "HP GAINED": "hp_gained_per_odd_level",
}
NUM = re.compile(r"^[+-]?\d+$")


def positioned_items(page):
    items = []

    def visit(text, cm, tm, _fd, _fs):
        t = text.strip()
        if t and t not in ("Modifier", "Starting", "="):
            items.append((tm[4] * cm[0] + cm[4], tm[5] * cm[3] + cm[5], t))

    page.extract_text(visitor_text=visit)
    return [i for i in items if i[0] < 370 and 180 < i[1] < 662]


def split_labels(text, vocab):
    """Some PDF text runs hold several modifier labels, e.g. 'Intelligence Level 1 Feat Armor'."""
    pattern = "|".join(re.escape(v) for v in sorted(vocab, key=len, reverse=True))
    found = re.findall(pattern, text, re.IGNORECASE)
    rest = re.sub(pattern, "", text, flags=re.IGNORECASE).strip()
    return found if found and not rest else [text]


def stat_breakdown(page, hero):
    items = positioned_items(page)
    vocab = {"Might", "Constitution", "Perception", "Dexterity", "Resolve", "Intelligence", "Heritage",
             "Armor", "Shield", "Main-hand", "Off-hand", "Level 1 Feat"}
    vocab.update(re.split(r"\s*\(", f)[0] for f in hero["level_1_feats"])
    anchors = [(y, ANCHORS[t]) for x, y, t in items if x < 80 and t in ANCHORS]
    result = {}
    for ay, key in anchors:
        near = [(x, y, t) for x, y, t in items if ay - 26 <= y <= ay + 4]
        labels = []
        for x, y, t in sorted((i for i in near if i[0] >= 130 and i[1] >= ay - 4 and not NUM.match(i[2])), key=lambda i: i[0]):
            labels.extend(split_labels(t, vocab))
        values = []
        for x, y, t in sorted((i for i in near if i[0] >= 130 and i[1] < ay - 8), key=lambda i: i[0]):
            values.extend(v for v in t.split() if NUM.match(v))
        start = [t for x, y, t in near if 100 <= x < 130 and y < ay - 8 and NUM.match(t)]
        total = [t for x, y, t in near if x < 80 and y < ay - 8 and NUM.match(t)]
        mods = [{"label": l, "value": int(v)} for l, v in zip(labels, values)]
        entry = {"starting": int(start[0]) if start else None, "modifiers": mods}
        expected = hero["stats"][key]
        calc = (entry["starting"] or 0) + sum(m["value"] for m in mods)
        if len(labels) != len(values) or calc != expected or not total or int(total[0]) != expected:
            print(f"  check {hero['name']} {key}: start={start} labels={labels} values={values} total={total} json={expected}")
        result[key] = entry
    return result


def main():
    data = json.loads((ROOT / "heroes.json").read_text(encoding="utf-8"))
    reader = pypdf.PdfReader(str(PDF))
    pages = [p.extract_text() for p in reader.pages]
    result = {}
    for hero in data["heroes"]:
        page_no = next(i for i, p in enumerate(pages) if hero["name"] in p)
        page = pages[page_no]
        names = set()
        for opts in hero["feat_options"].values():
            names.update(opts)
        # Feat entries look like " Feat Name: description"
        starts = []
        for name in names:
            pat = r"\s+".join(re.escape(w) for w in name[:14].split()).replace("'", "['’]")
            m = re.search(r"(?m)^ ?" + pat + r"[^:\n]*:", page, re.IGNORECASE)
            if m:
                starts.append((m.start(), m.end(), name))
        starts.sort()
        # A feat's text ends at the next entry, a sheet marker, or the class ability text.
        ability = re.escape(hero["class_ability"].split(":")[0])
        entry = re.compile(r"(?m)^ [A-Z]|^This Model gains 1|^✓|^[+-]\d+\s*$|^[+-]\d+ [+-]\d|^(?i:" + ability + "):")
        feats = {}
        for i, (s, e, name) in enumerate(starts):
            nxt = starts[i + 1][0] if i + 1 < len(starts) else len(page)
            b = entry.search(page, e + 3, nxt)
            desc = clean(page[e:(b.start() if b else nxt)])
            cut = desc.lower().find(clean(hero["class_ability"].split(":")[0]).lower() + ":")
            if cut > 0:
                desc = desc[:cut].strip()
            feats[name] = {"text": desc, "bonuses": parse_bonuses(desc)}
        missing = names - feats.keys()
        if missing:
            print(hero["name"], "missing:", sorted(missing))
        result[hero["name"]] = {"breakdown": stat_breakdown(reader.pages[page_no], hero), "feats": feats}
    (ROOT / "sheet-data.json").write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print("wrote sheet-data.json")


if __name__ == "__main__":
    main()
