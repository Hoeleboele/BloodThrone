# Blood Throne Hero Tracker

A mobile-friendly web app for tracking Blood Throne campaigns, heroes, scenarios, and strategic resources. It works as a digital companion to the paper campaign materials and needs no build step.

## Features

- **Campaign management** - Create, rename, export, import, and delete campaigns with independent progress.
- **Hero tracking** - Manage all 12 heroes' levels, XP, HP, feats, equipment, stat boosts, and notes.
- **Strategic board** - Track resources, buildings, events, party assignments, turns, objectives, and campaign history.
- **Scenario tracking** - Record outcomes, surviving turns, monster kills, objectives, party XP, and rewards.
- **Level-up guidance** - Highlight heroes needing feat or stat choices and guide them through available upgrades.
- **Automatic calculations** - Apply scenario XP, shared rewards, building benefits, and strategic adjustments.
- **Rules reference** - Search local and official rules, with links from hero abilities and scenario actions.
- **Printable overview** - Use a two-page PDF covering status effects, common actions, and game icons.
- **Undo** - Revert campaign changes to XP, HP, resources, construction, rewards, and scenario awards.
- **Local saving** - Store campaigns in the browser and export them as JSON for backup or transfer.
- **Shared sessions** - Host or join read-only scenario sessions with up to two players over PeerJS/WebRTC.
- **Mobile support** - Navigate campaign tabs with arrows or swipes and use the app in high-contrast mode.

## Running locally

The app loads JSON with `fetch`, so serve it over HTTP:

```sh
python -m http.server 8000
```

Then open <http://localhost:8000>.

## Testing

```sh
node --test
```

## Deployment

GitHub Pages serves the app from the repository root on the `main` branch. When changing an app script or stylesheet, update its version query in `index.html` so browsers load the updated asset.
