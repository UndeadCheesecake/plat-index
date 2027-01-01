// Generated from warframe-public-export-plus (MIT) by scripts/genbounty.py: node and challenge
// names for the Zariman, Albrecht's Laboratories and Höllvania bounty boards.

export interface BountyNode { name: string; mission: string; faction: string; min: number; max: number }
export interface BountyChallenge { name: string; task: string; kind: string }

export const BOUNTY_NODES: Record<string, BountyNode> = {
 "1999Hub": {
  "faction": "",
  "max": 0,
  "min": 0,
  "mission": "Conclave",
  "name": "Höllvania Central Mall"
 },
 "DeimosHub": {
  "faction": "",
  "max": 0,
  "min": 0,
  "mission": "Conclave",
  "name": "Necralisk"
 },
 "EntratiLabHub": {
  "faction": "",
  "max": 0,
  "min": 0,
  "mission": "Conclave",
  "name": "Sanctum Anatomica"
 },
 "SolNode230": {
  "faction": "Grineer",
  "max": 55,
  "min": 50,
  "mission": "Void Flood",
  "name": "Everview Arc"
 },
 "SolNode231": {
  "faction": "Grineer",
  "max": 55,
  "min": 50,
  "mission": "Exterminate",
  "name": "Halako Perimeter"
 },
 "SolNode232": {
  "faction": "Grineer",
  "max": 55,
  "min": 50,
  "mission": "Void Cascade",
  "name": "Tuvul Commons"
 },
 "SolNode233": {
  "faction": "Grineer",
  "max": 55,
  "min": 50,
  "mission": "Void Armageddon",
  "name": "Oro Works"
 },
 "SolNode234": {
  "faction": "",
  "max": 0,
  "min": 0,
  "mission": "Conclave",
  "name": "Dormizone"
 },
 "SolNode235": {
  "faction": "Grineer",
  "max": 55,
  "min": 50,
  "mission": "Mobile Defense",
  "name": "The Greenway"
 },
 "SolNode715": {
  "faction": "Murmur",
  "max": 60,
  "min": 55,
  "mission": "Assassination",
  "name": "Effervo"
 },
 "SolNode716": {
  "faction": "Murmur",
  "max": 60,
  "min": 55,
  "mission": "Exterminate",
  "name": "Nex"
 },
 "SolNode717": {
  "faction": "Murmur",
  "max": 60,
  "min": 55,
  "mission": "Survival",
  "name": "Persto"
 },
 "SolNode718": {
  "faction": "Murmur",
  "max": 60,
  "min": 55,
  "mission": "Alchemy",
  "name": "Cambire"
 },
 "SolNode719": {
  "faction": "Murmur",
  "max": 60,
  "min": 55,
  "mission": "Mirror Defense",
  "name": "Munio"
 },
 "SolNode720": {
  "faction": "",
  "max": 240,
  "min": 220,
  "mission": "Netracell",
  "name": "Testudo"
 },
 "SolNode721": {
  "faction": "Murmur",
  "max": 60,
  "min": 55,
  "mission": "Disruption",
  "name": "Armatus"
 },
 "SolNode850": {
  "faction": "Techrot",
  "max": 70,
  "min": 65,
  "mission": "Legacyte Harvest",
  "name": "Legacyte Harvest"
 },
 "SolNode851": {
  "faction": "Scaldra",
  "max": 70,
  "min": 65,
  "mission": "Survival",
  "name": "Hell-Scrub: Scaldra"
 },
 "SolNode852": {
  "faction": "Techrot",
  "max": 70,
  "min": 65,
  "mission": "Survival",
  "name": "Hell-Scrub: Techrot"
 },
 "SolNode853": {
  "faction": "Scaldra",
  "max": 70,
  "min": 65,
  "mission": "Exterminate",
  "name": "Exterminate: Scaldra"
 },
 "SolNode854": {
  "faction": "Techrot",
  "max": 70,
  "min": 65,
  "mission": "Exterminate",
  "name": "Exterminate: Techrot"
 },
 "SolNode855": {
  "faction": "Scaldra",
  "max": 70,
  "min": 65,
  "mission": "Faceoff",
  "name": "Faceoff: Squad VS Squad"
 },
 "SolNode856": {
  "faction": "Scaldra",
  "max": 70,
  "min": 65,
  "mission": "Assassination",
  "name": "Assassinate: H-09 Tank"
 },
 "SolNode857": {
  "faction": "Scaldra",
  "max": 70,
  "min": 65,
  "mission": "Faceoff",
  "name": "Faceoff: Single Squad"
 },
 "SolNode858": {
  "faction": "Scaldra",
  "max": 70,
  "min": 65,
  "mission": "Defense",
  "name": "Solstice Square"
 },
 "ZarimanHub": {
  "faction": "",
  "max": 0,
  "min": 0,
  "mission": "Conclave",
  "name": "Chrysalith"
 }
}

/** Keyed by the challenge path after /Lotus/Types/Challenges/. */
export const BOUNTY_CHALLENGES: Record<string, BountyChallenge> = {
 "EntratiLab/EntratiLabActivateConduitsQuickChallenge": {
  "kind": "",
  "name": "Anxious Activation",
  "task": "Activate 2 Conduits in 30s"
 },
 "EntratiLab/EntratiLabActivateLohkSurgeChallenge": {
  "kind": "",
  "name": "Tide of Lohk",
  "task": "Activate 2 Lohk Surges"
 },
 "EntratiLab/EntratiLabActivateLohkSurgeEasyChallenge": {
  "kind": "",
  "name": "Tide of Lohk",
  "task": "Activate 1 Lohk Surges"
 },
 "EntratiLab/EntratiLabActivateLohkSurgeHardChallenge": {
  "kind": "",
  "name": "Tide of Lohk",
  "task": "Activate 3 Lohk Surges"
 },
 "EntratiLab/EntratiLabAlchemyGrenadeElectricChallenge": {
  "kind": "",
  "name": "Shock Therapy",
  "task": "Hit 12 enemies with Electric Amphors"
 },
 "EntratiLab/EntratiLabAlchemyGrenadeElectricEasyChallenge": {
  "kind": "",
  "name": "Shock Therapy",
  "task": "Hit 6 enemies with Electric Amphors"
 },
 "EntratiLab/EntratiLabAlchemyGrenadeElectricHardChallenge": {
  "kind": "",
  "name": "Shock Therapy",
  "task": "Hit 18 enemies with Electric Amphors"
 },
 "EntratiLab/EntratiLabAlchemyGrenadeFireChallenge": {
  "kind": "",
  "name": "Fire Storm",
  "task": "Hit 12 enemies with Fire Amphors"
 },
 "EntratiLab/EntratiLabAlchemyGrenadeFireEasyChallenge": {
  "kind": "",
  "name": "Fire Storm",
  "task": "Hit 6 enemies with Fire Amphors"
 },
 "EntratiLab/EntratiLabAlchemyGrenadeFireHardChallenge": {
  "kind": "",
  "name": "Fire Storm",
  "task": "Hit 18 enemies with Fire Amphors"
 },
 "EntratiLab/EntratiLabAlchemyGrenadeIceChallenge": {
  "kind": "",
  "name": "Ice Death",
  "task": "Hit 12 enemies with Cold Amphors"
 },
 "EntratiLab/EntratiLabAlchemyGrenadeIceEasyChallenge": {
  "kind": "",
  "name": "Ice Death",
  "task": "Hit 6 enemies with Cold Amphors"
 },
 "EntratiLab/EntratiLabAlchemyGrenadeIceHardChallenge": {
  "kind": "",
  "name": "Ice Death",
  "task": "Hit 18 enemies with Cold Amphors"
 },
 "EntratiLab/EntratiLabAlchemyGrenadeToxinChallenge": {
  "kind": "",
  "name": "Poison Chalice",
  "task": "Hit 12 enemies with Toxin Amphors"
 },
 "EntratiLab/EntratiLabAlchemyGrenadeToxinEasyChallenge": {
  "kind": "",
  "name": "Poison Chalice",
  "task": "Hit 6 enemies with Toxin Amphors"
 },
 "EntratiLab/EntratiLabAlchemyGrenadeToxinHardChallenge": {
  "kind": "",
  "name": "Poison Chalice",
  "task": "Hit 18 enemies with Toxin Amphors"
 },
 "EntratiLab/EntratiLabCollectTearsChallenge": {
  "kind": "",
  "name": "Stare Down",
  "task": "Collect 45 Murmur Eyes"
 },
 "EntratiLab/EntratiLabDefeatDoppelgangerChallenge": {
  "kind": "",
  "name": "Deadly Whispers",
  "task": "Defeat the Mocking or Scathing Whisper"
 },
 "EntratiLab/EntratiLabDefenseActivatePillarChallenge": {
  "kind": "",
  "name": "See No Evil",
  "task": "Collect Vosphene Glyphs to active 2 defenses"
 },
 "EntratiLab/EntratiLabDefenseActivatePillarEasyChallenge": {
  "kind": "",
  "name": "See No Evil",
  "task": "Collect Vosphene Glyphs to active 1 defenses"
 },
 "EntratiLab/EntratiLabDefenseActivatePillarHardChallenge": {
  "kind": "",
  "name": "See No Evil",
  "task": "Collect Vosphene Glyphs to active 3 defenses"
 },
 "EntratiLab/EntratiLabDefenseActivatePillarVeryHardChallenge": {
  "kind": "",
  "name": "See No Evil",
  "task": "Collect Vosphene Glyphs to active 4 defenses"
 },
 "EntratiLab/EntratiLabDestroyDecorationChallenge": {
  "kind": "",
  "name": "Wrecking Crew",
  "task": "Destroy 60 decorations"
 },
 "EntratiLab/EntratiLabDestroyDemolystLimbsChallenge": {
  "kind": "",
  "name": "Dismantle Demolishers",
  "task": "Destroy 5 Demolisher limbs"
 },
 "EntratiLab/EntratiLabDestroyDemolystLimbsEasyChallenge": {
  "kind": "",
  "name": "Dismantle Demolishers",
  "task": "Destroy 3 Demolisher limbs"
 },
 "EntratiLab/EntratiLabDestroyDemolystLimbsHardChallenge": {
  "kind": "",
  "name": "Dismantle Demolishers",
  "task": "Destroy 8 Demolisher limbs"
 },
 "EntratiLab/EntratiLabKillFlyingMurmurChallenge": {
  "kind": "",
  "name": "Air Defense",
  "task": "Kill 3 flying Murmur enemies"
 },
 "EntratiLab/EntratiLabKillMurmurChallenge": {
  "kind": "",
  "name": "Silence the Murmur",
  "task": "Eliminate 150 Murmur enemies"
 },
 "EntratiLab/EntratiLabKillMurmurEasyChallenge": {
  "kind": "",
  "name": "Silence the Murmur",
  "task": "Eliminate 100 Murmur enemies"
 },
 "EntratiLab/EntratiLabKillMurmurHardChallenge": {
  "kind": "",
  "name": "Silence the Murmur",
  "task": "Eliminate 200 Murmur enemies"
 },
 "EntratiLab/EntratiLabKillMurmurVeryHardChallenge": {
  "kind": "",
  "name": "Silence the Murmur",
  "task": "Eliminate 250 Murmur enemies"
 },
 "EntratiLab/EntratiLabKillVialedEnemyChallenge": {
  "kind": "",
  "name": "Chemistry Lesson",
  "task": "Douse 30 enemies with Vitriol"
 },
 "EntratiLab/EntratiLabKillVoidRigChallenge": {
  "kind": "",
  "name": "Big Fish",
  "task": "Eliminate 2 Rogue Voidrigs"
 },
 "EntratiLab/EntratiLabKillVoidRigEasyChallenge": {
  "kind": "",
  "name": "Big Fish",
  "task": "Eliminate 2 Rogue Voidrigs"
 },
 "EntratiLab/EntratiLabLootCratesChallenge": {
  "kind": "",
  "name": "Clean House",
  "task": "Find 3 Murmur Sarcophages"
 },
 "EntratiLab/EntratiLabRangedMechWeakpointChallenge": {
  "kind": "",
  "name": "Cull the Culverin",
  "task": "Destroy 24 Culverin weak points"
 },
 "EntratiLab/EntratiLabRangedMechWeakpointEasyChallenge": {
  "kind": "",
  "name": "Cull the Culverin",
  "task": "Destroy 16 Culverin weak points"
 },
 "EntratiLab/EntratiLabRangedMechWeakpointHardChallenge": {
  "kind": "",
  "name": "Cull the Culverin",
  "task": "Destroy 32 Culverin weak points"
 },
 "EntratiLab/EntratiLabRangedMechWeakpointVeryHardChallenge": {
  "kind": "",
  "name": "Cull the Culverin",
  "task": "Destroy 42 Culverin weak points"
 },
 "EntratiLab/EntratiLabSixMinuteChallenge": {
  "kind": "",
  "name": "On The Clock",
  "task": "Complete this Bounty in 6 Minutes"
 },
 "EntratiLab/EntratiLabSummonNecramechChallenge": {
  "kind": "",
  "name": "A Loyal Necramech",
  "task": "Summon a Necramech"
 },
 "EntratiLab/EntratiLabUnstableDocketsChallenge": {
  "kind": "",
  "name": "Paranoia Protocol",
  "task": "Dockets Disappear after 20s"
 },
 "Vania/Lich/LichVaniaAbilityKill": {
  "kind": "Antivirus Bounty",
  "name": "Energy Overload",
  "task": "Kill 40 enemies with Warframe Abilities. Energy Regeneration is enhanced"
 },
 "Vania/Lich/LichVaniaCaptureTargets": {
  "kind": "Antivirus Bounty",
  "name": "Bountiful Harvest",
  "task": "Capture 3 Legacytes. No extraction before target is met"
 },
 "Vania/Lich/LichVaniaDestroyProps": {
  "kind": "Antivirus Bounty",
  "name": "Break Cover",
  "task": "Destroy 75 stationary items"
 },
 "Vania/Lich/LichVaniaDestroySpeakers": {
  "kind": "Antivirus Bounty",
  "name": "Noise Pollution",
  "task": "Destroy 20 speakers on Techrot Skuzzis"
 },
 "Vania/Lich/LichVaniaExplodingInfested": {
  "kind": "Antivirus Bounty",
  "name": "Volatile Techrot",
  "task": "Techrot enemies explode on death"
 },
 "Vania/Lich/LichVaniaHighKill": {
  "kind": "Antivirus Bounty",
  "name": "From On High",
  "task": "Kill 50 enemies while on high ground"
 },
 "Vania/Lich/LichVaniaMercy": {
  "kind": "Antivirus Bounty",
  "name": "Dramatic Finish",
  "task": "Kill 8 Enemies with Finishers"
 },
 "Vania/Lich/LichVaniaSafeCracker": {
  "kind": "Antivirus Bounty",
  "name": "Shell Cracker",
  "task": "Find and open the Techrot safe before completing the mission"
 },
 "Vania/VaniaAbilityKillEasy": {
  "kind": "Bounty",
  "name": "Energy Overload",
  "task": "Kill 10 enemies with Warframe Abilities. Energy Regeneration is enhanced"
 },
 "Vania/VaniaAbilityKillHard": {
  "kind": "Bounty",
  "name": "Energy Overload",
  "task": "Kill 30 enemies with Warframe Abilities. Energy Regeneration is enhanced"
 },
 "Vania/VaniaAbilityKillNormal": {
  "kind": "Bounty",
  "name": "Energy Overload",
  "task": "Kill 20 enemies with Warframe Abilities. Energy Regeneration is enhanced"
 },
 "Vania/VaniaAbilityKillVeryHard": {
  "kind": "Bounty",
  "name": "Energy Overload",
  "task": "Kill 40 enemies with Warframe Abilities. Energy Regeneration is enhanced"
 },
 "Vania/VaniaCaptureTargetsEasy": {
  "kind": "Bounty",
  "name": "Bountiful Harvest",
  "task": "Capture 1 Legacytes. No extraction before target is met"
 },
 "Vania/VaniaCaptureTargetsHard": {
  "kind": "Bounty",
  "name": "Bountiful Harvest",
  "task": "Capture 3 Legacytes. No extraction before target is met"
 },
 "Vania/VaniaCaptureTargetsNormal": {
  "kind": "Bounty",
  "name": "Bountiful Harvest",
  "task": "Capture 2 Legacytes. No extraction before target is met"
 },
 "Vania/VaniaCaptureTargetsVeryHard": {
  "kind": "Bounty",
  "name": "Bountiful Harvest",
  "task": "Capture 3 Legacytes. No extraction before target is met"
 },
 "Vania/VaniaDestroyBackpacksEasy": {
  "kind": "Bounty",
  "name": "Back Breaker",
  "task": "Destroy 3 backpacks on Scaldra units"
 },
 "Vania/VaniaDestroyBackpacksHard": {
  "kind": "Bounty",
  "name": "Back Breaker",
  "task": "Destroy 9 backpacks on Scaldra units"
 },
 "Vania/VaniaDestroyBackpacksNormal": {
  "kind": "Bounty",
  "name": "Back Breaker",
  "task": "Destroy 6 backpacks on Scaldra units"
 },
 "Vania/VaniaDestroyBackpacksVeryHard": {
  "kind": "Bounty",
  "name": "Back Breaker",
  "task": "Destroy 12 backpacks on Scaldra units"
 },
 "Vania/VaniaDestroyHazardsEasy": {
  "kind": "Bounty",
  "name": "Hazardous Contents",
  "task": "Destroy 2 Scaldra Efervon Containers"
 },
 "Vania/VaniaDestroyHazardsHard": {
  "kind": "Bounty",
  "name": "Hazardous Contents",
  "task": "Destroy 7 Scaldra Efervon Containers"
 },
 "Vania/VaniaDestroyHazardsNormal": {
  "kind": "Bounty",
  "name": "Hazardous Contents",
  "task": "Destroy 5 Scaldra Efervon Containers"
 },
 "Vania/VaniaDestroyHazardsVeryHard": {
  "kind": "Bounty",
  "name": "Hazardous Contents",
  "task": "Destroy 10 Scaldra Efervon Containers"
 },
 "Vania/VaniaDestroyPropsEasy": {
  "kind": "Bounty",
  "name": "Break Cover",
  "task": "Destroy 20 stationary items"
 },
 "Vania/VaniaDestroyPropsHard": {
  "kind": "Bounty",
  "name": "Break Cover",
  "task": "Destroy 50 stationary items"
 },
 "Vania/VaniaDestroyPropsNormal": {
  "kind": "Bounty",
  "name": "Break Cover",
  "task": "Destroy 30 stationary items"
 },
 "Vania/VaniaDestroyPropsVeryHard": {
  "kind": "Bounty",
  "name": "Break Cover",
  "task": "Destroy 75 stationary items"
 },
 "Vania/VaniaDestroySpeakersEasy": {
  "kind": "Bounty",
  "name": "Noise Pollution",
  "task": "Destroy 5 speakers on Techrot Skuzzis"
 },
 "Vania/VaniaDestroySpeakersHard": {
  "kind": "Bounty",
  "name": "Noise Pollution",
  "task": "Destroy 15 speakers on Techrot Skuzzis"
 },
 "Vania/VaniaDestroySpeakersNormal": {
  "kind": "Bounty",
  "name": "Noise Pollution",
  "task": "Destroy 10 speakers on Techrot Skuzzis"
 },
 "Vania/VaniaDestroySpeakersVeryHard": {
  "kind": "Bounty",
  "name": "Noise Pollution",
  "task": "Destroy 20 speakers on Techrot Skuzzis"
 },
 "Vania/VaniaDestroyVehiclesEasy": {
  "kind": "Bounty",
  "name": "Demolition Derby",
  "task": "Destroy 5 automobiles"
 },
 "Vania/VaniaDestroyVehiclesHard": {
  "kind": "Bounty",
  "name": "Demolition Derby",
  "task": "Destroy 12 automobiles"
 },
 "Vania/VaniaDestroyVehiclesNormal": {
  "kind": "Bounty",
  "name": "Demolition Derby",
  "task": "Destroy 8 automobiles"
 },
 "Vania/VaniaDestroyVehiclesVeryHard": {
  "kind": "Bounty",
  "name": "Demolition Derby",
  "task": "Destroy 16 automobiles"
 },
 "Vania/VaniaExplodingInfested": {
  "kind": "Bounty",
  "name": "Volatile Techrot",
  "task": "Techrot enemies explode on death"
 },
 "Vania/VaniaHighKillEasy": {
  "kind": "Bounty",
  "name": "From On High",
  "task": "Kill 10 enemies while above them"
 },
 "Vania/VaniaHighKillHard": {
  "kind": "Bounty",
  "name": "From On High",
  "task": "Kill 35 enemies while above them"
 },
 "Vania/VaniaHighKillNormal": {
  "kind": "Bounty",
  "name": "From On High",
  "task": "Kill 20 enemies while above them"
 },
 "Vania/VaniaHighKillVeryHard": {
  "kind": "Bounty",
  "name": "From On High",
  "task": "Kill 50 enemies while above them"
 },
 "Vania/VaniaInfestedCrossfire": {
  "kind": "Bounty",
  "name": "Techrot Upsurge",
  "task": "Techrot emerges from beneath as an additional threat"
 },
 "Vania/VaniaMercyEasy": {
  "kind": "Bounty",
  "name": "Dramatic Finish",
  "task": "Kill 2 Enemies with Finishers"
 },
 "Vania/VaniaMercyHard": {
  "kind": "Bounty",
  "name": "Dramatic Finish",
  "task": "Kill 6 Enemies with Finishers"
 },
 "Vania/VaniaMercyNormal": {
  "kind": "Bounty",
  "name": "Dramatic Finish",
  "task": "Kill 4 Enemies with Finishers"
 },
 "Vania/VaniaMercyVeryHard": {
  "kind": "Bounty",
  "name": "Dramatic Finish",
  "task": "Kill 8 Enemies with Finishers"
 },
 "Vania/VaniaSafeCracker": {
  "kind": "Bounty",
  "name": "Shell Cracker",
  "task": "Find and open the Techrot cache before completing the mission"
 },
 "Zariman/ZarimanAssassinateCollectScrapCratesChallenge": {
  "kind": "",
  "name": "Accumulate Argozene",
  "task": "Collect 5 Argozene Canisters"
 },
 "Zariman/ZarimanAssassinateCollectScrapCratesEasyChallenge": {
  "kind": "",
  "name": "Accumulate Argozene",
  "task": "Collect 3 Argozene Canisters"
 },
 "Zariman/ZarimanAssassinateCollectScrapCratesHardChallenge": {
  "kind": "",
  "name": "Accumulate Argozene",
  "task": "Collect 7 Argozene Canisters"
 },
 "Zariman/ZarimanAssassinateCollectScrapCratesVeryHardChallenge": {
  "kind": "",
  "name": "Accumulate Argozene",
  "task": "Collect 9 Argozene Canisters"
 },
 "Zariman/ZarimanAssassinateKillAngelsChallenge": {
  "kind": "",
  "name": "Devastate the Angels",
  "task": "Kill 2 Void Angels"
 },
 "Zariman/ZarimanAssassinateKillAngelsEasyChallenge": {
  "kind": "",
  "name": "Devastate the Angels",
  "task": "Kill 2 Void Angels"
 },
 "Zariman/ZarimanAssassinateKillAngelsHardChallenge": {
  "kind": "",
  "name": "Devastate the Angels",
  "task": "Kill 3 Void Angels"
 },
 "Zariman/ZarimanAssassinateKillAngelsVeryHardChallenge": {
  "kind": "",
  "name": "Devastate the Angels",
  "task": "Kill 3 Void Angels"
 },
 "Zariman/ZarimanAssassinateUseAllTurretsChallenge": {
  "kind": "",
  "name": "Diversify our Armaments",
  "task": "Have all Armament types active at once"
 },
 "Zariman/ZarimanCascadeCompleteWavesChallenge": {
  "kind": "",
  "name": "Ride the Cascade",
  "task": "Use 8 Exolizers"
 },
 "Zariman/ZarimanCascadeCompleteWavesEasyChallenge": {
  "kind": "",
  "name": "Ride the Cascade",
  "task": "Use 6 Exolizers"
 },
 "Zariman/ZarimanCascadeCompleteWavesHardChallenge": {
  "kind": "",
  "name": "Ride the Cascade",
  "task": "Use 10 Exolizers"
 },
 "Zariman/ZarimanCascadeCompleteWavesVeryHardChallenge": {
  "kind": "",
  "name": "Ride the Cascade",
  "task": "Use 12 Exolizers"
 },
 "Zariman/ZarimanCorruptionCollectLargeOrbsChallenge": {
  "kind": "",
  "name": "Harvest Vitoplast Globules",
  "task": "Collect 6 large Vitoplast Globules"
 },
 "Zariman/ZarimanCorruptionCollectLargeOrbsEasyChallenge": {
  "kind": "",
  "name": "Harvest Vitoplast Globules",
  "task": "Collect 4 large Vitoplast Globules"
 },
 "Zariman/ZarimanCorruptionCollectLargeOrbsHardChallenge": {
  "kind": "",
  "name": "Harvest Vitoplast Globules",
  "task": "Collect 8 large Vitoplast Globules"
 },
 "Zariman/ZarimanCorruptionCollectLargeOrbsVeryHardChallenge": {
  "kind": "",
  "name": "Harvest Vitoplast Globules",
  "task": "Collect 10 large Vitoplast Globules"
 },
 "Zariman/ZarimanCorruptionCollectOrbsChallenge": {
  "kind": "",
  "name": "Harvest Vitoplast Droplets",
  "task": "Collect 100 Vitoplast"
 },
 "Zariman/ZarimanCorruptionCollectOrbsEasyChallenge": {
  "kind": "",
  "name": "Harvest Vitoplast Droplets",
  "task": "Collect 75 Vitoplast"
 },
 "Zariman/ZarimanCorruptionCollectOrbsHardChallenge": {
  "kind": "",
  "name": "Harvest Vitoplast Droplets",
  "task": "Collect 200 Vitoplast"
 },
 "Zariman/ZarimanCorruptionCollectOrbsVeryHardChallenge": {
  "kind": "",
  "name": "Harvest Vitoplast Droplets",
  "task": "Collect 300 Vitoplast"
 },
 "Zariman/ZarimanCorruptionKeepMeterLowChallenge": {
  "kind": "",
  "name": "Fight Void Flood Efficiently",
  "task": "Close 6 Ruptures and keep meter below 70%"
 },
 "Zariman/ZarimanCorruptionKeepMeterLowEasyChallenge": {
  "kind": "",
  "name": "Fight Void Flood Efficiently",
  "task": "Close 3 Ruptures and keep meter below 70%"
 },
 "Zariman/ZarimanCorruptionKeepMeterLowHardChallenge": {
  "kind": "",
  "name": "Fight Void Flood Efficiently",
  "task": "Close 9 Ruptures and keep meter below 70%"
 },
 "Zariman/ZarimanCorruptionKeepMeterLowVeryHardChallenge": {
  "kind": "",
  "name": "Fight Void Flood Efficiently",
  "task": "Close 12 Ruptures and keep meter below 70%"
 },
 "Zariman/ZarimanDefeatVoidAngelChallenge": {
  "kind": "",
  "name": "Wake and Banish",
  "task": "Awaken a dormant Void Angel and defeat it"
 },
 "Zariman/ZarimanExterminateFastCompleteChallenge": {
  "kind": "",
  "name": "Efficient Extermination",
  "task": "Complete mission in under 6 minutes"
 },
 "Zariman/ZarimanExterminateNoPowersChallenge": {
  "kind": "",
  "name": "Weapons Only Extermination",
  "task": "Complete mission without Abilities"
 },
 "Zariman/ZarimanFindMelicaCacheChallenge": {
  "kind": "",
  "name": "Boost Melica’s Morale",
  "task": "Find a Zarium Accolade and take it to Melica"
 },
 "Zariman/ZarimanFloodCompleteWavesChallenge": {
  "kind": "",
  "name": "Repair the Ruptures",
  "task": "Seal 9 Ruptures"
 },
 "Zariman/ZarimanFloodCompleteWavesEasyChallenge": {
  "kind": "",
  "name": "Repair the Ruptures",
  "task": "Seal 6 Ruptures"
 },
 "Zariman/ZarimanFloodCompleteWavesHardChallenge": {
  "kind": "",
  "name": "Repair the Ruptures",
  "task": "Seal 12 Ruptures"
 },
 "Zariman/ZarimanFloodCompleteWavesVeryHardChallenge": {
  "kind": "",
  "name": "Repair the Ruptures",
  "task": "Seal 15 Ruptures"
 },
 "Zariman/ZarimanKeepBarracksAliveChallenge": {
  "kind": "",
  "name": "Protect our Exodampers",
  "task": "Destroy 2 Void Angels, keep Exodampers intact"
 },
 "Zariman/ZarimanKeepBarracksAliveHardChallenge": {
  "kind": "",
  "name": "Protect our Exodampers",
  "task": "Destroy 2 Void Angels, keep Exodampers intact"
 },
 "Zariman/ZarimanKeepBarracksAliveVeryHardChallenge": {
  "kind": "",
  "name": "Protect our Exodampers",
  "task": "Destroy 3 Void Angels, keep Exodampers intact"
 },
 "Zariman/ZarimanKillAsOperatorChallenge": {
  "kind": "",
  "name": "Work without Warframes",
  "task": "Kill 20 enemies as Operator"
 },
 "Zariman/ZarimanKillAsOperatorEasyChallenge": {
  "kind": "",
  "name": "Work without Warframes",
  "task": "Kill 10 enemies as Operator"
 },
 "Zariman/ZarimanKillAsOperatorHardChallenge": {
  "kind": "",
  "name": "Work without Warframes",
  "task": "Kill 30 enemies as Operator"
 },
 "Zariman/ZarimanKillAsOperatorVeryHardChallenge": {
  "kind": "",
  "name": "Work without Warframes",
  "task": "Kill 40 enemies as Operator"
 },
 "Zariman/ZarimanKillCorpusChallenge": {
  "kind": "",
  "name": "Repel the Corpus",
  "task": "Kill 150 Enemies"
 },
 "Zariman/ZarimanKillCorpusEasyChallenge": {
  "kind": "",
  "name": "Repel the Corpus",
  "task": "Kill 100 Enemies"
 },
 "Zariman/ZarimanKillCorpusHardChallenge": {
  "kind": "",
  "name": "Repel the Corpus",
  "task": "Kill 200 Enemies"
 },
 "Zariman/ZarimanKillCorpusVeryHardChallenge": {
  "kind": "",
  "name": "Repel the Corpus",
  "task": "Kill 250 Enemies"
 },
 "Zariman/ZarimanKillGrineerChallenge": {
  "kind": "",
  "name": "Assault the Grineer",
  "task": "Kill 150 Enemies"
 },
 "Zariman/ZarimanKillGrineerEasyChallenge": {
  "kind": "",
  "name": "Assault the Grineer",
  "task": "Kill 100 Enemies"
 },
 "Zariman/ZarimanKillGrineerHardChallenge": {
  "kind": "",
  "name": "Assault the Grineer",
  "task": "Kill 200 Enemies"
 },
 "Zariman/ZarimanKillGrineerVeryHardChallenge": {
  "kind": "",
  "name": "Assault the Grineer",
  "task": "Kill 250 Enemies"
 },
 "Zariman/ZarimanMobDefProtectShieldsChallenge": {
  "kind": "",
  "name": "Defend Console Shields",
  "task": "Keep Defense Targets shields intact"
 },
 "Zariman/ZarimanSurvivalAbove50Challenge": {
  "kind": "",
  "name": "Minimize Void Contamination",
  "task": "Use 5 Exolizers keeping meter below 50%"
 },
 "Zariman/ZarimanSurvivalAbove50EasyChallenge": {
  "kind": "",
  "name": "Minimize Void Contamination",
  "task": "Use 4 Exolizers keeping meter below 50%"
 },
 "Zariman/ZarimanSurvivalAbove50HardChallenge": {
  "kind": "",
  "name": "Minimize Void Contamination",
  "task": "Use 7 Exolizers keeping meter below 50%"
 },
 "Zariman/ZarimanSurvivalAbove50VeryHardChallenge": {
  "kind": "",
  "name": "Minimize Void Contamination",
  "task": "Use 9 Exolizers keeping meter below 50%"
 },
 "Zariman/ZarimanUseVoidRiftsChallenge": {
  "kind": "",
  "name": "Steal New Strength",
  "task": "Find and activate 1 Lohk Surges"
 },
 "Zariman/ZarimanUseVoidRiftsEasyChallenge": {
  "kind": "",
  "name": "Steal New Strength",
  "task": "Find and activate 1 Lohk Surges"
 },
 "Zariman/ZarimanUseVoidRiftsHardChallenge": {
  "kind": "",
  "name": "Steal New Strength",
  "task": "Find and activate 2 Lohk Surges"
 }
}
