#!/usr/bin/env python3
"""Erzeugt fonts/praxura-sans-*.woff2: Plus Jakarta Sans (OFL, kein reservierter Name) mit schlankeren
Zwischengewichten. Nur die Gewichtsachse wird umgerechnet (avar), die Buchstabenformen bleiben unverändert.
Aufruf: python3 tools/schrift-fein.py  (braucht fonttools + brotli)"""
from pathlib import Path
from fontTools.ttLib import TTFont, newTable

# CSS-Gewicht -> tatsächlich gezeichnetes Gewicht. 400 bleibt: dünnerer Fließtext wird klein unscharf.
GEWICHTE = {400: 400, 500: 460, 600: 540, 700: 620}
QUELLEN = {'latin': '20yw', 'latin-ext': '40yyygA'}
fonts = Path(__file__).resolve().parent.parent / 'fonts'

for name, kennung in QUELLEN.items():
    schrift = TTFont(fonts / f'self_hosted_LDIoaomQNQcsA88c7O9yZ4KMCoOg4Ko{kennung}.woff2')
    achse = schrift['fvar'].axes[0]
    assert (achse.axisTag, achse.defaultValue, achse.maxValue) == ('wght', 400, 800) and 'avar' not in schrift
    schrift['avar'] = newTable('avar')
    schrift['avar'].segments = {'wght': {-1.0: -1.0, **{(k - 400) / 400: (v - 400) / 400 for k, v in GEWICHTE.items()}}}
    # avar verlangt 1 -> 1: Gewicht 800 bleibt deshalb unverändert.
    schrift['avar'].segments['wght'][1.0] = 1.0
    for eintrag in schrift['name'].names:
        if eintrag.nameID in (1, 4, 16):
            eintrag.string = 'Praxura Sans'
        elif eintrag.nameID in (6, 25):
            eintrag.string = 'PraxuraSans'
    schrift.flavor = 'woff2'
    schrift.save(fonts / f'praxura-sans-{name}.woff2')
