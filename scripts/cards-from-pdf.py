"""Parse pdftotext -raw output of the COOK OFF recipe-card PDF into CSV rows.
usage: pdftotext -raw cards.pdf cards.txt && python3 scripts/cards-from-pdf.py cards.txt data/cards.csv
"""
import csv, re, sys

lines = [l.rstrip() for l in open(sys.argv[1], encoding='utf-8')]
cards, i, n = [], 0, len(lines)
CHAIN_HDR = 'R E C I P E'
while i < n:
    # a card starts with: name, TAGS line, T<n>, [🔔], RECIPE header
    if i + 2 < n and re.fullmatch(r'T[123]', lines[i + 2].strip()) and re.fullmatch(r"[A-Z, ]+", lines[i + 1].strip()):
        name, tags, tier = lines[i].strip(), [t.strip() for t in lines[i + 1].split(',')], int(lines[i + 2].strip()[1])
        j, bell = i + 3, False
        # the plain PnP sheet has a "RECIPE — COOK THE CHAIN" header; the illustrated one goes straight to the chain
        STEP_LINE = r'(Prep|Heat|Pass|Oven|Cold|\+\w+)( → (Prep|Heat|Pass|Oven|Cold|\+\w+))*'
        while not lines[j].startswith(CHAIN_HDR) and not re.fullmatch(STEP_LINE, lines[j].strip()):
            if '🔔' in lines[j]: bell = True
            j += 1
        if lines[j].startswith(CHAIN_HDR): j += 1
        chain = []
        while not re.match(r'^\$\d+ \d+$', lines[j].strip()):
            chain += [s.strip() for s in lines[j].split('→') if s.strip()]
            j += 1
        money, vp = map(int, lines[j].strip()[1:].split())
        j += 1
        assert lines[j].strip() == 'MONEY POINTS', lines[j]
        j += 1
        assert lines[j].strip() == 'STATION GATE', lines[j]
        gate = lines[j + 1].strip(); j += 2
        m = re.match(r'COMBO · ([A-Z-]+)', lines[j].strip()); assert m, lines[j]
        ctype = m.group(1); j += 1
        text = []
        while not re.match(r'^×\d+$', lines[j].strip()):
            if '🔔' in lines[j]: bell = True
            text.append(lines[j].strip()); j += 1
        copies = int(lines[j].strip()[1:])
        cards.append(dict(name=name, tier=tier, tags='|'.join(tags), chain='|'.join(chain), money=money, vp=vp,
                          gate=gate, bell=int(bell), combo_type=ctype, combo_text=re.sub(r'(\w)- (\w)', r'\1-\2', ' '.join(text)), copies=copies))
        i = j + 1
    else:
        i += 1

with open(sys.argv[2], 'w', newline='', encoding='utf-8') as f:
    w = csv.DictWriter(f, fieldnames=list(cards[0].keys()))
    w.writeheader(); w.writerows(cards)
print(len(cards), 'cards;', sum(c['copies'] for c in cards), 'copies')
