# page67-site

The website of [Page67](https://page67.app), an Android ebook reader with falling sand.

Plain HTML and CSS served by GitHub Pages from `main` (root); no build step.

- `index.html` – the landing page
- `img/` – web images made from the Play store-listing captures in the app repository (`store-listing/en-US`) and the self-hosted Google Play badge
- `fonts/` – Literata (the app's reading font) subset to Latin as WOFF2, with its licence `OFL.txt`
- `404.html`, `robots.txt`, `sitemap.xml`

Preview locally with `python -m http.server 8000` in this folder, then open http://localhost:8000.
When a page changes, update its `lastmod` in `sitemap.xml`.
