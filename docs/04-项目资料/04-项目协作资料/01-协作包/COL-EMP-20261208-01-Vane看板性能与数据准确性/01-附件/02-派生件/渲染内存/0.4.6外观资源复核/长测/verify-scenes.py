"""Check presentation and render-mode identity at every observed soak checkpoint."""
import json

LOOKS = {'default': ('default', 'default'), 'builtin-stars': ('builtin-stars', 'starfield'),
         'fixture-filter': ('fixture-filter:1', 'image')}
VIEWPORTS = {'embedded': [1100, 760], 'standalone': [800, 1237]}


def verify(scenes, effect):
    expected = LOOKS[effect]
    count = 0
    for line in scenes:
        row = json.loads(line)
        if row.get('completed'):
            continue
        count += 1
        pages = row['surfaces']
        if row['appearance'] != effect or len(pages) != 2 or {page['scope'] for page in pages} != set(VIEWPORTS):
            raise ValueError(f'{effect}: wrong effect or surfaces at {row["time"]}')
        for page in pages:
            scope = page['scope']
            if ((page['selectedAppearance'], page['appearance']) != expected or page['viewport'] != VIEWPORTS[scope]
                    or page['dpr'] != 2 or page['visibility'] != 'visible' or page['motion'] != 'on'):
                raise ValueError(f'{effect}: unexpected display at {row["time"]} in {scope}')
    if count == 0:
        raise ValueError(f'{effect}: missing observations')
    return count
