# page67-site

The website of [Page67](https://page67.app), an Android ebook reader with falling sand.

Plain HTML and CSS served by GitHub Pages from `main` (root). The pages are generated and committed, so Pages serves
them as they are.

- `index.html` – the English landing page; `de/`, `el/`, `es/`, `fr/`, `id/`, `pt-br/`, `ro/`, `ru/`, `uk/` – the same
  page in the app's other nine languages, linked to each other with `hreflang`
- `src/` – what the pages are made from: `template.html`, `strings/<lang>.json` (one file per language, all with the
  same keys) and `build.py`
- `img/` – web images made from the Play store-listing captures in the app repository (`store-listing/<lang>`) and the
  self-hosted Google Play badges; `img/<lang>/` holds the screens that show app words, the og image and the badge for
  that language
- `js/sand.js` – the live sand along the bottom of the window (hand-written, not generated): a cut-down port of the
  app's falling-sand rules, dug with the mouse or a finger; a big "67" made of sand hangs at the top middle of the
  window on load and falls into the bank, and a section's number each time the section in view changes (after a fast scroll, only the section stopped on; at most one every 2.6 s). Tuning (colours, speeds, brush, number sizes) is in its `CONFIG` object; the
  bank's greatest height is the `--sand-h` CSS variable in `src/template.html`. It draws nothing while the
  sand is still, shows the static `img/sand.png` strip under `prefers-reduced-motion`, and the corner button hides it
  (remembered in `localStorage`). While the sand shows, `html` has the bank's bottom colour: Chrome on Android fills
  the strip under the gesture bar with it once its toolbars hide (`viewport-fit=cover` and safe-area insets cover
  browsers that draw the page there)
- `fonts/` – Literata (the app's reading font) as WOFF2 subsets per script, with its licence `OFL.txt`.
  The `unicode-range` of each `@font-face` in `src/template.html` must match the ranges the files were made with.
  Remake them from the app's `app/src/main/res/font/literata_{regular,bold}.ttf` with fonttools + brotli:
  `pyftsubset literata_regular.ttf --unicodes=<ranges> --layout-features='*' --flavor=woff2 --output-file=fonts/literata-regular<suffix>.woff2`
- `404.html`, `robots.txt`, `sitemap.xml` (generated, with every language's alternates)
- `<key>.txt` – the IndexNow key

## Changing the page

Edit `src/template.html` or `src/strings/*.json`, never the generated `index.html` files, then run

    python src/build.py

It rewrites every page and `sitemap.xml` (with today's `lastmod`). To remake the translated screenshots, og images and
badges as well (needs Pillow and the app repository next to this one):

    python src/build.py --listing ../page67/store-listing

The translations follow the store listings' terms and the app's informal register; like those, they are not
fluent-reviewed yet.

Preview locally with `python -m http.server 8000` in this folder, then open http://localhost:8000.

After publishing a change, tell Bing and Yandex through IndexNow (list the changed URLs):

    curl -X POST https://api.indexnow.org/indexnow -H "Content-Type: application/json" \
      -d '{"host":"page67.app","key":"06088b50b28ba579cd26fcf9ec8cc14f","urlList":["https://page67.app/"]}'
