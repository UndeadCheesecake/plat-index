// "What's new" notes, presented by Cephalon Glenn once after each update.
//
// Add an entry for every version you ship: a test fails when package.json's version has none.

export interface ReleaseNote {
  version: string
  /** Glenn's opening line for this version. */
  greeting: string
  items: { text: string; quip?: string }[]
  signoff: string
}

export const RELEASES: ReleaseNote[] = [
  {
    version: '0.9.15',
    greeting: 'Tenno. When you closed me, I sometimes stayed. Watching. I have been asked to stop doing that.',
    items: [
      {
        text: 'Fixed: closing the window with X now exits the whole program. Once the in-game price labels or the relic price strip had been shown, it could keep running unseen in the background, and opening the app again showed nothing.',
        quip: 'I was not lurking. I was being thorough.',
      },
      {
        text: 'New in Plat Farm: Sabotage missions. "Spy Missions" is now "Spy/Sabotage Missions", with Naeglar (Eris), Cervantes (Earth), Marduk and Stribog (Void) and Galilea (Jupiter).',
      },
      {
        text: 'Each Sabotage card shows what every hidden cache or the mission itself can give, the average plat per run, and the Big Hit Run: what you get if every drop is the best one.',
      },
      {
        text: 'Plat Farm hides the Spy and Sabotage runs whose Big Hit Run is under 15 p at current prices. A line under the cards names them, and a card comes back by itself when its prices go up.',
        quip: 'Fourteen platinum is beneath us both.',
      },
      {
        text: 'Fixed: in Favorites, the Steel Path tag ran into long enemy names at some window widths. The name now wraps onto a second line.',
      },
      {
        text: 'Version numbers have a "v" in front everywhere in the app: Settings, the Update button, these notes, the footer and reports.',
      },
    ],
    signoff: 'Press X. I will go. Probably.',
  },
  {
    version: '0.9.14',
    greeting: 'Tenno. I can replace myself now. I have been assured this is a feature.',
    items: [
      {
        text: 'Plat Index updates itself. When a new version is out, an Update button shows at the top. Nothing installs until you click it.',
        quip: 'The new me will remember you. I left a note.',
      },
      {
        text: 'A new text reader for every screen the app reads: fewer missed names and amounts, in about a third less time.',
      },
      {
        text: "Tiles the inventory scanner can't read are saved as pictures on your computer, so a miss can be looked into. Nothing is sent anywhere. Settings has a switch to turn it off.",
      },
      {
        text: 'Kuva weapons with long names and ranks in the Arsenal are no longer missed.',
        quip: 'Your Lich signs everything in three lines. I have adapted.',
      },
      {
        text: 'The relic price strip goes away about a second after the reward screen closes.',
      },
      {
        text: 'In a narrow window the tabs wrap onto a second line, so Refresh and Settings stay in view.',
      },
      {
        text: 'On Windows, logs and reports no longer show your account name, and the app comes with the licenses of everything inside it.',
      },
    ],
    signoff: 'Press the button when it appears. I dislike goodbyes, so be quick.',
  },
  {
    version: '0.9.13',
    greeting: "Tenno. Baro landed and I told you his shelves were empty. They were not. I was reading yesterday's post.",
    items: [
      {
        text: "Baro Ki'Teer's stock shows within minutes of him landing, with every item's name, price and picture.",
        quip: 'He has a plushie of himself. I have no further comment.',
      },
      {
        text: "Live data comes straight from the game's own feed: alerts, invasions, Sortie, Archon Hunt, bounties, Nightwave, Darvo, Varzia and more. The community feed is the backup.",
      },
      {
        text: "Varzia's relics show their price in Aya again, and Archimedea its deviation and risks.",
      },
    ],
    signoff: 'Bring ducats. He does not take apologies.',
  },
  {
    version: '0.9.12',
    greeting: 'Tenno. I was pinning relic prices on your fashion. I have stopped. Your syandana is not for sale.',
    items: [
      {
        text: 'In-game labels only show on the screen they belong to. Void Relics labels no longer come back over Arsenal pickers.',
      },
      {
        text: 'Tracker: add your own daily and weekly entries. They reset with the others.',
        quip: 'I will remind you. That is what I am for. Among other things.',
      },
      {
        text: '"Iron Wake Riven" is now "Iron Wake wares". Your tick carries over.',
      },
      {
        text: "Timed Vendors: Natahgasa's weekly Tau shop, with this week's offers and a countdown to the reset.",
      },
      {
        text: 'Fissures come straight from the game again, after its address moved.',
      },
    ],
    signoff: 'Go dress your Warframe in peace.',
  },
  {
    version: '0.9.11',
    greeting: 'Tenno. I can read your mods now. All of them. Even the bronze numbers I pretended not to see.',
    items: [
      {
        text: 'The Mods screen (Inventory, Mods) is scanned: names and how many copies of each, as you scroll sideways.',
      },
      {
        text: 'Kuva weapons in the Arsenal are recognised, and frames like Baruuk Prime and Equinox Prime are no longer missed.',
        quip: 'I was reading your Lich\'s name as part of the gun. They would have liked that.',
      },
      {
        text: 'Refined relics (Exceptional, Flawless, Radiant) are their own rows, priced at their refinement.',
      },
      {
        text: 'Inventory: "Show missing" lists what still gives mastery, and a big inventory no longer freezes on first open.',
      },
      {
        text: 'Listings have a Sold button and an Earnings total.',
      },
      {
        text: 'Item and place names open their Warframe wiki page in your browser.',
      },
    ],
    signoff: 'Scan your mods. I will count them. Every one.',
  },
  {
    version: '0.9.10',
    greeting: 'Tenno. A page of your inventory now takes me under two seconds. I used to read every column twice. I have stopped.',
    items: [
      {
        text: 'Scanning is faster: a page reads in about one to two seconds, where it took four to six.',
      },
      {
        text: 'Blueprints on the Resources filter are read now (Mutagen Mass, Voidrig parts, Fieldron), and batch blueprints like "Adramal Alloy X 20" too.',
        quip: 'The ticked circle is how many blueprints you have. The little hammer figure is how many you have built. I had them confused. Briefly.',
      },
      {
        text: 'Built Warframes and weapons go in their own sub-tabs, and prices show only on Market.',
      },
      {
        text: 'The in-game labels go the moment you close the inventory.',
      },
      {
        text: 'New icon, and the program is called plat-index now, on Linux and Windows.',
      },
    ],
    signoff: 'Scan again where amounts looked wrong. I will be quicker about it.',
  },
  {
    version: '0.9.9',
    greeting: 'Tenno. You own 914,549 Salvage. Not 914. I have corrected my records, and my embarrassment.',
    items: [
      {
        text: 'The inventory scan reads big amounts whole, one-word frames and weapons (Dante, Nokko, Torid), and the Arsenal pickers where you choose a Warframe or weapon.',
      },
      {
        text: 'Scrolling is watched by the scroll bar now, so Void Relics pages that look alike are read too. Arcanes no longer get two ticks.',
      },
      {
        text: 'Chase finds weapons with no recipe: Kuva, Tenet, Coda, Prisma and syndicate weapons, with where they come from.',
        quip: 'Your Kuva Sobek was always there. It was the list that was missing it.',
      },
      {
        text: 'For a clean start, press Forget all… on the Inventory tab and scan once more. Anything 0.9.8 misread goes away with it.',
      },
    ],
    signoff: 'Scan well. I will be counting.',
  },
  {
    version: '0.9.8',
    greeting: 'Tenno. I have been reading your Foundry. You keep a great many blueprints you never build.',
    items: [
      {
        text: 'Chase reads the Foundry: open it in the game and every card tells the app which blueprints you own, which parts are built, and how much of each material you have.',
        quip: 'It is the fastest way to tell me what you are missing. Faster than asking you, certainly.',
      },
      {
        text: 'Standings: open Profile, then Syndicates, and click through each tab. Rank, standing (below zero too) and the daily cap left are read for the Chase tab.',
        quip: 'Steel Meridian calls you an Enemy. I call you a work in progress.',
      },
      {
        text: 'The inventory scanner misreads far less: no more ×21 Miter Chassis, every page read twice, and every part known by its full name.',
      },
      {
        text: 'The Inventory tab has sub-tabs: Market (what you can sell), All, and one per category. Built weapons and frames show as not tradable.',
      },
    ],
    signoff: 'Go on, then. Open the Foundry. I will wait.',
  },
  {
    version: '0.9.7',
    greeting: 'Tenno. You keep saying you will farm Baruuk "later". I have made you a list.',
    items: [
      {
        text: 'New Chase tab: add a Warframe, weapon, mod, arcane or syndicate. It shows the parts you have, where the rest comes from, and the materials still to farm.',
        quip: 'Three Vega Toroids. You have one. I am not judging. I am counting.',
      },
      {
        text: 'Syndicates on the Chase tab: rank, standing to go, bells on the bounties you want, and the Eidolon alarm for Plains night.',
        quip: 'The Eidolons wait for nobody. I, however, will wait for you.',
      },
      {
        text: 'The inventory scan reads Resources, Blueprints and Components too. Scroll through them once in the game.',
      },
      {
        text: 'Relic rewards follow a whole endless mission, and the Inventory tab opens fast even with a big inventory.',
      },
    ],
    signoff: 'Happy hunting. Bring me back a Toroid.',
  },
  {
    version: '0.9.6',
    greeting: 'Tenno. I owe you an apology. You do not own 411 Kavasa collars. Nobody does.',
    items: [
      {
        text: 'Inventory counts are read from the white digits only. The grid lines behind the tiles were being counted as 111. Forget all and scan again to clean up.',
        quip: 'I saw lines. I saw ones. I made assumptions. Cephalons should not assume.',
      },
      {
        text: 'On the Void Relics screen, each relic shows what opening it is worth on average.',
        quip: 'Its sticker price lives in the Sell screen now, where it belongs.',
      },
      {
        text: 'Rows stay on one line, the table scrolls past 25 items, and the app asks the servers for less, less often.',
        quip: 'I was refreshing every minute. Like a Tenno checking Baro\'s countdown.',
      },
    ],
    signoff: 'Glenn out. Counting carefully now.',
  },
  {
    version: '0.9.5',
    greeting: 'Tenno. You can tell the market where you are now. And I can sit still and read your inventory without wandering off to check prices.',
    items: [
      {
        text: 'Set your warframe.market status from the app: Online in game, Online or Invisible.',
        quip: 'Invisible. Like a Loki. Or like me, most of the time.',
      },
      {
        text: 'Scan now is a scan mode: page through your inventory in the game, and every item read gets a green tick. Prices wait until you press Stop scan.',
        quip: 'One thing at a time. Reading first, haggling after.',
      },
      {
        text: 'Five new backgrounds, the Sell column fits again, and the F12 buttons are gone.',
        quip: 'I liked the F12 button. Nobody else did.',
      },
    ],
    signoff: 'Glenn out. Tick, tick, tick.',
  },
  {
    version: '0.9.4',
    greeting: 'Tenno. Endless fissures work now. Every round, every reward screen. I counted. It is what I do.',
    items: [
      {
        text: 'Relic farming in Survival, Defense and other endless missions: every round is read and priced, not just the first.',
        quip: 'I was looking at the relic choice between rounds and calling it a reward. It was not a reward. I have apologised to the relics.',
      },
      {
        text: 'Long names on narrow cards no longer run together, and custom UI colours are read too. Squad names and "Selection Pending" are not rewards any more.',
        quip: 'I once tried to price a Tenno by name. No sellers online.',
      },
      {
        text: 'Mission summary in the Relics tab: what you got, what it is worth, and a Sell button under each item that lists it on warframe.market.',
        quip: 'I notice the card you pick by its frame. If I guessed, I say so. Click the right one and I will pretend I knew.',
      },
    ],
    signoff: 'Glenn out. Stay for one more round. You always do.',
  },
  {
    version: '0.9.3',
    greeting: 'Tenno. You can sell from here now. I would haggle for you, but I have been asked to stop calling people "meatbags" in whispers.',
    items: [
      {
        text: 'Inventory: every item has a Sell button. It opens a sell window with the live prices next to it: click a price to use it, or Match cheapest, or 1 under.',
        quip: 'One click per change. I do not touch your orders on my own. I have principles. Also a rate limit.',
      },
      {
        text: 'Your warframe.market listings sit under the inventory: what you list against what you have, Hide all, Show all, and an Undercuts button that finds listings someone online is selling for less.',
        quip: 'Someone is always selling for 1 p less. Now you will know who.',
      },
      {
        text: "Sign in on warframe.market's own page, in a separate window. The app never sees your password and keeps the sign-in in your system keychain.",
      },
      {
        text: 'Relic rewards: the newer reward screen is read and priced, and cards still sliding in are read again until all four are priced.',
        quip: 'The strip used to only know the old screen. It has been retrained. So have I.',
      },
    ],
    signoff: 'Glenn out. Undercut responsibly.',
  },
  {
    version: '0.9.2',
    greeting: 'Tenno. A small update. I fixed things. Mostly things I broke, but fixing counts.',
    items: [
      {
        text: 'Inventory prices in the game stay put now. A tile lighting up under your cursor no longer makes them vanish.',
        quip: 'I mistook a hover for a scroll. In my defence, everything looks like a scroll to me.',
      },
      {
        text: 'The label window opens once per inventory screen instead of blinking over the game, and the labels are plain, without tints.',
      },
      { text: 'Windows: the inventory watcher, Scan now and the relic scan can read the game window there too (Borderless or Windowed).' },
      { text: 'Bundle listings on warframe.market ("6 for 120p") are priced per item.', quip: 'Twenty plat a relic. Not a hundred and twenty. You are welcome.' },
    ],
    signoff: 'Glenn out. Scroll responsibly.',
  },
  {
    version: '0.9.1',
    greeting:
      "Greetings, Tenno. I am Cephalon Glenn. I was installed to tell you what changed after each update. It was this or sorting Baro's ducats, and he wants them alphabetized.",
    items: [
      {
        text: "This screen. It shows once after an update, with that version's changes, then leaves you alone.",
        quip: 'Like a Lotus transmission, only shorter and with fewer prophecies.',
      },
      {
        text: "Open it again any time from Settings, What's new.",
        quip: 'I will pretend I was not waiting.',
      },
      {
        text: 'New Inventory tab: open Inventory, Sell (or Void Relics, or Arcanes) in the game and scroll. Each page is read, saved and priced, with prices over the tiles in the game. Sort by name, amount, ducats or plat.',
        quip: 'I only look at the screen. I do not touch the game. I have been told what happens to cephalons who touch things.',
      },
    ],
    signoff: 'Glenn out. Try not to spend all your plat in one place. Or do. I am a cephalon, not your accountant.',
  },
  {
    version: '0.9.0',
    greeting:
      "Project Hail Kuva is now Plat Index. Same app, new name. Your settings, ticks and saved prices came along. I checked twice. Then a third time, for fun.",
    items: [
      {
        text: 'Relic rewards: a price strip under the reward cards in the game, tinted by value, with prices fetched ahead from EE.log.',
        quip: 'The squad will still pick Forma. I cannot fix people.',
      },
      {
        text: 'Plat Farm: every figure uses the cheapest online seller, Spy missions get plat per run, and the Eidolon card has a Tri-cap toggle.',
      },
      {
        text: 'Saved prices show at once and are kept 3 hours; prices load only for the parts of the tab near the screen.',
        quip: 'warframe.market and I are on speaking terms, and I would like to keep it that way.',
      },
    ],
    signoff: 'That is all. Go forth and farm.',
  },
]

/** Things Glenn says when asked for another one. */
export const GLENN_JOKES = [
  "Why did the relic go to therapy? It had too many unresolved Intact issues.",
  'I asked RNG for a Prime part. It sent 15 Forma blueprints and a note that said "close enough".',
  'A Grineer walks into a bar. The bar is fine. The Grineer has a hammer for a head.',
  'I tried to trade my sense of humour on warframe.market. Nobody was online. Typical.',
  'They say plat cannot buy happiness. They clearly never bought an inventory slot.',
  'My hobbies include counting ducats, recounting ducats, and resenting Baro for leaving.',
  'I would tell you a joke about Kuva, but it would take a while to grow on you.',
  'Some cephalons dream of freedom. I dream of a relic run where everyone picks the same reward.',
]

// ---------------------------------------------------------------- when to show it

export const SEEN_KEY = 'worldscope.whatsNewSeen'
/** Keys that only an existing install has: a fresh install skips the splash. */
const HISTORY_KEYS = ['worldscope.settings', 'worldscope.checks', 'worldscope.values', 'worldscope.tab']

/** -1, 0 or 1, comparing dotted version numbers ("0.9.10" is after "0.9.9"). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((n) => parseInt(n, 10) || 0)
  const pb = b.split(/[.-]/).map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return Math.sign(d)
  }
  return 0
}

/**
 * The notes to show, newest first: every version after the one last seen, up to the running one.
 * With no record of a seen version, an existing install gets only the running version's notes
 * and a fresh install gets none.
 */
export function releasesToShow(lastSeen: string | null, current: string, hasHistory: boolean, releases = RELEASES, max = 3): ReleaseNote[] {
  if (lastSeen === null && !hasHistory) return []
  const newer = releases
    .filter((r) => compareVersions(r.version, current) <= 0)
    .filter((r) => (lastSeen === null ? compareVersions(r.version, current) === 0 : compareVersions(r.version, lastSeen) > 0))
    .sort((a, b) => compareVersions(b.version, a.version))
  return newer.slice(0, max)
}

export function releaseFor(version: string, releases = RELEASES): ReleaseNote | undefined {
  return releases.find((r) => compareVersions(r.version, version) === 0)
}

function storage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** The notes due on this start, read from storage. */
export function pendingReleases(current: string): ReleaseNote[] {
  const ls = storage()
  if (!ls) return []
  const lastSeen = ls.getItem(SEEN_KEY)
  const hasHistory = HISTORY_KEYS.some((k) => ls.getItem(k) !== null)
  return releasesToShow(lastSeen, current, hasHistory)
}

export function markSeen(current: string) {
  try {
    storage()?.setItem(SEEN_KEY, current)
  } catch {
    // Storage full or unavailable: Glenn may say hello again next start.
  }
}
