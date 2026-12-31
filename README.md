# Orbital Orchard

**One button. One sprout. Twenty-five worlds of blooming stars.** Hold to dive,
release to drift — gather sun-seeds, bloom every flower, and bring the lost
sprouts home.

Orbital Orchard is an original one-button browser game built for the
[Starfield Labs Ultimate AI Game Hackathon](docs/SUBMISSION-CHECKLIST.md).
It is not affiliated with any other game or studio, and contains no third-party
assets: all art and sound are generated in code.

## Play

**Live demo: https://orbital-orchard.pages.dev** — free, no install, no
account needed.

Or open `index.html` in any modern browser — no build step, no install.
Touch, mouse, spacebar, and gamepad are supported.

**How to play:** hold to dive toward the planet, release to drift back out.
Collect sun-seeds to bloom flowers, graze rocks for combo points, and finish
each world before your hull hearts run out.

## Features

- **25 worlds across 5 seasons**, each with its own mechanic (gravity wells,
  thorn gates, comet showers, twin-moon tides, solar wind, mirror blooms,
  echo seeds, prism twins, time petals, aurora ribbons, frost blooms,
  gravity-flip petals) and a multi-phase Gardener boss finale per season
- **Bloom+, Bloom++, Bloom+++** remix tiers pairing mechanics across seasons,
  with separate stars, bests, and ghosts
- **Modes:** guided tutorial, Daily Orchard (date-seeded), Orchard Festival
  (weekly 5-stage run), Endless Bloom, Boss Rush variants, 18 Mastery Trials,
  two-sprout same-device co-op, remix mutators, challenge codes
- **On-device AI:** an AI Gardener that adapts difficulty transparently
  (it tells you what it noticed and changed) and Pip, an AI companion sprout —
  both run locally, no cloud calls
- **Create:** Orchard Creator with a fairness validator, shareable creation and
  pack codes, downloadable Bloom Postcards, Photo Mode
- **Remember:** up to 4 local profiles plus a no-save Guest, Bloom Journal,
  contracts, Almanac, Replay Theater, Stats Grove, Storybook, Sound Garden
  music mixer, Save Vault backup export/import
- **Accounts & public scoreboard (optional):** username + password only, no
  email; opt-in Daily / Festival / Endless / Boss Rush boards. See
  [PRIVACY.md](PRIVACY.md)
- **Accessibility & language:** English/Español, reduced motion, larger text,
  colorblind-safe shapes, remappable controls, performance mode, assist options
- **Standout presentation (passes 1–8, author-passed Dec 31, 2026):**
  layered parallax nebula and bloom juice; reactive synthesized audio and
  boss entrance/phase/defeat setpieces; visible on-device AI (Gardener
  noticed→changed→why cards, Pip aim/intent telegraphs, post-run AI report);
  adaptive quality scaler with live FPS readout and Daily/Festival/scoreboard
  ceremonies; a living orchard clock/weather, Grove dressing room, and
  completion constellation; Endless biome evolution, Boss Rush brackets,
  challenge ladder, and speedrun splits; offline/save-recovery hardening with
  keyboard/gamepad navigation; and one unified art direction (five season
  color tokens, bloom intro, About/credits with AI disclosure)

## Run locally

```sh
# any static server, or just open the file
python3 -m http.server 8000
# then visit http://localhost:8000
```

Local profiles and progress save in the browser. The game makes no network
requests except to the optional scoreboard API below.

## Backend (optional accounts + scoreboard)

The public scoreboard runs on a small Cloudflare Worker + D1 database
(free tier). Source and deploy steps are in [`backend/`](backend/README.md).
The game points at the live API via `window.ORBITAL_ORCHARD_SYNC_ENDPOINT` near the top of
`index.html`; clear that value to run fully local ("on this device" boards).

## Accounts & privacy

Accounts are optional and never gate play. Username + password only — no
email, no personal data. Passwords are hashed server-side; your display name
appears publicly only if you opt in to the scoreboard. Scores are
honor-system with sanity caps. Full summary: [PRIVACY.md](PRIVACY.md).

## AI tools disclosure

This game was developed with AI assistance, as the hackathon requires
disclosing:

- **Muse (Muse Spark, by Meta)** — development assistant used throughout
  design, implementation, and testing of the game and backend.
- In-game AI (the Gardener and Pip) runs entirely on-device in the browser;
  no external AI API is called during play.

> ⚠️ **Jason — confirm before publishing:** add here any other AI tools you
> personally used on this game, or delete this note if the list above is
> complete.

## Hackathon

Built new for the Starfield Labs Ultimate AI Game Hackathon
(deadline January 31, 2027, 23:59 CET). Submission status and remaining
steps: [docs/SUBMISSION-CHECKLIST.md](docs/SUBMISSION-CHECKLIST.md).

## License

All rights reserved — chosen by the author Dec 31, 2026. See [LICENSE](LICENSE) and [LICENSE-CHOICE.md](LICENSE-CHOICE.md). All
rights are reserved by default.
