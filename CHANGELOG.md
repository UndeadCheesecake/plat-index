# Changelog

The version is written with a v wherever people read it (v0.9.15). The config files, `latest.json` and the
file names keep the plain number: the updater and the signing workflow look for that.

## v0.9.15

- Closing the window with X exits the whole program. Once the in-game price labels or the relic price strip had been shown, their hidden windows kept it running in the background, and opening the app again showed nothing until the old copy was ended by hand.
- Version numbers have a v in front: in Settings, the Update button and dialog, Glenn's notes, the footer, logs and reports.
- Favorites: in some window widths (about 1200 and 1600 pixels) the Steel Path tag ran into a long enemy name. The name now wraps onto a second line instead.
- Plat Farm: "Spy Missions" is now "Spy/Sabotage Missions", with new cards for the Sabotage missions Naeglar (Eris), Cervantes (Earth), Marduk and Stribog (Void) and Galilea (Jupiter): what each resource cache or the mission can give, plat per run and the Big Hit Run. A Spy or Sabotage run whose Big Hit Run is under 15 p at current prices has no card; a line below the cards names the hidden ones.

## 0.9.14

- The app updates itself from GitHub. It checks shortly after it starts and every six hours; when there is a newer version, an Update button shows at the top with what's new, and nothing is downloaded or installed until it is clicked. Every update must be signed with the release key, or the app refuses it. Settings has a switch for the check and a Check now button.
  - The downloads are at https://github.com/UndeadCheesecake/plat-index; how to release is in docs/releasing.md.
- In a window too narrow for every tab, the tabs wrap onto a second line; Refresh and Settings used to end up past the right edge.
- A new text reader for every screen the app reads (Inventory, Sell, Mods, Arcanes, Arsenal, Relics, relic rewards, Foundry, Syndicates): PaddleOCR's English model reads the letters now, ocrs still finds where they are. On the test pictures it names the cards the old one couldn't (Thumper, Lightning Rod), reads amounts in full on a 1080p screen where the old one lost the first digit of many ("22" for 221), and takes about a third less time.
- Inventory scanner: a picture of each tile it can't read is saved on this computer, so a miss can be looked into. Only the tile is saved, not the screen, the newest 100 are kept, and nothing is sent anywhere. Settings, Pictures of unread tiles: a switch to turn it off, a button for the folder and one to delete them.
- Logs and the diagnostic report hide the home folder on Windows too, so they no longer show the Windows account name. Lines already in an old log keep it until that log is replaced.
- The app comes with THIRD_PARTY_NOTICES.txt: the licenses of the libraries, data and models inside it.
- Inventory scanner, after new pictures of 26 December (both now test pictures):
  - Arsenal: a rank "[30]" read as "1301", both brackets taken for 1s, counts as a rank, so Kompressa Prime and Kuva Ghoulsaw are no longer missed. A Kuva weapon whose name takes three lines (the Lich's name, "Kuva Ghoulsaw", then "[30]") is read whole: the rank's line was compared with the two lines above it together, judged too short to belong, and left out.
  - Akjagara Prime Blueprint reads right from the new Sell screen picture, as do the tiles around it; it had no tick in the game.
- Relic rewards: the price strip goes away about a second after the reward screen does. While the strip is up, the app checks the game's picture every half second and hides the strip once the reward names are gone from two looks in a row. Before, it waited for EE.log's "screen shut down" line, which the game writes late, so the strip lingered over the next screen. When the game's window can't be copied (the screen was read from a Spectacle or grim screenshot), it still waits for EE.log or the 40-second limit.

## 0.9.13

- Live data comes straight from the game's own world state now, not only fissures and Baro: alerts, events, invasions, Sortie, Archon Hunt, bounties, syndicate missions, Nightwave, Darvo, Varzia, the Circuit, construction progress, the 1999 calendar, Archimedea and the Zariman's side. The community feed (WFCD) is the backup: it is asked only when the game's can't be reached or lacks a section, and the newest of the two copies is shown.
  - Ids are the same on both feeds, so ticks and marks carry over.
  - Varzia's items have their real names everywhere, and her relics show their price in Aya again.
  - Bounty reward lists come with the app, so they no longer wait for the community server.
  - Archimedea shows its deviation and risks again, normal and Elite.
- Baro Ki'Teer: his visit and stock come straight from the game's world state, so they show within minutes of him landing. The WFCD list the app used can be more than an hour old: on 25 December it still had him with an empty stock after he arrived ("His stock isn't listed yet"). WFCD stays as the fallback. The game gives item paths only, so names come from a table built from its Public Export.

## 0.9.12

- In-game labels: the Void Relics screen's "avg open" labels no longer come back over an Arsenal picker (a syandana picker, now a test picture). When a screen stood still, the labels shown last were put back, even when they were another screen's; now only the labels of the page on screen come back, and a picker has none.
- Tracker: a box under the daily and the weekly list adds your own entries. They tick off and clear at the reset like the others, stay after a restart, and the × takes one off the list.
- Tracker: "Iron Wake Riven" is now "Iron Wake wares". Its tick and its switch in Settings carry over.
- Timed Vendors: Natahgasa's weekly shop at the Tau relay, with this week's offers, what each costs, a countdown to the Monday reset and marks for what you bought. No public feed has her stock, so it comes from her page on the Warframe wiki, where players write it down after each reset; until they have, the card says so. The page is read once a day at most when this week's list is there, every 2 hours when it isn't, and only while her card is on screen.
- Fissures come straight from the game again. Its world state moved from content.warframe.com to api.warframe.com and the old address answers 404, so the app had been using the WFCD list, which can lag.

## 0.9.11

- warframe.market listings: a Sold button next to Edit takes one off the listing (one trade for a bundle) and ends it at the last one. An Earnings field shows the platinum earned from sales marked with Sold or Traded, kept on this computer per account, with a reset.

- Wiki links in every tab: names of items, parts, materials, quests, planets, missions, factions, bosses and vendors open their page on the Warframe wiki, in your own browser. The app loads nothing from the wiki for it.
  - An underlined name opens the wiki. Where a click already did something (open warframe.market, mark bought), it still does, and a small arrow beside the name opens the wiki: Plat Farm, Relics, Inventory and Timed Vendors.
  - Which page a name opens comes from src/data/wikiPages.json, built by scripts/wiki-pages.py from the list of page titles the wiki publishes for scripts. Names with no page of their own (most glyphs, sigils and scenes) are plain text; reward chips and Baro's tiles used to open an empty page for those.

- Inventory scanner, after new screenshots of 23 December (all now test pictures):
  - The Mods screen (Inventory > Mods) is read: each card's name, one line or two ("Calculated Redirection"), and its copies from the number at its top left, which is in the card's bronze, silver or gold, not white. The list scrolls sideways: the cards are found from where the names stand, and the scroll bar along the bottom is watched. Cards cut off at either edge, and cards with a portrait and no name, are left out. A page reads in about 1.6 s here.
  - Kuva weapons in the Arsenal are read ("Vorn Takk Kuva Hek [30]" is Kuva Hek). The picker was cut into three fixed columns, which sliced through tiles when it shows six across; it is now cut only where a clear gap runs down the grid, and of the ends of a name that match, the longest wins (Kuva Hek, not Hek). A rank read "30l" or "30" still counts, so Baruuk Prime and Equinox Prime are no longer missed.
  - Arsenal ticks sit at the same place on every tile: the tile size comes from how far apart the names stand, not from each name's width, and one tile place gets one tick.
  - Refined relics are their own entries: "Meso K9 Relic [Exceptional]" had the refinement counted against its name and matched nothing. Exceptional, Flawless and Radiant are kept apart from intact, shown on the row, and priced at that refinement.

- Data sources: the Chase tab's recipes and resource locations come from Digital Extremes' Public Export now (warframe-public-export-plus on npm) instead of the Warframe wiki's data modules, which the wiki's robots.txt closes to scripts. The app and its build scripts no longer use any address the wiki's robots.txt disallows; item pictures from the wiki come only from its /images/ files (the Special:FilePath fallback is gone).
  - Better: Prime and Wraith parts carry their item's name in recipes ("Banshee Prime Neuroptics" was "Prime Neuroptics"), syndicate blueprints have their standing price, and fish say which open world they swim in.
  - Not in the export yet, so shorter for now: Railjack armaments and components can't be chased, and the newest items (Brysko, Kullervo Prime, Rauta Prime, Vitrica Prime) show their parts but not what each part is built from.

## 0.9.10

- Inventory scanner, after a 0.9.9 Resources page (now a test picture, all 18 tiles checked):
  - Blueprints on the Sell screen's Resources filter are read (Mutagen Mass, Voidrig Casing, Fieldron Blueprint). That page only tried resource names, so a blueprint there could never match. Each item keeps its own kind, so blueprints still land under Blueprints.
  - Batch blueprints are known: "Adramal Alloy X 20 Blueprint" is the Adramal Alloy Blueprint, even when its "Blueprint" line goes unread. They had been taken for the alloy itself.
  - Two icons in a tile's corner: the ticked circle is how many of the tile you have, the hammer figure is how many of the finished item you own. Fieldron Blueprint, ticked 26 over hammer 34, is 26 blueprints. A reusable blueprint shows only the hammer figure, and its number is no longer taken for its amount.
  - The in-game labels go the moment the screen changes. A page still being read or priced could put them back for seconds after the inventory closed.
  - Faster: a page now reads in 0.9 to 1.8 s on a 4-core test machine, where it took 2.2 to 5.9 s. The text on the grid is found once and kept apart by column (it used to be found seven times: the whole grid, then each column), bits of item pictures are skipped before reading, and a tile read letter for letter, or a name that could also start a longer one but with no line missing under it, gets no third look.
- Old names and the Kuva icon are gone:
  - The program is now `plat-index` (`plat-index.exe` on Windows), so the process list no longer shows "worldscope". The Windows installer removes the old `worldscope.exe` and points the Start menu shortcut at the new one.
  - The logo in the app's header and its page icon are the new Corpus credit ring, not the Kuva drop.
  - On Linux the launcher entry's icon has a new name, `plat-index`, with a 512 px size added. The old `app.worldscope.desktop` icon files are removed, so a desktop that had cached the Kuva picture under the old name loads the new one.
  - The log is `plat-index.log`.
  - The app's internal id stays `app.worldscope.desktop`. It names the folders settings, scans, the Chase list and saved prices live in, and the sign-in in the keychain, so all of them carry over unchanged.

## 0.9.9

- Inventory scanner, after new 0.9.8 screens (all now test pictures):
  - Frames and weapons with a one-word name are read (Dante, Brysko, Follie, Cyte-09, Nokko, Torid). The name list threw out every one-word name to get rid of bare part names, and took these with them. The rank after a built item's name ("Dante [30]", often read as "(30]" or "130") no longer counts against the match.
  - Big amounts read whole: Salvage 914,549 read 914 because the amount box was cut after three digits, the comma ended the number, and more than five digits was refused.
  - Arcanes no longer get two ticks each. Stray text high in a tile could set the page's rows half a row off, so a second, misplaced copy of every tile (with no amount) came out next to the right one.
  - The scroll bar's handle is watched: when it moves, the page is read again even if it looks like the one before. Rows of Void Relics look so alike that a scroll by a row passed for the page already read.
  - Arsenal pickers (choosing a Warframe or a weapon) are read: every tile there is one you own, built ("Saryn Prime [30]", "Grakk Obrin Kuva Bramma [40]" is Kuva Bramma). No price labels there, scan ticks only.

- After updating: scanning a page again replaces its amounts, so Salvage 914 is fixed by going through Resources once more. For a clean start, press Forget all… and scan everything again: names 0.9.8 misread aren't on any page, so a new scan never replaces them.
- Chase: weapons, Warframes and companions with no recipe can be added now (Kuva Sobek said "Nothing by that name"). That's about 230 more: Kuva weapons (from a Kuva Lich), Tenet weapons (a Sister of Parvos or Ergo Glast), Coda weapons (Technocyte Coda or Eleanor), Prisma weapons (Baro Ki'Teer), syndicate weapons like Vaykor Hek (with the syndicate and rank), Dex weapons, and market weapons like Braton.

## 0.9.8

- Inventory scanner, after new Sell > All screens (now test pictures, every tile checked):
  - Amounts: only free-standing white digits count. The edge of an item's picture or a background line next to the amount no longer adds a digit (Miter Chassis read ×21 for 2, Oberon Neuroptics ×66 for 6).
  - No more "not tradable" Prime blueprints: a misread "Blueprint" was dropped for free to match the built part ("Octavia Prime Chassis"). Dropping a real word now costs what it should, bare part names ("Chassis", "Barrel") are gone, and of two reads the one with the longer name wins. A part whose read has any piece of "Blueprint" in it ("Nyx Bi Systems") is the blueprint.
  - Nothing skipped: every page is read twice (whole and column by column, since a line could run on into the next tile), each tile keeps the better read, and an unclear tile is read a third time from its name alone, letters only.
  - Every part, blueprint and built item is known by its full name (scripts/scan-extra.py from WFCD: "Miter Barrel", "Odonata Harness Blueprint", "Gotva Prime"). Built items are listed under Built and can't be sold.
- Inventory tab: sub-tabs. It opens on Market (everything that can be sold on warframe.market), then All, then one per category (Warframes, Primary, Secondary, Melee, Companions, Archwing, Prime parts, Blueprints, Built, Resources, Mods, Arcanes, Relics, Other), empty ones dimmed. The open sub-tab is remembered. A built weapon, Warframe or companion (Gotva Prime, Prisma Grakata) shows "not tradable", with no price, Sell button or in-game price label.
- Chase: the Foundry is read too. While a Warframe, weapon or companion is on Chase and Watch is on, opening the Foundry (any tab) reads every card: which blueprints you own and how many, which parts are built, and how much of each material you have. F12 screenshots of the Foundry work too. The newest of the Foundry and the inventory scan counts.
- Chase, syndicates: reads the game's Profile, Syndicates screen, tab by tab. That screen shows no names, so each card is told apart by its emblem; the figures under it give rank and standing, ranks below zero too ("-11,488/-44,000" is rank -2, Enemy). Red figures are read twice from a sharper crop and kept only when both reads agree. The tab's "Daily Standing Cap, N Remaining" shows as what's left today. For now only the six faction syndicates' emblems are known, so other tabs with several cards say "not told apart yet". A syndicate on Chase shows the steps (Profile, Syndicates, then each icon under SYNDICATES) and which tabs were read and when. Rank and standing can be typed in below zero too.

## 0.9.7

- New Chase tab: add a Warframe, weapon, mod, arcane or syndicate you are farming for. An item shows each part as Built, Blueprint or Missing from your inventory scan, where to get what's missing (syndicate and rank, relics, with the relics you own, the Circuit week, drop places), and the materials still to farm with where they are found. A syndicate shows rank and standing, what's left to the next rank and days at the daily cap, bells on the bounties you want (Cetus, Fortuna and Necralisk boards too now), and the cycle alarms that matter there, like the Eidolon alarm for Plains night.
- Inventory scan: the Resources, Blueprints and Components pages of Inventory, Sell are read now too, for the Chase tab (names from the Warframe wiki's recipes, since warframe.market lists only tradable items).
- Syndicates screen: opening it in the game (with Watch on, or an F12 screenshot) reads each syndicate's rank and standing for the Chase tab. Not tried on the real screen yet; you can always type them in.
- Arcanes you don't own: the Arcanes screen lists all of them, dimmed and without rank diamonds. Tiles without the diamonds are skipped now.
- Wrong amounts after changing screens: a new screen fades in over the old one, and for a moment the new names stood over the old screen's amounts (Magus Cloud got Neo V13's x9). A screen is read only once it has stood for 1.5 seconds.
- Scan mode: no prices at all. The in-game labels are a green check mark (and the amount read) on every tile the scan has read, so you can see what's done. Relics that load while you page through Void Relics during a scan are no longer taken for the mission's relics and priced.
- Inventory: the table's rows line up again (the item cell was laid out as a flex box, not a table cell), rows redraw once a minute instead of every second, and a big inventory is drawn 40 rows at a time so the tab opens without freezing.
- warframe.market listings: an item you sell that no scan has seen in your inventory gets a red "Not seen in your inventory · scan again".
- Relic rewards, which card you took: your in-game name shows under the card you pick, and the app now reads it there (the name comes from EE.log's "Logged in" line, else your warframe.market sign-in). The frame round a card, which also follows the mouse, counts only while your name isn't seen.
- Endless missions: the whole mission stays in one summary. A mission-end line in EE.log no longer ends the mission at once; it ends after 90 seconds unless the next round shows up first (a relic loading for the next round, the relic choice, another reward screen). The newer reward screen's "Endless Bonus ... N Relics Opened" line is read too: 1 starts a new mission, more keeps adding to the same one even if it was closed. The relic choice between rounds ("No Relic") no longer shows as an unread reward.

## 0.9.6

- Inventory amounts: the thin grey lines on a tile's background were read as "|||" and counted as 111, 411 and so on. Only the white digits of an amount badge are read now, and a tile without enough white has no amount (one). After updating, press Forget all... and scan again to clear the wrong numbers.
- Arcanes: when every tile of an arcane is on the page, ranks it no longer shows (a misread, or one since ranked up or sold) are dropped.
- Inventory rows stay on one line: the price note is shorter ("5 sellers online · 5m ago"), with the full text on hover. Past 25 items the table scrolls on its own with its header kept in view, so the warframe.market listings below are close.
- Choosing a relic to open (the Void Relics screen): the label over each relic is what opening it gives on average (each reward's chance times its daily average price, intact; Forma counts as nothing), marked "avg open". Its own sale price still shows on Inventory, Sell, Relics. No price requests are made for these.
- Calmer on the network: the world state API and the game's fissure list are asked every 2 minutes instead of every minute, every 10 while the window is hidden, and after a failure the wait doubles up to 15 minutes. A price that was just asked for isn't asked again while the same items stay on screen (30 minutes before a missing price is tried again).
- Only one copy of the app runs: opening it again brings the running window to the front. Two copies asked every feed twice.

## 0.9.5

- New app and installer icon: the Corpus credit ring on a cut-corner panel.
- Your warframe.market status, under "warframe.market listings": a dot and "You are Online in game / Online / Invisible", with buttons to change it. The app sets it over warframe.market's WebSocket and keeps that one connection open while you are Online or Online in game (warframe.market shows you offline once it closes), opening it again after a drop with growing waits. The status changes only when you press a button.
- Inventory: the Sell column no longer runs off the right edge. Long price notes ("rank 2, priced unranked · scan 7 h ago") wrap, and the column is headed Market.
- Inventory: Scan now starts a scan mode. While it runs the app spends every look on reading the screens you page through in the game (about three looks a second), price checks wait, and the button turns into Stop scan beside a "Scanning · N pages · M items" chip. A short note under the buttons says what it does. Stop scan saves what was read and fetches prices once. Items read in the current or last scan get a green tick. The choice is kept over a restart.
- The F12 screenshot buttons are gone from the Relics and Inventory tabs (the reward screen and inventory are read from the game window).
- Five more backgrounds in Settings: Kuva, Aurora, Platinum, Orokin and Corpus.

## 0.9.4

- Relic farming in endless missions (Survival, Defense, Excavation...): every round's reward screen is read. Before, a trigger line in EE.log could set off a scan of some other screen (the relic choice between rounds), and the real reward screen that followed within 15 seconds was skipped; now only a scan that reads a reward counts. The mission's relics are kept for every round (an endless mission doesn't load a relic again), and forgotten when the mission ends.
- Slower reward screens: the screen is looked at up to five more times (0.8 s apart) until every card is read.
- Long names on the newer screen's narrow cards ran together ("Volt Prime Blueprint2 X Forma Blueprint"), so one card was missed and the strip lined up on two cards. Now the names that matched place the row, and every other card is cut out and read on its own.
- Custom UI themes: a card that can't be read is read again from plainer versions of the picture: pale text over gold or blue art, text in the theme's own colour (taken from a name that was read), dim text. Tested on recoloured screens for Stalker, Tenno, Nidus, Corpus, Vitruvian, Zephyr and others.
- No more "Couldn't match" cards for a squad member's name, "Selection Pending...", "Owned", "7 Crafted" or relic names like "Lith Q2 Relic [Radiant]".
- The card you pick is noticed: the game frames it, and the app looks for the frame while the screen is open. The Relics tab marks it "Picked".
- Mission summary at the top of the Relics tab: what each round gave, how many of each, their live price and ducats, the total, and a Sell button on every tradable item that opens the warframe.market sell window with the count filled in. A notification sums the mission up when it ends (EE.log's end of session, or End mission). Under Rounds, click the card you took when the pick wasn't seen; until then the card worth the most plat is assumed and marked "guessed". The summary is kept over a restart until the next mission starts.
- EE.log lines that set off a scan and end a mission are written to the app's log (Settings, diagnostics), to fix the next thing faster.

## 0.9.3

- Windows: the installer carries WebView2Loader.dll next to the app. Earlier installers left it out, so the app could fail to start on PCs that have no copy of their own.
- Relic rewards: the newer reward screen (countdown on top, names centred under narrower cards) is read and priced. Before, the strip only knew the older "Select a reward" layout, so it showed one slip in the wrong place or none at all. Both screens work.
- Relic rewards: when some cards are still sliding in, the screen is read again (up to three more looks, a second apart) until every card is priced.
- The price slips shrink their text to fit the narrower cards.
- Sell on warframe.market from the Inventory tab. Every row has a Sell button that opens a sell window: selling or buying, price, quantity, rank, relic refinement and bundle size where the item has them, and whether the order shows right away. Beside the form is the item's live price list (online sellers and buyers, cheapest first, your own orders marked); click a price to use it, or use Match cheapest or 1 under. Rows you already list show "Listed · 12 p" and open that order to edit, hide, mark as traded or delete.
- Your warframe.market listings, under the inventory: every order with its price, quantity, how many the inventory says you have (with "set to N" when a listing asks for more than you hold), a visible switch, Edit and Delete. Hide all and Show all change every sell order in one request.
- Undercuts: checks each visible listing against the cheapest other seller online now at the same rank and kind, and lists the ones that are undercut, with Match and Beat buttons that reprice in one click. One request per item, only when pressed.
- Signing in: on warframe.market's own sign-in page, in a separate private window (warframe.market doesn't let other apps take passwords). Plat Index never sees your password. The sign-in is kept in the system keychain (Secret Service on Linux, Credential Manager on Windows), not in a file. If that window is blank, paste the JWT cookie from your browser instead. Sign out from the listings.
- Nothing is sent to warframe.market on its own: every change is one press of a button, and every request waits its turn behind the same 2.5-a-second limit as the prices.
- New Relics tab: reads the relic reward screen and shows each reward's warframe.market price and ducats, marks the one worth the most, and sends a notification with the pick. The app notices the screen through Warframe's EE.log and copies the game window (or uses Spectacle / grim); a Steam F12 screenshot is read too, for Gaming Mode. The text is read on this computer with a bundled OCR engine (ocrs); nothing to install.
- Relic rewards in the game: a click-through strip under the reward cards shows each card's cheapest online price, median and ducats; the most plat is tinted platinum blue, the most ducats gold, and a card that is both gets a blend. It hides when the reward screen closes. On a Wayland desktop it needs Run through XWayland (the Relics tab offers to turn it on), and Warframe in Borderless or Fullscreen. The Relics tab uses the same tints.
- Faster prices for the reward screen: one cached request gives the daily average of every Prime part (WFCD's list), so prices show at once; the live prices of the 2-4 rewards follow from warframe.market without the extra sales-count request.
- Live prices ready before the reward screen: during the mission the app reads which relics the squad opened from EE.log, fetches the live warframe.market price of every reward they can drop, and matches the reward screen against those first. The Relics tab shows "This mission: … · live prices ready for X of Y rewards".

## 0.9.2

- Inventory prices in the game no longer vanish after a moment: a tile lighting up under the cursor isn't taken for scrolling any more, and labels come back when the grid stops where it was.
- The label window stays mapped while an inventory screen is open (labels are cleared while scrolling, not the window), and closes when the screen does. Fewer windows appearing over the game, which may be what let the mouse leave the game window.
- Inventory labels are plain: no blue or gold tint (tints stay on the relic reward strip).
- Windows: the inventory watcher, Scan now and the relic scan copy the Warframe window (borderless or windowed mode; exclusive fullscreen hides overlays). Steam screenshots are found under Program Files too.
- Prices: warframe.market bundle listings ("6 for 120p") are priced per item.

## 0.9.1

- New Inventory tab: reads the game's inventory screens as you scroll them (Inventory > Sell from the Escape menu for Prime parts, Mods, Arcanes and Relics; Void Relics > Refinement and Arcanes in the Orbiter) and saves what they show: names, amounts and arcane ranks. A page is read once it stops moving; only whole tiles count. Steam F12 screenshots and Scan now work too. Sort by name, amount, ducats, plat, total plat or ducats per plat; filter by kind; search; fix an amount by typing; add items by name; copy and import CSV; forget a kind to scan it again.
- Inventory prices in the game: a click-through label on every tile read (cheapest online price, ducats, total for the stack), blue for better sold, gold for better kept for Baro. It hides as soon as the grid moves or the screen closes. Needs Run through XWayland, like the relic strip.
- Inventory pricing: relics intact, mods and arcanes unranked, maxed arcanes at max rank (cached apart). Prime parts show WFCD's daily average until the live price arrives. Same rate limit and 3-hour cache as everywhere else.
- Only pictures are read. The app never touches Warframe, its memory, files or network traffic. The Mods station (sideways scroll) isn't read yet; use Inventory > Sell > Mods.
- What's new: after an update, Cephalon Glenn shows that version's changes once (several versions at once if you skipped some, a fresh install sees nothing). Open it again from Settings, What's new. Every version needs an entry in `src/whatsNew.ts`; a test fails without one.

## 0.9.0: Plat Index

- Renamed from Project Hail Kuva to Plat Index: app name, window title, file names and the desktop entry. The app id is unchanged, so settings, ticks, saved prices and caches carry over.
- Relic rewards: an in-game price strip under the reward cards, tinted by value, with prices fetched ahead from EE.log.
- Plat Farm: every figure uses the cheapest online seller (the usual price shows as "most at"); plat per run for Spy missions; Tri-cap toggle on the Eidolon card; saved prices show at once and are kept 3 hours; prices load only for the parts of the tab near the screen.

## 0.8.12

- Plat Farm: Syndicates (pick which ones to price), Loid's Arcane Collections, a Dissolve into Vosfor list, and Varzia's relics for Aya.
- Timed Vendors: Varzia's relics show their price in Aya, Prime items in Regal Aya.

## 0.8.11

- Linux: GPU rendering is off by default (Software rendering). Turn it on in Settings, Rendering. A rendering mode you picked yourself is kept.

## 0.8.10

- Plat Farm: lists scroll after 5 items; items selling under 5 a day are hidden unless "Slow sellers" is on; new Spy Missions section (mods and relics) with plat per run and a "Big Hit Run".
- Cycle alarms: the Plains of Eidolon are listed under Earth; "Warn me" accepts several times at once.

## 0.8.9

- New Plat Farm tab: warframe.market prices for farmable items, Baro's stock and a watch list (requests spaced out, and backs off when the site asks).
- Every picture that fails falls back to the Solstice Glyph.
- 1999 Calendar: a description that only repeats the title is hidden.
- Pinned cards that are ticked done leave Favorites until the reset.
- Nightwave acts show their real names and descriptions from the game text.
- Bounty bells match the bounty and its mission type together (old bells are cleared).
- Bounties tabs can be dragged into any order.
- Archon Shards: the Descendia shard is shown as a chance and not counted as possible.

## 0.8.8

Everything from 0.8.7 below, in one release, plus:

- Favorites: ticked alerts and fissures leave the list. Alerts no longer match favorite mission types.
- Separate favorite missions for void fissures (relics) and for Arbitration.
- Alerts show their own name (such as "Gift of the Lotus") and collapse to it when ticked.
- Amounts are written out in full ("10,000 Kuva", never "10k").
- Prime packs show their first Prime Warframe, relic packs a relic, and pictures that fail fall back to the Solstice Glyph.
- Acrithis prices from the game's vendor data; unranked Arbitration nodes are marked "Unranked".
- Idle World page no longer animates every second, and preloaded pictures are not kept in memory.

## 0.8.7 (Linux stability)

- Fixed: clicking the sound preview (or any notification with sound) crashed the page and left a
  grey window on Linux. The chime now plays through the desktop's sound player, and the AppImage
  carries the GStreamer plugins WebKit needs (`appsink`, `autoaudiosink` were missing).
- Fixed: a crashed or frozen page stayed grey until the app was killed. The page now reloads by
  itself after a crash, or after 45 seconds without an answer, and keeps all checks and settings.
- The AppImage's GStreamer uses only its own plugins, scanner and registry, never the system's.
- Settings, Rendering: Automatic, Hardware accelerated, NVIDIA compatibility, Software rendering,
  and Run through XWayland, with a restart button. Replaces the "GPU rendering" switch (which
  carries over as Hardware accelerated).
- Settings, Gaming Mode: no animations, and a slower clock while the window is not in front.
  Notifications and alarms are unchanged.
- Settings, Diagnostics: a rotating log (2 MB at most) and a diagnostic report to save or copy.
- Animations stop while the window is hidden.
