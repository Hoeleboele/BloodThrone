# Blood Throne Hero Tracker

A mobile-first web app for tracking the 12 Blood Throne heroes through a campaign. It works like filling in the paper hero sheets, without copying their look. It is built with plain HTML, CSS and JavaScript and needs no build step.

## Features

- **Campaigns**: the start menu highlights the most recently updated campaign, its strategic phase and selected scenario, with a button to continue. It also lists campaigns and lets you start a new one. Each campaign keeps its own progress for all 12 heroes, and a new campaign starts fresh at level 1. Campaigns can be renamed, exported, imported and deleted.
- **Guided setup**: new campaigns offer an optional setup for opening progress, strategic resources and the initial party. Starting with the second opening marks the first as already completed and makes the second available; choosing both completed starts the campaign ready for its next turn. Skipping setup leaves a fresh campaign.
- **Hero roster**: every hero shows their level, XP, an HP bar and reminders for level-ups or unchosen feats and boosts. Filter the roster or campaign-board heroes by state, level-up attention and archetype.
- **Undo**: the campaign menu can undo the most recent saved campaign change, including linked XP, HP, resources, construction, scenario rewards and building destruction. Text typed in one editing session is one change. Undo survives a reload but is not included in exports, has no redo, and cannot restore a deleted campaign. Filters and searches are not campaign changes.
- **Campaign search**: search scenario history, events, assignments and current campaign and turn notes from the Notes or History tab.
- **Rules reference**: the Rules button immediately searches the local reference, then adds official results when available. Recent searches are stored on this device. Hero abilities, feats and equipment choices include buttons for related entries; the scenario play view also links to common actions and status effects. Ambiguous enhanced upgrades link to both possible rules. Official lookups require internet access; the local reference remains available offline.
- **Printable rules overview**: `rules-overview.pdf` summarizes status effects and advantage on page 1, with common character actions and an icon reference on page 2. The accompanying HTML is the printable source.
- **Campaign board**: use the tabs for strategic resources, the scenario phase and current scenario, hero states and assignments, campaign notes, and history. The Notes tab also holds the current turn's event and notes. On mobile, tap the bottom menu to open the tabs or use the arrows to move between tabs, wrapping around at either end. Record the two opening scenarios, then follow the strategic turn steps through the next scenario and its resolution. Check each task in the current step before continuing or finishing the turn; completing a scenario on its screen checks its task automatically. Specify whether the event is a crisis, assign responders and an eligible party, and record the outcome and whether each participant was knocked out. The tracker enforces party and archetype idle limits. Existing campaigns can skip the opening and set the number of completed turns.
- **Level-ups tab**: when a hero can level up or has an unlocked feat or stat boost to choose, the campaign board shows a Level-ups tab. On mobile, a badge beside the menu shows how many heroes need attention. Make those choices there and swipe or use the navigation buttons to move between eligible heroes. The tab disappears when all choices are complete.
- **Scenario sheets**: choose a numbered plot scenario, side quest or custom scenario on the campaign board and open its separate scenario screen; enter a custom scenario's name there. Mark destroyed monsters individually or use **Mark all monsters slain**, mark secured objectives, choose Victory or Defeat (or enter another outcome), and enter any other party XP. Monster, objective and applicable victory XP are shared among participating heroes, rounding each share up. Enter each participating hero's full survived turns (0–6), or use **Survived** for all 6; the selected party comes from the campaign board, and individual XP is added at the scenario's per-turn rate. Surviving all 6 turns automatically marks a hero as not knocked out; surviving fewer than 6 marks them as knocked out. Changes recalculate hero XP, including when the party changes. Known scenario resource gains are filled automatically based on the outcome and marked objectives until edited; dice rolls, untracked ongoing bonuses and losses must be handled manually. Use **Complete scenario** to apply time, morale, supply and gold gains and any outstanding XP, then return to the campaign board; opening scenarios are recorded immediately, while normal turns continue with their remaining steps. Set each current resource total on the campaign board first. Recording the scenario later applies only changes to these rewards, without duplicating them. Clear any in-progress resource gains already applied manually to avoid duplicating them; previously applied rewards and completed scenarios are not changed automatically. Killer attribution is optional. Before completing or recording a scenario, select its party and enter every participant's survived turns; completing also requires an outcome, and scenarios with a victory XP bonus require Victory or Defeat. Current older kill awards are adjusted to these rules; completed history and previous manual XP notes are not changed. Remove current scenario XP awards and applied resource gains before switching scenarios; remove affected XP awards before resetting heroes. The Final Battle includes all heroes regardless of state.
- **Scenario availability**: the scenario phase shows known unlocks and mandatory follow-ups derived from recorded scenario aftermaths, and warns about unmet scenario-specific hero, turn, building and morale requirements. These warnings do not prevent play. The Campaign Map may contain unlocks not represented by scenario aftermaths: select a scenario to mark it available or unavailable, and manually set any other required next scenario. Automatic requirements can be dismissed or restored. Imported and existing campaigns can correct availability this way; scenarios with custom outcomes do not trigger automatic aftermaths. Enable Ghorgantus separately to track morale thresholds observed while enabled. Its pending encounters take priority; if several thresholds are pending, the earliest takes priority. Dismiss encounters already played before tracking was enabled. Scenario history, settings and overrides are included in campaign exports.
- **Recorded victories**: predefined scenarios won in the recorded campaign history appear in a Victories group at the bottom of the scenario selector and remain selectable. A completed current scenario also appears there until the turn is recorded. Skipped opening scenarios without recorded outcomes are not assumed to be victories.
- **Scenario hero reference**: expand Stats or Abilities and upgrades on each participating hero's Play card to see their calculated stats and attributes, non-stat feats and equipment upgrades. Stats and attributes that differ from the printed level-1 sheet, and additional bonuses, are marked in gold with a star. Some level-1 feats have no rules text in the tracker.
- **Average party level**: the hero assignments tab, scenario setup and level-ups tab calculate the average level of all 12 heroes, rounded up, regardless of scenario assignments. They show the applicable monster HP tier and remind players to update the Treasure Deck when new levels become eligible.
- **Initiative order**: scenario Setup lists participating heroes and monster groups (including added monsters) by Initiative, then Dexterity. Entries equal on both are marked as ties for you to decide.
- **Changed stats at the table**: on Play, heroes whose Max HP, stats, attributes or bonuses differ from their level-1 sheet are outlined in gold, with the old and new values listed.
- **At the table**: switch freely between Setup, Play and Aftermath on the scenario screen. Play shows compact participating hero cards, objectives and one-tap slain tracking; hero stats and abilities, detailed rules, killer attribution and extra monsters can be expanded. HP can still be tracked on hero sheets. Aftermath contains the outcome, survival XP and rewards. Opening a hero from Play and returning restores the selected scenario section and scroll position for the current page session.
- **Shared sessions**: start a session from Play. Up to two players can join over the internet using a four-digit code, each choosing one to four participating heroes for a read-only view of their stats, non-stat feats and equipment upgrades. These are a snapshot taken when hosting starts, not live updates. End the session from Play; completing its scenario or closing or reloading the host tab also closes it. Players who have started can keep viewing their selected heroes until they leave.
- **High contrast**: use the Menu button to switch between standard and high contrast. The preference is saved on this device.
- **Feedback**: use the buttons at the top of the page to report a bug or request a change. The form opens a prefilled GitHub issue in a new tab; review and submit it there using a GitHub account. Issues are public, so do not include private information.
- **Strategic adjustments**: enter starting resources and choose whether to start a building or skip construction on the Strategic resources tab during base management, then check off the decision in the turn steps. Start at most one building per turn. Supplies are deducted immediately; the Stockade completes immediately and other buildings complete when the next turn starts. Checking the construction-completion task applies completed buildings' benefits and upkeep once; unchecking reverses the actual adjustments. A Stockade built after that task takes effect next turn. Set affected resource totals first, including any other ongoing gold income entered manually. Building gold income is applied before upkeep; gold cannot fall below zero and buildings are not lost when upkeep exceeds available gold. A construction-completion task already checked before this automation is assumed to have been handled manually for that turn. Undo construction during the same turn to refund supplies and free the construction slot, or undo a decision to skip; destroy completed buildings without a refund so they can be rebuilt. Existing building notes are not imported into the construction tracker. Apply event and idle resource effects manually. Resolving the previous turn's archetype idle tasks adds 30 XP per hero; resolving the current turn adds 50 XP to crisis responders and updates hero states. Level-ups remain manual. Previously recorded idle tasks are assumed to have already received XP, and in-progress older turns ask whether crisis XP and hero states were already updated. Automatic resolution locks earlier steps to prevent duplicate rewards. Finishing a turn deducts 2 morale and 1 from the reinforcement clock once; a zero value displays a loss warning. Record inventory and other camp details in the camp notes.
- **Level & XP**: set the level directly using the 1–10 level circles, or track XP. The app tells you when you have enough XP to level up (100 XP per level).
- **HP tracker**: damage and heal buttons. Max HP includes the HP gained at levels 3, 5, 7 and 9.
- **Stats**: every derived stat is shown with its full breakdown  on the sheet (Starting + modifiers). Feat, stat boost and equipment bonuses are added automatically, and you can add your own modifiers.
- **Feats**: level-1 feats are pre-selected. Class feats (levels 2/4/6/8) and general feats (levels 3/7) are chosen with their rules text shown. Choices above the hero's current level are locked.
- **Stat boosts**: boost points at levels 5 and 9, plus Gifted for Kar Bjornson. Each hero can boost an attribute only once, including with Gifted; existing duplicate selections are flagged for correction. A boost raises the attribute by 1, and the attribute's modifier on every stat it feeds goes up with it (for example *Constitution +2* becomes *+3*). A higher HP Gained counts for every odd level already reached. Attributes feed these stats:
  - Constitution → HP, Fortitude and HP gained
  - Perception → Accuracy and Finesse
  - Resolve → Metaphysics and Denial
  - Dexterity → Evasion
  - Intelligence → Will and Class Skills
- **Equipment upgrades**: tick upgrades as you buy them. Bonuses such as *Swift (Initiative +1)* or *Fortified (DR +1)* are applied automatically.
- **Notes**: a notes field for each hero.
- **Scenario bonuses**: newly recorded victories in Secure Smuggler's Bay, Revive the Grove and Freed from Bondage! add their respective +2 gold, +1 supplies and +1 morale per campaign turn. Tracked bonuses appear under Strategic resources and are applied with building effects during base management, starting the next turn. Gold income is included before building upkeep. Previously recorded victories are not automatically added, and past totals are not recalculated.
- **Saving**: progress is saved in the browser's `localStorage`. Export a campaign, including its strategic board and history, to a JSON file and import it on another device or browser. Older exports without a strategic board can still be imported. Progress saved by the earlier single-campaign version is moved into a campaign called "My campaign".

## Files

| File | Purpose |
| --- | --- |
| `index.html`, `styles.css`, `app.js` | The app |
| `rules-reference.js` | Searchable game-rule reference |
| `official-rules.js` | Official rules lookup and fallback support |
| `rules-overview.pdf`, `rules-overview.html` | Printable two-page status effects and character actions reference |
| `icons/` | Game-rule icons used in the app and printable reference |
| `strategic-flow.js` | Strategic validation and automatic hero resolution |
| `scenario-flow.js` | Party and survival XP calculation and reversible hero awards |
| `heroes.json` | Hero data: printed level-1 totals, equipment, feat options |
| `sheet-data.json` | Stat breakdowns and feat rules text extracted from the hero sheet PDF |
| `tools/extract_sheet_data.py` | Regenerates `sheet-data.json` from `blood-throne-all-hero-sheets.pdf` |
| `scenarios.json`, `scenario-maps/` | Predefined scenario data and deployment diagrams |
| `tools/extract_scenarios.py` | Regenerates scenario data and diagrams from the three scenario sheet PDFs |

Official rule codes such as `#ExplosionDice` are rendered as inline symbols. Sword and shield results show their number of symbols, including the red two-sword result; unknown codes retain their text.

The source hero and scenario PDFs are not included in the repository (see `.gitignore`).
To update the overview PDF, open `rules-overview.html` in a browser and print to PDF on A4 paper with browser headers and footers disabled.

## Running locally

The app loads JSON with `fetch`, so it has to be served over HTTP rather than opened as a file:

```sh
python -m http.server 8000
```

Then open <http://localhost:8000>.

### Sharing a Play session

Select the scenario party, open Play, and choose **Host session**. Players open the app on their own devices, select **Join a session** on the start screen, and enter the four-digit code. Each player selects one to four heroes before starting; selections cannot be changed during that session. Their cards show stats and expandable abilities and upgrades, excluding class abilities. The host can end it from Play; completing the scenario or closing or reloading the host tab also ends it. Players who have started retain their selected hero snapshot in their browser tab, even after the session ends or the page is reloaded, until they select **Leave session** or close the tab. To refresh the shared snapshot, end the session and start another.

Sessions use PeerJS's public signaling service and a PeerJS library loaded from jsDelivr. The browsers exchange hero details using encrypted WebRTC connections, which may use public relay servers when a direct connection is unavailable. These services receive connection metadata such as IP addresses. A four-digit code is not strong authentication: anyone who guesses it may view the shared hero details. Internet access is required, and some networks may block connections.

## Testing

Run the tests with Node.js:

```sh
node --test
```

## Regenerating sheet data

With the hero sheet PDF placed next to `heroes.json`:

```sh
pip install pypdf
python tools/extract_sheet_data.py
```

To regenerate the scenario catalogue and diagrams, place all three scenario sheet PDFs in the repository root and run:

```sh
pip install pymupdf
python tools/extract_scenarios.py
```

## Deploying

The site is served by GitHub Pages from the root of the `main` branch. When changing a script or stylesheet, increment its version query in the HTML that loads it so browsers fetch the updated asset.
