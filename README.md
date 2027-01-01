<p align="center">
  <img src="images/icon.png" width="112" alt="Plat Index icon">
</p>

<h1 align="center">Plat Index</h1>

<p align="center">
  A free, vibe-coded desktop app for Warframe players on Windows and Linux.<br>
  Live world state, warframe.market prices, relic rewards priced in the game, and an inventory list read from your own screen.
</p>

<p align="center">
  <a href="https://github.com/UndeadCheesecake/plat-index/releases/latest"><b>Download the newest version</b></a> ·
  <a href="#install">Install</a> ·
  <a href="#what-it-does">What it does</a> ·
  <a href="#privacy-and-safety">Privacy and safety</a> ·
  <a href="#questions-and-problems">Help</a>
</p>

![The World page: cycle timers, favorite fissures, arbitrations, alerts and the sortie](images/world.jpg)

## What it does

### Relic rewards, priced while you choose

When the relic reward screen opens, a strip under the cards shows what each reward sells for on
warframe.market and how many ducats it is worth. Blue marks the most plat, gold the most ducats. The Relics
tab adds up what the whole mission gave you, round by round in endless missions.

![The relic reward screen with a price strip under each card](images/relic-rewards.jpg)

### Your inventory, with prices

Press **Scan now**, scroll through your inventory screens in the game, and the app builds a list of what you
own: Prime parts, mods, arcanes, relics, resources and more. Sort it by plat, ducats or ducats per plat to see
what to sell and what to keep for Baro. Outside a scan, prices show on the tiles in the game too.

![The Inventory tab with amounts, ducats and plat](images/inventory.jpg)

![Prices on relics in the game's inventory](images/in-game-prices.jpg)

If you sign in to warframe.market, you can also list items, edit and hide your orders, see who undercuts you,
and set your status. Nothing is posted or changed unless you press a button.

### Plat Farm

What farmable things sell for right now: Eidolon, Zariman and Sanctum Anatomica arcanes, Galvanized and
Archon mods, Baro's stock, Spy and Sabotage rewards per run, syndicate offerings per 1,000 standing, and Varzia's relics
per Aya. You can add a list of your own.

![The Plat Farm tab](images/plat-farm.jpg)

### Chase

Pick a Warframe, weapon, mod, arcane or syndicate you are working on. The app shows which parts and materials
you have, which you still need, and where to get them.

![The Chase tab, showing the parts and materials for Baruuk](images/chase.jpg)

### And the rest

| Tab | What's in it |
|---|---|
| **World** | Cycle timers, sortie, arbitration, alerts, events, Archon Hunt, Nightwave, void fissures, invasions, bounties, Archimedea, and Baro's full stock while he is here |
| **Tracker** | Daily and weekly checklists that clear themselves at reset: sortie, Archon Hunt, Netracells, Iron Wake, Steel Path honors and more, plus entries of your own |
| **Archon Shards** | Every weekly shard source, with ticks and a counter |
| **1999 Calendar** | The whole season, day by day |
| **Quests** | Every quest in story order, in chronological order or as a quick list, with the story of later quests hidden until you turn on Spoilers |
| **Circuit** | This week's Warframes and Incarnon weapons, and the weeks ahead |
| **Timed Vendors** | What Baro, Darvo, Teshin, Varzia and Natahgasa sell right now, and what Acrithis can offer, with countdowns. Click an item to mark it bought; the mark clears when the stock changes |

**Alarms:** get a desktop notification when a favorite fissure, arbitration or reward shows up, or when a cycle
changes, such as night falling on the Plains.

**Make it yours:** drag cards around, turn a card into a tab or a tab into a card, and pick a background.
Item names link to the [Warframe wiki](https://wiki.warframe.com/).

## Install

Get the files from the **[newest release](https://github.com/UndeadCheesecake/plat-index/releases/latest)**. You need a 64-bit PC.

### Windows

1. Download the file ending in `windows_x64.zip` and unpack it.
2. Run the installer inside.
3. Windows may warn about an unknown publisher, because the installer has no paid certificate. Choose
   **More info**, then **Run anyway**.

### Linux

1. Download the `.AppImage`.
2. Allow it to run as a program: right-click it and look under Properties, or use
   `chmod +x PlatIndex_*.AppImage`.
3. Open it. It adds itself to your app menu.

### Updates

The app looks for a new version when it starts and every six hours. When there is one, an **Update** button
shows at the top, and nothing is installed until you click it. Every update is signed, and the app refuses one
that isn't. You can turn the check off in Settings.

`latest.json` on each release is the list the app reads for this. You don't need to download it.

## First steps

1. **Set Warframe to Borderless.** The in-game prices can't show over exclusive fullscreen.
2. **Pick your favorites.** Open Settings (the gear) and choose the missions, relic tiers and rewards you want
   to hear about.
3. **Scan your inventory.** Open the Inventory tab, press **Scan now**, and in the game go to Escape, Inventory,
   Sell. Scroll through the pages, let each one stand still for a moment, then press **Stop scan**.
4. **Open a relic.** The price strip shows up by itself.

On a Linux desktop that uses Wayland, the in-game prices need **Run through XWayland**. The Relics tab offers to
turn it on.

## Privacy and safety

**What it reads**

- pictures of the Warframe window, and Steam screenshots
- Warframe's own log file, `EE.log`
- on Linux, a screenshot of the monitor when the window itself can't be copied, deleted after reading

**What it never does**

- read the game's memory or network traffic
- change the game's files
- send clicks or key presses to the game

The text is read on your own computer, and the pictures are not sent anywhere. The app keeps small pictures of
inventory tiles it couldn't read, so a miss can be looked into. Settings can turn that off or delete them.

The screen readers are on at first. You can switch off **Watch** in the Relics and Inventory tabs, and the rest of
the app works without them.

**warframe.market sign-in** is optional. It happens on the site's own page, so the app never sees your password.
The site has no sign-in for outside apps yet, so the app uses the session from that page and keeps it in your
system's keychain. Prices are fetched slowly on purpose, to stay under the site's request limit.

> [!IMPORTANT]
> **Use it at your own risk.** Digital Extremes doesn't approve outside tools for Warframe and says that
> [anyone who uses one does so at their own risk](https://support.warframe.com/hc/en-us/articles/360030014351-Third-Party-Software-and-You).
> The only sure way to avoid trouble over outside software is not to use any.

## Questions and problems

<details>
<summary><b>The prices don't show in the game</b></summary>

Check that Warframe runs in Borderless mode, and that **In-game overlay** (Relics tab) or **In-game prices**
(Inventory tab) is ticked. On Wayland, turn on **Run through XWayland** in Settings.
</details>

<details>
<summary><b>An item was missed, or an amount is wrong</b></summary>

Go through that page of your inventory again and let it stand still for a moment. Reading a page again replaces
its amounts. You can also type an amount yourself, or add an item by name.
</details>

<details>
<summary><b>I don't hear or see notifications</b></summary>

Windows hides notifications while a game runs full screen. Turn on the sound under Settings, Notifications, and use
**Send a test** to check.
</details>

<details>
<summary><b>The window is grey or blank on Linux</b></summary>

Open Settings, Rendering, and pick **NVIDIA compatibility** if you have an NVIDIA card, or **Software rendering**.
Then restart the app. If it won't open at all, delete `~/.config/app.worldscope.desktop/render-mode` to go back to the
default.
</details>

<details>
<summary><b>Does it work on Mac or console?</b></summary>

There is no Mac version. On console the world state, tracker and quests are still useful on a PC beside you, but
the app can't read your screen, and its prices are for PC.
</details>

Something else? [Open an issue](https://github.com/UndeadCheesecake/plat-index/issues) and say which version you have (it's at the bottom of every page).
**Settings, Diagnostics, Save diagnostic report** makes a file you can attach. Issues are public, so read the
report through first.

## Where the data comes from

- **World state:** Digital Extremes' public feed, with [WFCD](https://github.com/WFCD)'s warframestat.us as the backup
- **Prices:** [warframe.market](https://warframe.market/), and WFCD for daily averages
- **Arbitrations, the Circuit and some bounties:** [browse.wf](https://browse.wf/), with arbitration ranks from arbi.guide
- **Pictures and some vendor stock:** Digital Extremes, WFCD, browse.wf and the
  [Warframe wiki](https://wiki.warframe.com/)

Thank you to everyone who keeps these running. [CREDITS.md](CREDITS.md) names them all, and
[THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt), which comes with the app, has their licenses.

## Source code

Everything the app is made of is in this repository: the window in `src` (TypeScript and React), the part that
reads the screen and fetches the data in `src-tauri` (Rust, with [Tauri](https://tauri.app/)).
[docs/development.md](docs/development.md) says how it works and how to build it, and
[CHANGELOG.md](CHANGELOG.md) what changed in each version.

## Legal

Plat Index is an unofficial, non-commercial fan project. Digital Extremes doesn't make, endorse or approve it.
Warframe, its names and its pictures belong to Digital Extremes Ltd. The app isn't connected to warframe.market
either.

Plat Index's own code is under the [GNU General Public License, version 3](LICENSE): you may use, read, change
and share it, and what you share must stay open under the same license. That doesn't cover Warframe's names,
texts and artwork, or the data and models from others; [CREDITS.md](CREDITS.md) says what belongs to whom.

The prices in the pictures above are examples and change all the time.
