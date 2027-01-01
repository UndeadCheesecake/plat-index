#!/usr/bin/env python3
"""Builds src/data/sigils.json: a 32x32 shape of each syndicate's emblem.

The game's Profile > Syndicates screen shows no syndicate names, only each one's emblem above
its rank and standing, so the app tells the cards apart by the emblem's outline. The pictures
come from the Warframe wiki (wiki.warframe.com, CC BY-NC-SA 3.0): the files themselves under /images/,
which the wiki's robots.txt allows (it closes Special: pages, api.php and ?action= addresses), one
request at a time with a pause. Only the outline is kept.

    python3 scripts/sigils.py            # fetch, then build
    python3 scripts/sigils.py /tmp/sig   # build from pictures already saved there
"""
import io, json, os, sys, time, urllib.parse, urllib.request
import numpy as np
from PIL import Image

N = 32
FILES = {
    'steel': 'SteelMeridianSigil(SxWhite).png',
    'hexis': 'ArbitersofHexisSigil(SxWhite).png',
    'suda': 'CephalonSudaSigil(SxWhite).png',
    'perrin': 'PerrinSequenceSigil(SxWhite).png',
    'veil': 'RedVeilSigil(SxWhite).png',
    'loka': 'NewLokaSigil(SxWhite).png',
}

def norm(m):
    ys, xs = np.nonzero(m)
    m = m[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    h, w = m.shape
    s = max(h, w)
    pad = np.zeros((s, s), bool)
    pad[(s - h) // 2:(s - h) // 2 + h, (s - w) // 2:(s - w) // 2 + w] = m
    return np.array(Image.fromarray(pad.astype(np.uint8) * 255).resize((N, N), Image.BILINEAR)) > 100

def picture(name, local):
    if local:
        return Image.open(os.path.join(local, name))
    url = 'https://wiki.warframe.com/images/' + urllib.parse.quote(name)
    req = urllib.request.Request(url, headers={'User-Agent': 'PlatIndex-data-build/1.0'})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = r.read()
    time.sleep(3)
    return Image.open(io.BytesIO(data))

def main():
    local = sys.argv[1] if len(sys.argv) > 1 else None
    out = {}
    for sid, name in FILES.items():
        m = norm(np.array(picture(name, local).convert('RGBA'))[:, :, 3] > 128)
        out[sid] = ['%08x' % int(''.join('1' if b else '0' for b in row), 2) for row in m]
    path = os.path.join(os.path.dirname(__file__), '..', 'src', 'data', 'sigils.json')
    with open(path, 'w') as f:
        json.dump(out, f, indent=1)
        f.write('\n')

main()
