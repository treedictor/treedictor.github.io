# Treedictor

Forecasting where forests are cleared next. Prototype, not public yet.

## How the site is built

- Plain HTML, CSS and JavaScript; no build framework. Map: MapLibre GL JS (copy in `vendor/`), background map from OpenFreeMap.
- Site code lives on `main`. Data files live on the `data` branch, which is replaced by one fresh commit on each update
  (so the history stays small). The data are produced on a research computing cluster and pushed with a deploy key.
- `.github/workflows/deploy.yml` copies the data into `data/`, encrypts every page with StatiCrypt (password from the
  repository secret `SITE_PASSWORD`) and deploys to GitHub Pages. It runs on pushes to `main`, by hand, and daily.
- Data files are not encrypted; only the pages are.

## Local preview

The map layer is a PMTiles file (`data/risk_2023.pmtiles`), read by HTTP range requests. Python's `http.server` does
not support range requests, so for a local preview read the published data instead: serve the folder
(`python -m http.server 8000`) and open http://localhost:8000/?data=https://treedictor.github.io/data/
