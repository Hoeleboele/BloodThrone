# Blood Throne Hero Tracker

A mobile-first web app for tracking the 12 Blood Throne heroes through a campaign. It works like filling in the paper hero sheets, without copying their look. It is built with plain HTML, CSS and JavaScript and needs no build step.

## Features

- **Campaigns**: the start menu lists your campaigns and lets you start a new one. Each campaign keeps its own progress for all 12 heroes, and a new campaign starts fresh at level 1. Campaigns can be renamed, exported, imported and deleted.
- **Hero roster**: every hero shows their level, XP, an HP bar and reminders for level-ups or unchosen feats and boosts.
- **Level & XP**: set the level directly using the 1–10 level circles, or track XP. The app tells you when you have enough XP to level up (100 XP per level).
- **HP tracker**: damage and heal buttons. Max HP includes the HP gained at levels 3, 5, 7 and 9.
- **Stats**: every derived stat is shown with its full breakdown as printed on the sheet (Starting + modifiers). Feat, stat boost and equipment bonuses are added automatically, and you can add your own modifiers.
- **Feats**: level-1 feats are pre-selected. Class feats (levels 2/4/6/8) and general feats (levels 3/7) are chosen with their rules text shown. Choices above the hero's current level are locked.
- **Stat boosts**: boost points at levels 5 and 9, plus Gifted for Kar Bjornson. A boost raises the attribute by 1, and the attribute's modifier on every stat it feeds goes up with it (for example *Constitution +2* becomes *+3*). A higher HP Gained counts for every odd level already reached. Attributes feed these stats:
  - Constitution → HP, Fortitude and HP gained
  - Perception → Accuracy and Finesse
  - Resolve → Metaphysics and Denial
  - Dexterity → Evasion
  - Intelligence → Will and Class Skills
- **Equipment upgrades**: tick upgrades as you buy them. Bonuses such as *Swift (Initiative +1)* or *Fortified (DR +1)* are applied automatically.
- **Notes**: a notes field for each hero.
- **Saving**: progress is saved in the browser's `localStorage`. Export a campaign to a JSON file and import it on another device or browser. Progress saved by the earlier single-campaign version is moved into a campaign called "My campaign".

## Files

| File | Purpose |
| --- | --- |
| `index.html`, `styles.css`, `app.js` | The app |
| `heroes.json` | Hero data: printed level-1 totals, equipment, feat options |
| `sheet-data.json` | Stat breakdowns and feat rules text extracted from the hero sheet PDF |
| `tools/extract_sheet_data.py` | Regenerates `sheet-data.json` from `blood-throne-all-hero-sheets.pdf` |

The PDFs are not included in the repository (see `.gitignore`).

## Running locally

The app loads JSON with `fetch`, so it has to be served over HTTP rather than opened as a file:

```sh
python -m http.server 8000
```

Then open <http://localhost:8000>.

## Regenerating sheet data

With the hero sheet PDF placed next to `heroes.json`:

```sh
pip install pypdf
python tools/extract_sheet_data.py
```

## Deploying

The site is served by GitHub Pages from the root of the `main` branch.
