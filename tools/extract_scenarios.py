"""Extract scenario setup, trackers and map illustrations from the supplied PDFs.

Run from the repository root with PyMuPDF installed.
"""
import json
import re
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parent.parent
TITLES = [
    "Save the Caravan", "Save the Commander", "Free the Captives 1",
    "Capture the Intel", "Supply Depot Raid 1", "Assault on the Siege Camp",
    "Secure Smuggler's Bay", "Revive the Grove", "Freed from Bondage!",
    "The Berserker of Stamford Pass", "Supply Depot Raid 2", "Capture the VIP",
    "Free the Captives 2", "Steal the Glyph Key", "We Have the Key, But to What Lock?",
    "Loot Raid 1", "Breach the Aegis", "Belphegore Strikes Back!",
    "Free the Captives 3", "A New Leader Emerges", "Secrets of the Necroscroll",
    "Take Ground!", "A Song to Remember", "A Bulwark Against Tyranny",
    "Supply Depot Raid 3", "Bring Down the Walls!", "A Traitor's Fate",
    "Loot Raid 2", "The Goddess' Tear", "Begin the Assault", "Loot Raid 3",
    "The Final Battle", "Ghorgantus Attacks!", "Ghorgantus Returns!",
    "Ghorgantus: The Final Battle!",
]


def clean(text):
    return re.sub(r"\s+", " ", text.replace("\x08", " ")).strip()


def main():
    documents = [
        pymupdf.open(ROOT / f"blood-throne-scenario-sheets-part{n}-of-3.pdf")
        for n in range(1, 4)
    ]
    pages = [(n + 1, i + 1, page) for n, doc in enumerate(documents) for i, page in enumerate(doc)]
    if len(pages) != 70:
        raise ValueError(f"Expected 70 pages, got {len(pages)}")
    maps = ROOT / "scenario-maps"
    maps.mkdir(exist_ok=True)
    scenarios = []
    for index, title in enumerate(TITLES):
        part, page_number, page = pages[index * 2]
        _, _, outcome_page = pages[index * 2 + 1]
        blocks = page.get_text("blocks")
        text = page.get_text()
        number_match = re.search(r"Plot Scenario\s+(\d+)", text)
        objective = next(b for b in blocks if "Scenario Objectives:" in b[4])
        tracker = next(b for b in blocks if "Monster Initiative Order and HP Trackers" in b[4])
        setup = next(b for b in blocks if "Game Board Setup" in b[4])
        objective_y, tracker_y = objective[1], tracker[1]

        setup_blocks = [
            clean(b[4]) for b in blocks
            if 60 <= b[0] < 305 and setup[1] < b[1] < objective_y
            and ":" in b[4] and len(clean(b[4])) > 25
        ]
        rule_blocks = sorted(
            (b for b in blocks if 60 <= b[0] < 560 and b[1] < tracker_y and (
                b[1] >= objective_y - 1 or
                (b[0] >= 305 and objective_y - 45 <= b[1] and
                 (b[4].startswith("Scenario Overview:") or b[4].startswith("Throne Rulebook.")))
             )),
            key=lambda b: (b[0] >= 305, b[1], b[0]),
        )
        rules, checks = [], []
        for block in rule_blocks:
            value = clean(block[4])
            if value.startswith("\u2022"):
                checks.append(value.lstrip("\u2022 ").strip())
            elif value == "Throne Rulebook." and rules:
                rules[-1] += " " + value
            elif value not in ("Campaign Turn:", "Hero Deployment Zone"):
                if index == 1 and value.startswith("Treasure Chest Bonus:"):
                    value = ("Treasure Chest Bonus: Each secured chest is worth 18 party XP. "
                             "For each, roll 1 red die and use the printed result symbols below "
                             "to determine whether the party gains 1 Supply or draws 1 Treasure Card.")
                rules.append(value)

        monsters = []
        for right in (False, True):
            column = sorted(
                (b for b in blocks if 60 <= b[0] < 560 and b[1] > tracker_y and (b[0] >= 305) == right),
                key=lambda b: (b[1], b[0]),
            )
            group = ""
            for block in column:
                lines = [clean(line) for line in block[4].splitlines() if clean(line)]
                for n, line in enumerate(lines):
                    if re.search(r"\(Initiative\s+[^)]+\):", line):
                        group = line
                    if "HP:" in line:
                        match = re.match(r"(.+?)\s+(\d+(?:/\d+)*)\s*HP:", line)
                        if not match:
                            raise ValueError(f"Unrecognized HP row on page {index * 2 + 4}: {line}")
                        xp = re.search(r"(\d+)\s*Exp", " ".join(lines[n:n + 2]))
                        if not group or not xp:
                            raise ValueError(f"Missing initiative or XP on page {index * 2 + 4}: {line}")
                        monsters.append({"group": group, "name": match[1], "hp": match[2], "xp": int(xp[1])})
        if len(monsters) != text.count("HP:"):
            raise ValueError(f"Missing HP rows on page {index * 2 + 4}")
        def initiative(monster):
            match = re.search(r"Initiative\s+(\d+)/(\d+)", monster["group"])
            if not match:
                raise ValueError(f"Unrecognized initiative: {monster['group']}")
            return -int(match[1]), -int(match[2])
        monsters.sort(key=initiative)

        outcomes = []
        outcome_blocks = outcome_page.get_text("blocks")
        for block in outcome_blocks:
            for match in re.finditer(r"Scenario (Victory|Failure):\s*(Morale\s*[+-]\s*\d+|Campaign Loss)?", block[4], re.I):
                outcomes.append(clean(match.group()))
        aftermath = ""
        aftermath_block = next((b for b in outcome_blocks if "Scenario Aftermath" in b[4]), None)
        if aftermath_block:
            aftermath = clean(aftermath_block[4].replace("Scenario Aftermath", "", 1))
            following = sorted(
                (b for b in outcome_blocks if abs(b[0] - aftermath_block[0]) < 3 and
                 0 <= b[1] - aftermath_block[3] < 8),
                key=lambda b: b[1],
            )
            if following and aftermath != "None" and not following[0][4].startswith("Scenario "):
                aftermath += " " + clean(following[0][4])
        elif "Scenario Aftermath\nNone" in text:
            aftermath = "None"

        map_name = f"scenario-{index + 1:02}.png"
        clip = pymupdf.Rect(61, setup[1], 552, setup[1] + 240)
        page.get_pixmap(matrix=pymupdf.Matrix(1.5, 1.5), clip=clip, alpha=False).save(maps / map_name)
        rule_image = None
        if index == 1:
            rule_image = "scenario-maps/scenario-02-dice.png"
            page.get_pixmap(matrix=pymupdf.Matrix(2, 2), clip=pymupdf.Rect(310, 395, 551, 476),
                            alpha=False).save(ROOT / rule_image)
        chest_xp = any(re.search(r"(?:Treasure|Supply) Chest Bonus:.*18\s+party\s+(?:Exp|XP)", rule, re.I)
                       for rule in rules)
        captive_xp = any(re.search(r"Freed Captive Bonus:.*10\s+Party\s+(?:Exp|XP)", rule, re.I)
                         for rule in rules)
        objective_xp = [
            18 if chest_xp and (check.startswith("Treasure Chest") or check == "Supply Chest")
            else 10 if captive_xp and re.match(r"Captive \d+$", check)
            else 0 for check in checks
        ]
        success = next((re.search(r"Benefit of Success:.*?(\d+)\s+party\s+(?:Exp|XP)", rule, re.I)
                        for rule in rules if re.search(r"Benefit of Success:.*?(\d+)\s+party\s+(?:Exp|XP)", rule, re.I)), None)
        survival_xp = 12 if any("gain 12 individual Exp instead of 6" in rule for rule in rules) else 6
        scenarios.append({
            "id": index + 1, "title": title, "plot": int(number_match[1]) if number_match else None,
            "allHeroes": bool(number_match and number_match[1] == "10"),
            "part": part, "page": page_number, "map": f"scenario-maps/{map_name}",
            "setup": setup_blocks, "rules": rules, "checks": checks, "monsters": monsters,
            "outcomes": outcomes, "aftermath": aftermath.strip(), "rule_image": rule_image,
            "objectiveXp": objective_xp, "successXp": int(success[1]) if success else 0,
            "survivalXp": survival_xp,
        })
    (ROOT / "scenarios.json").write_text(json.dumps(scenarios, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Extracted {len(scenarios)} scenarios.")


if __name__ == "__main__":
    main()
