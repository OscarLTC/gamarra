<p align="center">
  <img src="docs/banner.png" alt="Gamarra 3D: find stores in Lima's garment district by gallery, floor and stand" width="100%">
</p>

<p align="center">
  <a href="https://oscarltc.github.io/gamarra/"><img src="https://img.shields.io/badge/live-oscarltc.github.io%2Fgamarra-ffc98a" alt="Live site"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-ffc98a" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/React-19-61dafb" alt="React 19">
  <img src="https://img.shields.io/badge/Three.js-0.188-f2f1ee" alt="Three.js 0.188">
  <img src="https://img.shields.io/badge/Vite-8-646cff" alt="Vite 8">
</p>

Gamarra is Lima's garment district: blocks of multi-story galleries with small stores on every floor. A street address only gets you to the door. **Gamarra 3D** tells you the gallery, the floor and the stand, and shows them on a 3D map.

**[Open the map →](https://oscarltc.github.io/gamarra/)** The interface is in Spanish and designed for phones first.

## How it works

| 1. What are you looking for? | 2. Pick a store | 3. Get there | See it in 3D |
| :---: | :---: | :---: | :---: |
| <img src="docs/home.png" alt="Home screen with search and categories" width="200"> | <img src="docs/results.png" alt="Dress stores with their gallery, floor and stand" width="200"> | <img src="docs/directions.png" alt="Step-by-step directions to a store" width="200"> | <img src="docs/floor.png" alt="The store's floor highlighted inside its gallery" width="200"> |

## Features

- Search by garment, brand or gallery, and filter by the galleries with the most matches
- Directions in plain steps: which gallery, which floor, which stand
- 3D view of the district and of the store's floor, loaded only when you open it
- Saved list to check off stores as you visit them, kept in your browser with no account
- Local 3D editor to add and correct stores, and a phone mode to survey galleries on foot that keeps working offline

## Run locally

You need Node 20.19+ or 22.12+.

```bash
git clone https://github.com/OscarLTC/gamarra.git
cd gamarra
npm install
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the app with the local editor |
| `npm run phone` | Prints a QR code to open it on a phone over wifi, with permission to edit |
| `npm run deploy` | Builds the read-only public version in `site/` |
| `npm run deploy -- --push` | Also publishes it to the `gh-pages` branch |

## Project structure

- `src/Finder.jsx`: the public app (search, results, directions)
- `src/cityScene.js`: the Three.js city, shared by the map and the editor
- `src/Editor.jsx`, `src/WalkMode.jsx`: local editing tools, not available on the public site
- `scripts/api.js`: local API that saves to `data/`
- `scripts/*.py`: import of the city and the stores
- `data/gamarra.json`: stores, building corrections and photo credits
- `public/city.json`: buildings and streets

More detail in the [maintenance guide](docs/guia.md) (in Spanish).

## Data and credits

- **Map:** © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL. Building heights missing there are estimates.
- **Stores:** 376 entries, from [Todo Gamarra](https://todogamarra.com/stores) and OpenStreetMap. Just over half (203) have a floor so far, and some of those are inferred from the stand number and marked as probable. Stores move, so confirm before you go.
- **Photos:** Wikimedia Commons. The author and license of each one are listed under `credits` in `data/gamarra.json` and shown in the app.
- **Logos:** they belong to each brand and are used only to identify its store.

This is an independent project, not affiliated with the stores or galleries. To correct or remove an entry, [open an issue](https://github.com/OscarLTC/gamarra/issues).

## License

The code is under the [MIT license](LICENSE). It does not cover the map data, store data, photos or logos, which keep the terms of their sources listed above.
