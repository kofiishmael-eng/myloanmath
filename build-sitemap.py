#!/usr/bin/env python3
"""
Regenerates sitemap.xml from the site itself, and refuses to write one that
would be wrong.

Run this after adding or removing any page:

    python3 build-sitemap.py
    python3 build-sitemap.py --updated index.html loan-calculator.html --date YYYY-MM-DD
    python3 build-sitemap.py --check

Why generate rather than hand-edit: every sitemap error this site has had came
from a human editing the file. A noindex page was submitted twice, a retired
page that 301s was listed, and new pages were forgotten. All three are classes
of mistake a generator cannot make, because it reads the actual pages.

A URL is included only if ALL of these hold:
  - it is an .html file at the site root (embeds live in /embed/ and are excluded)
  - it does not carry <meta name="robots" content="noindex">
  - it is not the target of a 301 in netlify.toml
  - it is not an infrastructure file (404, Google verification)

The script also reports orphans. A page in the sitemap that nothing links to is
not an error Google will flag, but it is almost always an oversight, so it is
surfaced loudly rather than silently published.
"""
import argparse, datetime, pathlib, re, sys
import xml.etree.ElementTree as ET

SITE = pathlib.Path(__file__).resolve().parent
DOMAIN = 'https://myloanmath.com/'
SITEMAP_NS = {'s': 'http://www.sitemaps.org/schemas/sitemap/0.9'}

# Files that exist to serve a purpose other than being found in search.
INFRASTRUCTURE = {
    '404.html',                          # noindex by design
    'google9a6ccbbe2c218671.html',       # Search Console verification token
}

# Pages given a higher priority because they are entry points rather than leaves.
HUBS = {
    'index.html', 'financial-calculators.html', 'unit-converters.html',
    'everyday-math-calculators.html', 'all-calculators.html', 'blog.html',
}


def redirected_paths():
    """Anything the host 301s away from must not be advertised as a live URL."""
    toml = SITE / 'netlify.toml'
    if not toml.exists():
        return set()
    text = toml.read_text(encoding='utf-8')
    out = set()
    for m in re.finditer(r'from\s*=\s*"([^"]+)"', text):
        path = m.group(1)
        if path.startswith('/') and path.endswith('.html'):
            out.add(path.lstrip('/'))
    return out


def is_noindex(html):
    m = re.search(r'<meta\s+name=["\']robots["\']\s+content=["\']([^"\']+)', html, re.I)
    return bool(m and 'noindex' in m.group(1).lower())


def internal_links(html):
    return set(re.findall(r'href="([a-zA-Z0-9._-]+\.html)"', html))


def previous_lastmods(sitemap):
    """Preserve published dates; a local checkout's mtime is not a release date."""
    if not sitemap.exists():
        return {}
    root = ET.parse(sitemap).getroot()
    dates = {}
    for row in root.findall('s:url', SITEMAP_NS):
        loc = row.findtext('s:loc', namespaces=SITEMAP_NS)
        lastmod = row.findtext('s:lastmod', namespaces=SITEMAP_NS)
        if loc and lastmod:
            # Validate the date instead of silently propagating malformed metadata.
            dates[loc] = datetime.date.fromisoformat(lastmod)
    return dates


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--updated', nargs='+', default=[], metavar='PAGE',
                        help='Root .html pages whose substantive content changed')
    parser.add_argument('--date', type=datetime.date.fromisoformat,
                        help='Actual content release date (YYYY-MM-DD)')
    parser.add_argument('--check', action='store_true',
                        help='Validate the generated sitemap without writing')
    args = parser.parse_args(argv)
    if bool(args.updated) != bool(args.date):
        parser.error('--updated and --date must be provided together')
    sitemap = SITE / 'sitemap.xml'
    old_lastmods = previous_lastmods(sitemap)
    updated = set(args.updated)
    redirected = redirected_paths()
    pages, skipped = [], []
    link_targets = set()

    for p in sorted(SITE.glob('*.html')):
        html = p.read_text(encoding='utf-8')
        link_targets |= internal_links(html)

        if p.name in INFRASTRUCTURE:
            skipped.append((p.name, 'infrastructure')); continue
        if p.name in redirected:
            skipped.append((p.name, 'redirected in netlify.toml')); continue
        if is_noindex(html):
            skipped.append((p.name, 'noindex')); continue
        if not re.search(r'<link rel="canonical"', html):
            skipped.append((p.name, 'NO CANONICAL - fix before publishing')); continue

        # Only a verified, substantive release may change lastmod. Asset
        # fingerprint changes and checkout timestamps must not refresh dates.
        loc = DOMAIN if p.name == 'index.html' else DOMAIN + p.name
        lastmod = args.date if p.name in updated else old_lastmods.get(loc)
        pages.append((p.name, lastmod))

    unknown = updated - {name for name, _ in pages}
    if unknown:
        parser.error('updated pages must be indexable sitemap entries: ' + ', '.join(sorted(unknown)))

    # ---- orphan check -----------------------------------------------------
    orphans = [n for n, _ in pages if n != 'index.html' and n not in link_targets]

    # ---- write ------------------------------------------------------------
    lines = ['<?xml version="1.0" encoding="UTF-8"?>',
             '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for name, lastmod in pages:
        loc = DOMAIN if name == 'index.html' else DOMAIN + name
        priority = '1.0' if name == 'index.html' else ('0.9' if name in HUBS else '0.7')
        date_tag = f'<lastmod>{lastmod}</lastmod>' if lastmod else ''
        lines.append(f'  <url><loc>{loc}</loc>{date_tag}'
                     f'<priority>{priority}</priority></url>')
    lines.append('</urlset>')
    previous = sitemap.read_bytes() if sitemap.exists() else b''
    newline = '\r\n' if b'\r\n' in previous else '\n'
    generated = (newline.join(lines) + newline).encode('utf-8')

    # ---- report -----------------------------------------------------------
    print(f'sitemap.xml generated: {len(pages)} URLs')
    print(f'  excluded: {len(skipped)}')
    for name, why in skipped:
        marker = '  !! ' if 'NO CANONICAL' in why else '     '
        print(f'{marker}{name}  ({why})')

    if orphans:
        print(f'\n  ORPHANS - in the sitemap but linked from nowhere ({len(orphans)}):')
        for o in orphans:
            print('     ', o)
        print('  Link each of these from a hub or category page.')
        return 1

    print('\n  no orphans: every page is linked from at least one other page')
    if any(why.startswith('NO CANONICAL') for _, why in skipped):
        print('Refusing to publish while a page has a missing canonical.', file=sys.stderr)
        return 1
    if args.check:
        if previous != generated:
            print('Sitemap is stale; review and regenerate it.', file=sys.stderr)
            return 1
        print('Sitemap is up to date.')
    elif previous != generated:
        sitemap.write_bytes(generated)
        print('Sitemap written; unchanged lastmod dates preserved.')
    else:
        print('Sitemap already up to date.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
