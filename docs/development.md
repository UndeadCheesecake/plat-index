# How Plat Index works, and how to build it

What the app does for a player is in the [README](../README.md). This page is for reading or changing the code.

A small desktop app that shows Warframe's live world state: cycle timers, events, activities
(sortie, arbitration, Steel Path honors, Baro Ki'Teer, alerts), weekly missions (Archon Hunt,
the Circuit), void fissures (normal, Steel Path, Void Storms), invasions, bounties, Nightwave
and Deep Archimedea. It is meant to run beside TennoScope.

- **Tracker:** a daily and weekly checklist (sortie, Nightwave acts, Archon Hunt, the Circuit and
  chores like Netracells or Kahl's Garrison), plus your own entries,
  typed in under each list. Most cards have a tick box too. Ticks clear themselves at the daily (00:00 UTC) or weekly (Monday 00:00 UTC) reset, or when the item expires.
- **Archon Shards:** every weekly source (Archon Hunt, Bird 3, Netracells, Deep and Temporal
  Archimedea, the Descendia, the Icebind, 1999 Calendar prizes) with ticks and a counter.
- **1999 Calendar:** the whole season, day by day: To Do challenges, Big Prize and Override
  choices, and birthdays.
- **Favorites:** pick mission types, relic tiers, fissure kinds, factions and reward words in
  Settings. Matching fissures, arbitrations, alerts and invasions are starred, listed under
  Favorites, and announced with a desktop notification when they appear.
- **Quests:** your current quest as a big card on top, then every quest in one of three views:
  the story arcs from Warframe's official quest guide, a chronological timeline (with boss fights
  and Nightwave series where they fit), or a quick spoiler-free list of what each quest needs and
  gives. A "No spoilers" switch hides the summaries. Each card has a tick box and a link to the
  quest's page on the Warframe wiki for the full lore.
- **Cycle alarms:** pick cycle changes in Settings (Earth turns night, Vallis turns warm, a Duviri
  mood...) and get a desktop notification when they happen, or a few minutes before.
- **Pinned cards:** click the star on Sortie, Arbitration, Steel Path honors, Archon Hunt or The
  Circuit to show it under Favorites instead of its usual place.
- **Baro Ki'Teer:** a big card with his whole stock while he is at a relay; hidden while he is away.
- **Circuit:** this week's Normal (Warframe) and Steel Path (Incarnon Genesis) rewards and every week
  ahead, with timers. The week-by-week schedule follows browse.wf (MIT).
- **Timed Vendors:** Baro Ki'Teer, Darvo's daily deal, Teshin's Steel Path Honors (with the coming weeks), everything
  Acrithis can offer, Natahgasa's weekly shop and Varzia's Prime Resurgence, each with a countdown. Clicking an item
  marks it bought until that stock changes.

- **Plat Farm:** what farmable items sell for on warframe.market (PC): Eidolon arcanes (with a
  Tri-cap toggle for the expected plat of a tri-cap, from DE's drop tables via
  `scripts/farm-drops.py`), Zariman and Sanctum Anatomica arcanes, Galvanized mods from Arbitration
  Honors, Archon mods, Baro's stock while he is here, and a list of your own. Each row shows the cheapest online seller (every total on the tab uses it),
  the middle of the five cheapest and the best buyer. Prices are fetched by the app's backend at most 2.5 requests a second
  (warframe.market allows 3), with a descriptive User-Agent, cached on disk for three hours, and the app
  backs off when the site answers 429. The item list is cached for a day.
  Opening the tab shows the saved prices at once, however old, and only fetches what is older than
  three hours: every price first, then the sales counts, so a first visit fills in about twice as fast.
  Lists scroll after five items. Items that sold fewer than five times in the last 24 hours (from
  warframe.market's sales history, fetched at most every 12 hours) are hidden unless Slow sellers is ticked.
  Below the farms, Spy/Sabotage Missions lists the mods and relics of every Spy reward table (Tier 1 to 3, Kuva
  Fortress, Lua, Fornax and the four Railjack Proximas) with plat per run and a Big Hit Run, and the same
  for the Sabotage missions Naeglar, Cervantes, Marduk, Stribog and Galilea (regenerate with
  `scripts/sabotage-rewards.py`). A run whose Big Hit Run is under 15 p at current prices has no card.
  Then Syndicates (pick which ones; only picked syndicates are priced) lists each syndicate's tradable
  offerings by plat per 1,000 standing; Arcanes and Vosfor ranks Loid's nine Arcane Collections by the
  average plat in one and marks the arcanes worth more dissolved into Vosfor than sold; Aya ranks
  Varzia's relics by plat per Aya. Offerings, Vosfor values and collection odds come bundled from DE's
  public export (regenerate with `scripts/plat-sources.py`).

- **Inventory:** builds a list of what you own by reading the game's inventory screens while you
  scroll them: Inventory > Sell from the Escape menu (Prime parts, Mods, Arcanes, Relics), and Void
  Relics > Refinement and Arcanes in the Orbiter. The game window is copied through X11 a little
  more than once a second, first only its title, so nothing is read during play; a grid is read
  once it stops moving (`src-tauri/src/inventory_ocr.rs`, the same bundled OCR as the Relics tab),
  and each tile sets that item's amount in `inventory.json` in the app's data folder. Steam F12
  screenshots and Scan now work too. The table sorts by name, amount, ducats, plat, total plat and
  ducats per plat, and copies or imports CSV. Labels with each tile's price sit over the tiles in the
  game (click-through, hidden while the grid moves). Only pictures are read: Warframe keeps the
  inventory on DE's servers, and the app never reads the game's memory, files or traffic.

Live data comes from Digital Extremes' own world state (`https://api.warframe.com/cdn/worldState.php`),
read every 2 minutes (every 10 while the window is hidden) by `src/deWorldstate.ts`. The community API at
`https://api.warframestat.us/pc/` (WFCD) is the backup: it is asked only when the game's feed can't be
reached or lacks a section, because its copy can be more than an hour old. Of the two, the newest is
shown. The last good copies are kept in the app's cache folder, so the window still shows something
when you are offline.

The game sends codes and paths only. Item names are in `src/data/storeNames.json`, built by
`scripts/store-names.py`; missions, challenges, bosses, bounty rewards and other texts are in
`src/data/gameNames.json`, built by `scripts/game-names.py`. Run both again after a game update, in that
order. Teshin's weekly honor is in neither feed: it is a fixed eight-week loop worked out from the date.

Arbitrations come from browse.wf's hourly schedule (`https://browse.wf/arbys.txt`), because the
game's feed doesn't carry them and the community API's is often down. Node names for it are bundled from WFCD's
warframe-worldstate-data (MIT, see `src/data/solNodes.LICENSE`).

Natahgasa's weekly stock comes from her page on the Warframe wiki (`https://wiki.warframe.com/w/Natahgasa`,
CC BY-NC-SA 3.0), written down there by players: no public feed carries it.

The World page has two columns of cards. Drag a card by the dots left of its title to move it,
click the arrow to fold it. Drag a card onto the tab bar to give it its own tab, or drag a tab
down onto the page to show it there. The order is saved; Settings has a reset.

Item, shard and quest pictures come from WFCD's image CDN (`cdn.warframestat.us`, from
warframe-items, MIT), with the Warframe wiki (`wiki.warframe.com`) as a fallback. Click a reward,
an underlined name or a small arrow to open its wiki page. Warframe and its names and pictures belong to Digital Extremes.

Earth, the Plains of Eidolon and the Cambion Drift share one clock (Earth has followed the Plains
since Update 38.5), anchored on the Ostron bounty reset. Bird 3's weekly shard colour is worked out
from its Azure, Amber, Crimson rotation.

Not affiliated with Digital Extremes, TennoScope or Tenno Tracker.

Licenses of the software and data inside the app: [THIRD_PARTY_NOTICES.txt](../THIRD_PARTY_NOTICES.txt),
built by `scripts/third-party-notices.py`. Run it again after changing dependencies or before a release.

## Build

Needs Rust, Node 22 with pnpm, and the Tauri 2 system libraries
(https://v2.tauri.app/start/prerequisites/). The Linux AppImage bundles GStreamer plugins for the
alert chime, so the build machine also needs `patchelf` and the plugins themselves
(`gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-pulseaudio` on Ubuntu).

Linux notes: [linux-troubleshooting.md](linux-troubleshooting.md) (rendering modes, logs, grey window).

```bash
pnpm install
pnpm tauri dev                      # run with hot reload
pnpm tauri build --bundles appimage # Linux AppImage
pnpm tauri build --bundles nsis     # Windows installer (build on Windows)
pnpm test                           # unit tests
```

Releases, signing and the app's own updates: [releasing.md](releasing.md).
