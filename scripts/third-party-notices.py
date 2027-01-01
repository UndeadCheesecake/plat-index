#!/usr/bin/env python3
"""Builds THIRD_PARTY_NOTICES.txt: the licenses of everything that is shipped inside the app.

Usage: third-party-notices.py            (from anywhere; after `pnpm install`)

Rust crates come from `cargo metadata` for the Linux and Windows builds, without build-only and
test-only ones; npm packages from package.json's dependencies. Each license text is the package's
own file, printed once per distinct text. A crate that ships no such file gets its license's
standard text with the authors it names. Data, models and WebView2Loader.dll are listed by hand in
scripts/notices/. Run it again after changing dependencies.
"""
import json, os, re, subprocess

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
HAND = os.path.join(ROOT, 'scripts', 'notices')
TARGETS = ['x86_64-unknown-linux-gnu', 'x86_64-pc-windows-gnu']
IS_LICENSE = re.compile(r'^(licen[sc]e|copying|notice|unlicense|copyright)', re.I)


def read(path):
    with open(path, encoding='utf-8', errors='replace') as fh:
        return '\n'.join(l.rstrip() for l in fh.read().replace('\r', '').strip('\n').split('\n'))


def license_files(folder):
    found = []
    for name in sorted(os.listdir(folder)):
        path = os.path.join(folder, name)
        if IS_LICENSE.match(name):
            if os.path.isdir(path):
                found += [read(os.path.join(path, n)) for n in sorted(os.listdir(path)) if os.path.isfile(os.path.join(path, n))]
            elif not name.endswith(('.rs', '.html', '.js')):
                found.append(read(path))
    return [t for t in found if len(t) > 40]


def shipped_crates():
    crates = {}
    for target in TARGETS:
        meta = json.loads(subprocess.run(
            ['cargo', 'metadata', '--format-version', '1', '--locked', '--filter-platform', target],
            cwd=os.path.join(ROOT, 'src-tauri'), check=True, capture_output=True, text=True).stdout)
        packages = {p['id']: p for p in meta['packages']}
        nodes = {n['id']: n for n in meta['resolve']['nodes']}
        todo, seen = [meta['resolve']['root']], set()
        while todo:
            at = todo.pop()
            if at in seen:
                continue
            seen.add(at)
            todo += [d['pkg'] for d in nodes[at]['deps'] if any(k['kind'] is None for k in d['dep_kinds'])]
        for i in seen - {meta['resolve']['root']}:
            crates[i] = packages[i]
    return sorted(crates.values(), key=lambda p: (p['name'], p['version']))


def shipped_npm():
    with open(os.path.join(ROOT, 'package.json'), encoding='utf-8') as fh:
        todo = [(name, os.path.join(ROOT, 'node_modules')) for name in json.load(fh)['dependencies']]
    out = {}
    while todo:
        name, base = todo.pop()
        folder = os.path.realpath(os.path.join(base, name))
        with open(os.path.join(folder, 'package.json'), encoding='utf-8') as fh:
            pkg = json.load(fh)
        if (name, pkg['version']) in out:
            continue
        out[name, pkg['version']] = (pkg, folder)
        # pnpm puts a package's own dependencies beside it.
        siblings = folder[:-len(name) - 1]
        todo += [(dep, siblings) for dep in pkg.get('dependencies', {})]
    return [out[k] for k in sorted(out)]


def fallback(license_id, authors):
    """The standard text for a package that ships none: the first license of its choice we have."""
    choices = re.split(r'\s+OR\s+|/', (license_id or '').replace('(', '').replace(')', ''))
    who = ', '.join(re.sub(r'\s*<[^>]*>', '', a) for a in authors) or 'the package authors'
    for choice in ['MIT', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'MPL-2.0']:
        if choice in [c.strip() for c in choices]:
            return read(os.path.join(HAND, choice + '.txt')).replace('<COPYRIGHT HOLDERS>', who)
    raise SystemExit(f'no license text for {license_id}')


texts = {}


def add(label, found):
    for text in found:
        texts.setdefault(re.sub(r'\s+', ' ', text), (text, []))[1].append(label)


for p in shipped_crates():
    add(f"{p['name']} {p['version']} ({p['license']})",
        license_files(os.path.dirname(p['manifest_path'])) or [fallback(p['license'], p['authors'])])
for pkg, folder in shipped_npm():
    author = pkg.get('author') or []
    author = author.get('name') if isinstance(author, dict) else author
    add(f"{pkg['name']} {pkg['version']} (npm, {pkg['license']})",
        license_files(folder) or [fallback(pkg['license'], [author] if author else [])])

add("PaddleOCR's en_PP-OCRv5_mobile_rec model (Apache-2.0)", [read(os.path.join(HAND, 'Apache-2.0.txt'))])

RULE = '=' * 78
parts = [read(os.path.join(HAND, 'intro.txt'))]
for text, users in sorted(texts.values(), key=lambda t: t[1][0].lower()):
    parts.append(f"{RULE}\nUsed by: {', '.join(users)}\n{RULE}\n\n{text}")
with open(os.path.join(ROOT, 'THIRD_PARTY_NOTICES.txt'), 'w', encoding='utf-8') as fh:
    fh.write('\n\n'.join(parts) + '\n')
print(f'{sum(len(u) for _, u in texts.values())} uses of {len(texts)} license texts')
