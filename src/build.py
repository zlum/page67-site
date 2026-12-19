"""Builds index.html, every translated page and sitemap.xml from template.html and strings/*.json.

    python src/build.py                      # pages and sitemap only
    python src/build.py --listing <page67>/store-listing   # also remake the translated screenshots and og images

Run from anywhere; paths are relative to the site repo. Commit the generated files: GitHub Pages serves them as they are.
"""
import argparse
import datetime
import hashlib
import html
import json
import urllib.request
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent
SRC = SITE / "src"
BASE = "https://page67.app/"
PLAY = "https://play.google.com/store/apps/details?id=com.page67.reader"
BADGE = "https://play.google.com/intl/en_us/badges/static/images/badges/{}_badge_web_generic.png"
# Library shots end with the top of the cut-off "add books" tile; paint it out in the page background
TILE_TOP, PAGE_BG = 930, (247, 241, 227)
# The Literata file each language's text needs most (fonts/), preloaded; other files load as characters need them
FONT_FILE = {"el": "literata-regular-greek.woff2", "ru": "literata-regular-cyrillic.woff2",
             "uk": "literata-regular-cyrillic.woff2"}

# path, hreflang, og:locale, store-listing folder, badge code, Play hl, name in its own language
LANGS = [
    ("", "en", "en_US", "en-US", "en", "en", "English"),
    ("de", "de", "de_DE", "de-DE", "de", "de", "Deutsch"),
    ("el", "el", "el_GR", "el-GR", "el", "el", "Ελληνικά"),
    ("es", "es", "es_ES", "es-ES", "es", "es", "Español"),
    ("fr", "fr", "fr_FR", "fr-FR", "fr", "fr", "Français"),
    ("id", "id", "id_ID", "id", "id", "id", "Bahasa Indonesia"),
    ("pt-br", "pt-BR", "pt_BR", "pt-BR", "pt-br", "pt-BR", "Português (Brasil)"),
    ("ro", "ro", "ro_RO", "ro", "ro", "ro", "Română"),
    ("ru", "ru", "ru_RU", "ru-RU", "ru", "ru", "Русский"),
    ("uk", "uk", "uk_UA", "uk", "ua", "uk", "Українська"),
]
# Screens that show app words, so each language has its own capture
LOCAL_SHOTS = {"03-gem-shop": "gems", "05-library": "library", "06-free-books": "free-books",
               "07-reading-settings": "settings"}


def url_of(path):
    return BASE + (path + "/" if path else "")


def esc(s):
    return html.escape(s, quote=True)


def build_images(listing):
    from PIL import Image
    for path, _, _, folder, badge, *_ in LANGS:
        if not path:
            continue  # English images live in img/ and were made by the first site build
        out = SITE / "img" / path
        out.mkdir(parents=True, exist_ok=True)
        for src, name in LOCAL_SHOTS.items():
            im = Image.open(listing / folder / "captures" / f"{src}.png").convert("RGB")
            im = im.resize((540, round(im.height * 540 / im.width)), Image.LANCZOS)
            if name == "library":
                im.paste(PAGE_BG, (0, TILE_TOP, im.width, im.height))
            im.save(out / f"{name}.webp", "WEBP", quality=82, method=6)
        fg = Image.open(listing / folder / "graphics" / "feature-graphic.png").convert("RGB")
        fg.save(out / "og.jpg", "JPEG", quality=86, optimize=True, progressive=True)
        # Self-hosted badge, so the page makes no outside requests (img/google-play-badge.png for English)
        with urllib.request.urlopen(BADGE.format(badge)) as r:
            (out / "google-play-badge.png").write_bytes(r.read())
        print("images", path, sum(p.stat().st_size for p in out.iterdir()) // 1024, "KB")


def build_page(template, lang, strings):
    path, hreflang, og_locale, _, _, hl, native = lang
    root = "../" if path else ""
    url = url_of(path)
    alternates = [f'  <link rel="alternate" hreflang="{l[1]}" href="{url_of(l[0])}">' for l in LANGS]
    alternates.append(f'  <link rel="alternate" hreflang="x-default" href="{BASE}">')
    links = []
    for l in LANGS:
        current = ' aria-current="page"' if l is lang else ""
        links.append(f'      <a href="{root}{l[0] + "/" if l[0] else ""}" hreflang="{l[1]}" lang="{l[1]}"{current}>{esc(l[6])}</a>')
    ld = {
        "@context": "https://schema.org",
        "@type": "MobileApplication",
        "name": "Page67",
        "operatingSystem": strings["facts"][0],
        "applicationCategory": "EntertainmentApplication",
        "description": strings["ld_desc"],
        "url": url,
        "image": f"{BASE}img/{path + '/' if path else ''}og.jpg",
        "screenshot": f"{BASE}img/dig.webp",
        "inLanguage": [l[1] for l in LANGS],
        "installUrl": PLAY,
        "downloadUrl": PLAY,
        "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"},
    }
    play_url = PLAY if hl == "en" else f"{PLAY}&hl={hl}"
    values = {
        "html_lang": hreflang,
        "url": url,
        "root": root,
        "img": f"{root}img/{path + '/' if path else ''}",
        "og_locale": og_locale,
        "alternates": "\n".join(alternates),
        "json_ld": "  " + json.dumps(ld, ensure_ascii=False, indent=2).replace("</", "<\\/").replace("\n", "\n  "),
        "native_name": esc(native),
        "play_url": esc(play_url),
        "badge_src": f"{root}img/{path + '/' if path else ''}google-play-badge.png",
        "preload": (f'  <link rel="preload" href="{root}fonts/{FONT_FILE.get(hreflang, "literata-regular.woff2")}"'
                    ' as="font" type="font/woff2" crossorigin>\n'),
        "facts": "\n".join(f"        <li>{esc(f)}</li>" for f in strings["facts"]),
        "lang_links": "\n".join(links),
        # Changes with the script, so browsers fetch a new js/sand.js instead of a cached one
        "sand_v": hashlib.sha256((SITE / "js" / "sand.js").read_bytes()).hexdigest()[:10],
    }
    for key, value in strings.items():
        if isinstance(value, str):
            values.setdefault(key, esc(value))
    page = template
    for key, value in values.items():
        page = page.replace("{{" + key + "}}", value)
    if "{{" in page:
        raise SystemExit(f"{hreflang}: unfilled placeholder near {page[page.index('{{'):][:40]}")
    out = SITE / path / "index.html" if path else SITE / "index.html"
    out.parent.mkdir(exist_ok=True)
    out.write_text(page, encoding="utf-8", newline="\n")
    print("page", out.relative_to(SITE))


def build_sitemap():
    today = datetime.date.today().isoformat()
    alt = "".join(f'\n    <xhtml:link rel="alternate" hreflang="{l[1]}" href="{url_of(l[0])}"/>' for l in LANGS)
    alt += f'\n    <xhtml:link rel="alternate" hreflang="x-default" href="{BASE}"/>'
    urls = "".join(f"\n  <url>\n    <loc>{url_of(l[0])}</loc>\n    <lastmod>{today}</lastmod>{alt}\n  </url>"
                   for l in LANGS)
    (SITE / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n'
        '        xmlns:xhtml="http://www.w3.org/1999/xhtml">' + urls + "\n</urlset>\n",
        encoding="utf-8", newline="\n")
    print("sitemap.xml", len(LANGS), "URLs")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--listing", type=Path, help="the app repo's store-listing folder, to remake images")
    args = parser.parse_args()
    if args.listing:
        build_images(args.listing)
    template = (SRC / "template.html").read_text(encoding="utf-8")
    keys = None
    for lang in LANGS:
        strings = json.loads((SRC / "strings" / f"{lang[1]}.json").read_text(encoding="utf-8"))
        if keys is None:
            keys = set(strings)
        elif set(strings) != keys:
            raise SystemExit(f"{lang[1]}.json keys differ from en.json: {sorted(set(strings) ^ keys)}")
        build_page(template, lang, strings)
    build_sitemap()


if __name__ == "__main__":
    main()
