// Warframe's quests in a sensible play order. Summaries are our own, short and spoiler-light;
// the full lore is one click away on the Warframe wiki. Order and prerequisites follow the
// wiki's quest list as of December 2026.

export type QuestLine = 'main' | 'arc' | 'side'

export interface Quest {
  id: string
  name: string
  /** Wiki page title, when it differs from the name. */
  wiki?: string
  line: QuestLine
  /** Quests that must be finished first. Empty means you can do it whenever it unlocks. */
  requires: string[]
  /** How it unlocks when that isn't just "finish the quests before it". */
  unlock?: string
  /** True for quests that tell a self-contained story you can play at any point after unlocking. */
  standalone: boolean
  summary: string
  /** A quest picture on the wiki, used when the item list has none. */
  wikiImage?: string
  parts?: string[]
  /** What finishing it gives you: a Warframe, a system or a place. */
  unlocks?: string
  /** What the quest gives you, from its wiki page (December 2026). Shown only with spoilers on. */
  rewards?: string[]
}

export const QUESTS: Quest[] = [
  // ---------------------------------------------------------------- main story
  { id: 'awakening', name: 'Awakening', line: 'main', requires: [], standalone: false, summary: 'You wake from cryosleep aboard a Grineer ship with no memory, and a voice called the Lotus guides you out. The very first steps as a Tenno.', rewards: ["Starter Warframe", "Starter weapons"] },
  { id: 'vors-prize', name: "Vor's Prize", line: 'main', requires: ['awakening'], standalone: false, summary: 'Captain Vor has stripped you of your powers. Rebuild your ship, meet Ordis, and take back what was taken from you on Mercury.', unlocks: 'Your Orbiter, Ordis and the Star Chart', rewards: ["Orbiter segments", "Burston Blueprint", "25,000 Credits"] },
  { id: 'teacher', name: 'The Teacher', line: 'main', requires: ['vors-prize'], standalone: false, summary: 'Corpus and Grineer fight over an old Orokin Mod Segment on Earth. You meet Teshin, a Dax warrior from the Orokin Era, who teaches you how Mods work.', wikiImage: 'TheTeacher.png', rewards: ["Mod Segment", "Access to Cetus", "Starter mods", "500 Endo", "30,000 Credits", "Nightwave"] },
  { id: 'once-awake', name: 'Once Awake', line: 'main', requires: ['vors-prize'], standalone: false, summary: 'The Grineer have captured Corpus Ospreys and are reworking them into weapons. Track the stolen technology across Earth and stop the project.', rewards: ["Heat Sword Blueprint", "Molten Impact"] },
  { id: 'heart-of-deimos', name: 'Heart of Deimos', line: 'main', requires: ['vors-prize'], unlock: 'Reach Deimos from Mars', standalone: false, summary: "Deimos drifts into Mars's orbit overrun by the Infestation. Meet the odd survivors of the Necralisk and the Entrati family who rule it.", wikiImage: 'HeartofDeimos.jpg', unlocks: 'The Necralisk and the Cambion Drift', rewards: ["Xaku Blueprint", "Voidrig Blueprints", "Entrati syndicate", "Necralisk bounties", "Mirror Defense"] },
  { id: 'archwing', name: 'The Archwing', line: 'main', requires: ['once-awake'], standalone: false, summary: 'Build an Archwing, the winged rig that lets a Warframe fight in open space, in time to stop the Grineer Balor Fomorians.', unlocks: 'Archwing', rewards: ["Archwing Launcher", "Odonata", "Imperator", "Veritux", "Empyrean access", "Plexus"] },
  { id: 'natah', name: 'Natah', wiki: 'Natah (Quest)', line: 'main', requires: ['archwing'], standalone: false, summary: 'Strange signals and drones spread through the Origin System. The Lotus grows uneasy as you trace them to their source on Uranus.', wikiImage: 'WarframeNatah.png' },
  { id: 'second-dream', name: 'The Second Dream', line: 'main', requires: ['natah'], standalone: false, summary: 'The Sentient Hunhow strikes at the heart of the Tenno while the Stalker hunts you. The quest that reveals who the Tenno really are.', unlocks: 'The Operator and Focus', rewards: ["The Operator", "Focus", "Broken War", "Lua access"] },
  { id: 'war-within', name: 'The War Within', line: 'main', requires: ['second-dream'], standalone: false, summary: 'A disturbance in the Somatic Link sends you deep into Grineer territory on Kuva Fortress, where the Twin Queens wait.', unlocks: 'Transference and Kuva Siphons', rewards: ["Transference", "Broken Scepter", "Orvius Blueprint", "Riven Mod", "Sortie access", "Kuva Fortress access", "Kuva Lich access"] },
  { id: 'chains-of-harrow', name: 'Chains of Harrow', line: 'main', requires: ['war-within'], standalone: false, summary: 'A strange broadcast leads you into the Red Veil and a prison on Kuva Fortress, chasing a voice that should not exist.', unlocks: 'Harrow', rewards: ["Harrow Blueprint", "Iron Wake access"] },
  { id: 'apostasy', name: 'Apostasy Prologue', line: 'main', requires: ['chains-of-harrow'], standalone: false, summary: 'A short, quiet chapter in your quarters that sets up what the Lotus has been hiding.' },
  { id: 'sacrifice', name: 'The Sacrifice', line: 'main', requires: ['apostasy'], standalone: false, summary: 'A haunting vision sends you after a lost Warframe and the man who made it, uncovering how Warframes came to be.', unlocks: 'Excalibur Umbra', rewards: ["Excalibur Umbra", "Skiajati", "Umbra Mods"] },
  { id: 'prelude-to-war', name: 'Prelude to War', line: 'main', requires: ['sacrifice'], standalone: false, summary: 'Three short chapters as the Sentients gather their strength and the coming war takes shape.', parts: ['Chimera Prologue', 'Erra', 'The Maker'], wikiImage: 'PreludeToWar.png' },
  { id: 'new-war', name: 'The New War', line: 'main', requires: ['prelude-to-war'], unlock: 'Also needs The Archwing, Heart of Deimos and Rising Tide', standalone: false, summary: 'The Sentient armada arrives in force. The biggest cinematic quest in the game, and the turning point of the story.', wikiImage: 'TheNewWar.jpg', rewards: ["Sirocco", "The Drifter", "Nataruk", "Rumblejack", "Narmer bounties"] },
  { id: 'whispers', name: 'Whispers in the Walls', wiki: 'Whispers in the Walls', line: 'main', requires: ['new-war', 'heart-of-deimos'], standalone: false, summary: 'Loid has troubling dreams, and something stirs beneath Deimos. Descend into the Sanctum Anatomica with the Entrati family.', unlocks: 'The Sanctum Anatomica', rewards: ["Qorvex Blueprint", "Grimoire", "Melee Arcane Adapter", "Cavia syndicate"] },
  { id: 'lotus-eaters', name: 'The Lotus Eaters', line: 'main', requires: ['whispers'], standalone: false, summary: 'A call from beyond reaches the Drifter and the Operator, and the Lotus herself needs help.', rewards: ["Arthur's KinePage"] },
  { id: 'hex', name: 'The Hex', wiki: 'The Hex (Quest)', line: 'main', requires: ['lotus-eaters', 'duviri'], standalone: false, summary: 'The hunt for Albrecht Entrati throws the Drifter into 1999 Höllvania, among a ragtag team of Protoframes. Its finale comes later.', parts: ['The Hex', 'The Hex Finale'], unlocks: 'Höllvania', rewards: ["Cyte-09 Blueprint", "Atomicycle", "Höllvania missions and bounties", "The Hex syndicate", "Forma"] },
  { id: 'old-peace', name: 'The Old Peace', line: 'main', requires: ['lotus-eaters'], standalone: false, summary: "The Lotus has the Operator relive memories of the Old War to find where Albrecht fled. Back to the Operator's school days at Tauron Academy.", wikiImage: 'TheOldPeace.png', rewards: ["Uriel Blueprint", "Operator Atmosphor", "Ren Hypercore", "Ascaris Prime"] },
  { id: 'prologue-tau', name: 'Prologue to Tau', line: 'main', requires: ['hex', 'old-peace'], standalone: false, summary: 'The Drifter and Operator help the Lotus find a way to the Tau System. It runs as three chapters: Lua, Vessel and Eris Mortem.', parts: ['Lua', 'Vessel', 'Eris Mortem'], wikiImage: 'PrologueToTau.png', rewards: ["Vessel quest key"] },

  // ---------------------------------------------------------------- arcs that branch off the main story
  { id: 'duviri', name: 'The Duviri Paradox', line: 'arc', requires: [], unlock: 'Available early; needed before The Hex', standalone: true, summary: 'A Drifter wakes in Duviri, a kingdom ruled by the moods of a mad king. Can be played at any time, and must be done before The Hex.', unlocks: 'Duviri and The Circuit', rewards: ["Histornam Kaithe", "Sun & Moon Blueprint", "The Circuit and Duviri Experience"] },
  { id: 'rising-tide', name: 'Rising Tide', line: 'arc', requires: ['war-within'], standalone: false, summary: 'A long-dormant Cephalon asks you to build a Railjack, a full warship, to face a growing threat. Needed before The New War.', unlocks: 'Railjack', rewards: ["Railjack"] },
  { id: 'angels', name: 'Angels of the Zariman', line: 'arc', requires: ['new-war'], standalone: false, summary: 'Return to the Zariman Ten Zero, the ship where it all began, and face the strange children who remain there.', wikiImage: 'AngelsoftheZariman.jpg', rewards: ["Voidplume Pinion", "Voidshell sets", "The Dormizone", "The Holdfasts syndicate"] },
  { id: 'veilbreaker', name: 'Veilbreaker', line: 'arc', requires: ['new-war'], standalone: false, summary: 'Kahl-175 leads a Grineer rebellion against the Archons, with the Tenno at his back. Unlocks Archon Hunts and Archon Shards.', unlocks: 'Styanax', rewards: ["Archon Hunts", "Kahl’s Garrison", "Helminth Archon Shard Segment Blueprint"] },
  { id: 'jade-shadows', name: 'Jade Shadows', line: 'arc', requires: ['new-war'], standalone: false, summary: 'Trying to understand the deepest secret of the Zariman, Ordis and the Operator follow a mother searching for her lost child.', unlocks: 'Jade', rewards: ["Jade Blueprint", "Stalker’s Lair Captura"] },
  { id: 'jade-constellations', name: 'Jade Shadows: Constellations', line: 'arc', requires: ['jade-shadows'], standalone: false, summary: 'Hunhow summons the Stalker to a strange fight in the Orb Vallis, where he has to face what he has done.', rewards: ["Sirius & Orion Blueprint", "Swaddle Syandanas"] },

  // ---------------------------------------------------------------- side and Warframe quests
  { id: 'howl', name: 'Howl of the Kubrow', line: 'side', requires: [], standalone: true, summary: 'Find a Kubrow egg, raise it, and earn a loyal hound at your side.', unlocks: 'A Kubrow companion', rewards: ["Incubator Segment", "Balanced Posture"] },
  { id: 'patient-zero', name: 'Patient Zero', line: 'side', requires: [], unlock: 'Unlocks after reaching Eris', standalone: true, summary: "Find Alad V's lab and stop his Infested experiments before they spread.", rewards: ["Mutalist Alad V Key Blueprint"] },
  { id: 'limbo-theorem', name: 'The Limbo Theorem', line: 'side', requires: ['archwing'], standalone: true, summary: 'Hack Corpus data to piece together the secrets of the Warframe Limbo. Needs an Archwing.', unlocks: 'Limbo', rewards: ["Limbo Neuroptics, Chassis and Systems"] },
  { id: 'stolen-dreams', name: 'Stolen Dreams', line: 'side', requires: ['archwing'], standalone: true, summary: 'Follow the thief Maroo across the system to uncover an Orokin vault and its Arcane secrets.', rewards: ["Ether Daggers Blueprint", "Orokin Catalyst Blueprint", "Weekly Ayatan Treasure Hunt"] },
  { id: 'new-strange', name: 'The New Strange', line: 'side', requires: ['stolen-dreams'], standalone: true, summary: 'Cephalon Simaris wants help tracing a mysterious target. Scan, synthesize and hunt it down.', unlocks: 'Chroma', rewards: ["Chroma Blueprint", "Sanctuary Onslaught", "Daily Synthesis"] },
  { id: 'hidden-messages', name: 'Hidden Messages', line: 'side', requires: [], unlock: 'Optional; bought from the Market', standalone: true, summary: 'A series of strange riddles leads you to the Warframe Mirage.', unlocks: 'Mirage', rewards: ["Mirage Neuroptics, Chassis and Systems"] },
  { id: 'jordas', name: 'The Jordas Precept', line: 'side', requires: [], unlock: 'Unlocks with the Eris Junction', standalone: true, summary: 'Ordis wants to help a fellow Cephalon who is lost inside an Infested ship. Ends in an Archwing fight with the Jordas Golem.', unlocks: 'Atlas', rewards: ["Atlas Blueprint", "Jordas Golem Assassination"] },
  { id: 'man-of-few-words', name: 'A Man of Few Words', line: 'side', requires: [], standalone: true, summary: 'Darvo needs you to rescue one of his best contractors. A short, light quest that ends with a new Warframe.', rewards: ["Exilus Adapter", "Help Clem weekly mission"] },
  { id: 'sands', name: 'Sands of Inaros', line: 'side', requires: [], standalone: true, summary: "Help Baro Ki'Teer raid an ancient Martian tomb for a mysterious treasure.", unlocks: 'Inaros', rewards: ["Inaros Blueprint and parts"] },
  { id: 'silver-grove', name: 'The Silver Grove', line: 'side', requires: ['second-dream'], standalone: true, summary: 'New Loka asks you to protect a sacred forest from the Grineer, and its guardian spirits test you.', unlocks: 'Titania', rewards: ["Titania Blueprint and parts", "Apothic Blueprints"] },
  { id: 'octavia', name: "Octavia's Anthem", line: 'side', requires: ['second-dream'], standalone: true, summary: "Build the Mandachord and solve the puzzles of the Orokin Derelict to find out what troubles Cephalon Suda.", wikiImage: "Octavia'sAnthem.png", unlocks: 'Octavia', rewards: ["Octavia Blueprint"] },
  { id: 'glast-gambit', name: 'The Glast Gambit', line: 'side', requires: ['war-within'], standalone: true, summary: 'Nef Anyo has taken the children of a colony. Win them back in the Index arena.', unlocks: 'Nidus', rewards: ["Nidus Blueprint"] },
  { id: 'sayas-vigil', name: "Saya's Vigil", line: 'side', requires: [], unlock: "Unlocks after Konzu's first bounty on the Plains of Eidolon", standalone: true, summary: 'A mystery buried for years on the Plains of Eidolon. Help Saya uncover what happened to her husband.', wikiImage: "Saya'sVigil.png", unlocks: 'Gara', rewards: ["Gara Blueprint", "Shrine Defense"] },
  { id: 'revenant', name: 'Mask of the Revenant', line: 'side', requires: ['sayas-vigil'], standalone: true, summary: 'The Unum chooses Nakak to receive a strange mask, and the Plains grow dangerous at night.', unlocks: 'Revenant', rewards: ["Revenant Blueprint"] },
  { id: 'vox-solaris', name: 'Vox Solaris', wiki: 'Vox Solaris (Quest)', line: 'side', requires: [], unlock: 'Unlocks in Fortuna', standalone: true, summary: "Help Eudico and the Solaris United in Fortuna push back against Nef Anyo's grip on the Orb Vallis.", unlocks: 'Garuda and Solaris United', rewards: ["K-Drive Launcher", "Garuda Blueprint", "Solaris United", "Fortuna bounties"] },
  { id: 'waverider', name: 'The Waverider', line: 'side', requires: ['vox-solaris'], standalone: true, summary: 'When tragedy strikes the Ventkids, they search the Orb Vallis for a long-lost hope.', unlocks: 'Yareli', rewards: ["Yareli Blueprint", "Yareli Noggle Statue", "K-Drive Booster Decoration"] },
  { id: 'deadlock', name: 'The Deadlock Protocol', line: 'side', requires: [], standalone: true, summary: 'A power struggle inside the Corpus elite erupts. Help a new Corpus leader take on Parvos Granum.', unlocks: 'Protea', rewards: ["Protea Blueprint", "Xoris", "Armatus"] },
  { id: 'tempestarii', name: 'Call of the Tempestarii', line: 'side', requires: ['rising-tide'], standalone: true, summary: 'Void Storms gather in Corpus lanes, and a mysterious ship calls out in them. A Railjack story.', wikiImage: 'CalloftheTempestarii.jpg', unlocks: 'Sevagoth', rewards: ["Sevagoth Blueprint", "Tempestarii Railjack Skin", "Sisters of Parvos"] },
]

export function wikiUrl(q: Pick<Quest, 'name' | 'wiki'>): string {
  return `https://wiki.warframe.com/w/${encodeURIComponent((q.wiki ?? q.name).replace(/ /g, '_')).replace(/%3A/g, ':')}`
}

/** Quests left to do, in order, whose prerequisites are all done: what to play next. */
export function nextUp(done: (id: string) => boolean): Quest[] {
  return QUESTS.filter((q) => !done(q.id) && q.requires.every(done))
}

/** The story arcs from Warframe's official quest guide (warframe.com/en/guides/quest-guide). */
export const ARCS: { id: string; title: string; note: string; quests: string[] }[] = [
  { id: 'arc1', title: 'Arc 1 · The Awakening', note: 'Learn the ropes and open up the Origin System.', quests: ['awakening', 'vors-prize', 'teacher', 'sayas-vigil', 'vox-solaris', 'once-awake', 'heart-of-deimos', 'archwing'] },
  { id: 'arc2', title: 'Arc 2 · The War Within Saga', note: 'The core of the story. Play these in order.', quests: ['natah', 'second-dream', 'rising-tide', 'war-within', 'chains-of-harrow', 'apostasy', 'sacrifice'] },
  { id: 'arc3', title: 'Arc 3 · The New War Saga', note: 'The Sentient war comes to a head.', quests: ['prelude-to-war', 'new-war', 'duviri'] },
  { id: 'arc4', title: 'Arc 4 · The Void War Saga', note: 'What comes after The New War.', quests: ['angels', 'whispers', 'lotus-eaters', 'jade-shadows', 'jade-constellations', 'hex', 'old-peace', 'prologue-tau'] },
  { id: 'side', title: 'Side quests', note: 'Story or feature quests. Worth doing as soon as they open up.', quests: ['howl', 'stolen-dreams', 'veilbreaker', 'patient-zero', 'man-of-few-words'] },
  { id: 'frames', title: 'Warframe quests', note: 'Each one gives you a Warframe. Play them whenever they unlock.', quests: ['limbo-theorem', 'deadlock', 'new-strange', 'glast-gambit', 'octavia', 'sands', 'hidden-messages', 'revenant', 'silver-grove', 'waverider', 'tempestarii', 'jordas'] },
]

/** A story moment in the timeline that is not a quest you can tick off. */
export interface StoryBeat {
  beat: string
  note: string
}

export type TimelineEntry = { quest: string; note?: string } | StoryBeat

/**
 * The story in the order it happened, from a community timeline. Boss fights and Nightwave
 * series are listed where they fit, even though they are not quests.
 */
export const TIMELINE: TimelineEntry[] = [
  { quest: 'awakening', note: 'Released later, but replaces the first mission of Vor’s Prize.' },
  { quest: 'vors-prize' },
  { quest: 'teacher' },
  { quest: 'howl' },
  { quest: 'once-awake' },
  { quest: 'archwing' },
  { quest: 'patient-zero', note: 'Explains Alad V’s Infested growths.' },
  { quest: 'stolen-dreams', note: 'Once a main quest: this is where Hunhow wakes.' },
  { quest: 'new-strange', note: 'Once a main quest: sets up Natah.' },
  { quest: 'natah' },
  { quest: 'man-of-few-words', note: 'Optional.' },
  { quest: 'jordas', note: 'Optional. More on Cephalons and the Infestation.' },
  { quest: 'second-dream' },
  { quest: 'silver-grove' },
  { quest: 'war-within' },
  { quest: 'glast-gambit' },
  { quest: 'octavia', note: 'A side quest, but Hunhow is in it.' },
  { quest: 'chains-of-harrow' },
  { quest: 'sayas-vigil', note: 'The first open-world quest.' },
  { quest: 'apostasy' },
  { quest: 'sacrifice' },
  { quest: 'vox-solaris', note: 'The second open-world quest.' },
  { beat: 'Profit-Taker and Exploiter Orb', note: 'Orb Vallis boss fights, not quests.' },
  { beat: 'Nightwave Series 1: The Wolf of Saturn Six', note: 'Cutscenes can still be watched in the Nightwave menu.' },
  { beat: 'The Ropalolyst', note: 'A boss fight on Jupiter with important lore.' },
  { beat: 'Nightwave Series 2: The Emissary', note: 'Optional: make a Kuva Lich around here.' },
  { quest: 'rising-tide' },
  { quest: 'prelude-to-war', note: 'Its chapters landed at different times: Chimera Prologue, Erra, then The Maker.' },
  { beat: 'Nightwave Series 3: The Glassmaker', note: 'Not a quest.' },
  { quest: 'deadlock', note: 'Sets up a lot of the Corpus story.' },
  { quest: 'heart-of-deimos', note: 'Early on the Star Chart, but this is when it happened.' },
  { quest: 'tempestarii' },
  { quest: 'waverider' },
  { quest: 'new-war' },
  { quest: 'angels' },
  { quest: 'veilbreaker' },
  { quest: 'duviri', note: 'Takes place between acts 1 and 2 of The New War, and across time.' },
  { quest: 'whispers' },
  { quest: 'jade-shadows' },
  { beat: 'Saya’s Visions', note: 'A boss fight side mission.' },
  { quest: 'lotus-eaters' },
  { quest: 'hex' },
  { quest: 'jade-constellations' },
  { quest: 'old-peace' },
  { quest: 'prologue-tau' },
  { beat: 'Fits in anywhere', note: 'Hidden Messages, Mask of the Revenant, The Limbo Theorem and Sands of Inaros.' },
  { quest: 'hidden-messages' },
  { quest: 'revenant' },
  { quest: 'limbo-theorem' },
  { quest: 'sands' },
]
