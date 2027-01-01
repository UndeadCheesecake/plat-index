# Credits

Plat Index is made by UndeadCheesecake, vibe-coded with Claude. It stands on the work below. The full license
texts are in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).

## The game

Warframe, its names, texts, emblems and pictures belong to **Digital Extremes Ltd.** They are used here in a free,
unofficial fan project that Digital Extremes doesn't make, endorse or approve. The live world state comes from
Digital Extremes' public feed.

## Data

| From | Used for | License |
|---|---|---|
| [warframe-items](https://github.com/WFCD/warframe-items), WFCD | Item names, categories, drop places, relic contents, picture names | MIT |
| [warframe-worldstate-data](https://github.com/WFCD/warframe-worldstate-data), WFCD | Names of missions, nodes and challenges | MIT |
| [warframe-drop-data](https://github.com/WFCD/warframe-drop-data), WFCD | Drop chances | MIT |
| [warframestat.us](https://warframestat.us/), WFCD | Backup for the world state, daily average prices, item pictures | Online service |
| [warframe-public-export-plus](https://github.com/calamity-inc/warframe-public-export-plus), Calamity, Inc. | Recipes, syndicate offers, English names | MIT |
| [browse.wf](https://browse.wf/), Calamity, Inc. | Arbitration schedule, Circuit weeks, some bounties, item pictures | MIT |
| [arbi.guide](https://arbi.guide/), the Arbitration Goons | Arbitration ranks, through browse.wf | Through browse.wf |
| [warframe.market](https://warframe.market/) | Prices, and selling if you sign in | Online service |
| [Warframe wiki](https://wiki.warframe.com/) and its editors | Natahgasa's stock, Railjack Spy rewards, quest order and rewards, Circuit rewards, some pictures | Text CC BY-NC-SA 3.0 |

## Reading the screen

| From | Used for | License |
|---|---|---|
| [ocrs](https://github.com/robertknight/ocrs) and [rten](https://github.com/robertknight/rten), Robert Knight | Finding text in a picture, running the models | MIT or Apache-2.0 |
| [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR), through [oar-ocr](https://github.com/GreatV/oar-ocr) | The model that reads the letters | Apache-2.0 |
| [HierText](https://github.com/google-research-datasets/hiertext) | What the text finding model was trained on | CC BY-SA 4.0 |

## Built with

[Tauri](https://tauri.app/), [React](https://react.dev/), [Rust](https://www.rust-lang.org/),
[Vite](https://vite.dev/) and the libraries listed in THIRD_PARTY_NOTICES.txt.

## What the license covers

The code written for Plat Index is under the GNU General Public License, version 3 ([LICENSE](LICENSE)). It doesn't
cover:

- Digital Extremes' names, texts and artwork, including the emblem outlines in `src/data/sigils.json`
- the data files in `src/data` that come from the sources above, and the two models in `src-tauri/resources/ocr`,
  which keep their own licenses
- what was compiled from the Warframe wiki, whose text is for non-commercial use only

As an additional permission under section 7 of the GPL, you may combine the code with those files and share the
result, as long as you follow the terms of each of them.
