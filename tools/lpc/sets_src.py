#!/usr/bin/env python3
"""The old avatar pictures, each remade as an LPC look from the Stylist's items (Rowil 2026-12-12:
"recreate the old sprites into their lpc equivalents"). Writes lib/lpc/sets.json, which
lib/lpc/sets.ts reads. Ids and colours must exist in lib/lpc/wardrobe.json (checked here).

  python3 tools/lpc/sets_src.py
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

def L(skin,face,**wear):
    return {'skin':skin,'eyes':'brown','face':face,'wear':{k:{'id':a,'colour':b} for k,(a,b) in wear.items()}}
SB=dict(top=('clothes_tshirt_buttoned','white'),bottom=('legs_long_pants','black'),shoes=('shoes_basic_shoes','black'))
SG=dict(top=('clothes_tshirt_scoop','white'),bottom=('legs_plain_skirt','red'),socks=('socks_high_socks','white'),shoes=('shoes_basic_shoes','black'))
GL={'extra:facial_eyes':('facial_eyes_glasses','black')}
LO={'extra:lanyard':('lanyard','orange')}
LR={'extra:lanyard':('lanyard','red')}
SPORT_B=dict(top=('clothes_tshirt','white'),bottom=('legs_pants','red'),shoes=('shoes_basic_shoes','white'))
SCOUT=dict(top=('clothes_shortsleeve','tan'),bottom=('legs_shorts','tan'),socks=('socks_high_socks','green'))
SETS=[
 ('ssb1','Trainer Boy I',L('olive','head_b',hair=('hair_plain','black'),**LO,**SB)),
 ('ssb2','Trainer Boy II',L('bronze','head_b',hair=('hair_buzzcut','black'),**LO,**SB)),
 ('ssb3','Trainer Boy III',L('olive','head_b',hair=('hair_parted_3','black'),**GL,**LO,**SB)),
 ('ssb4','Trainer Boy IV',L('bronze','head_b',hair=('hair_side_parted_w_bangs','black'),**GL,**LO,**SB)),
 ('ssb5','Trainer Boy V',L('bronze','head_b',hair=('hair_spiked_liberty2','black'),**SPORT_B)),
 ('ssb6','Trainer Boy VI',L('brown','head_b',hair=('hair_plain','black'),top=('clothes_tshirt','red'),bottom=('legs_pants','red'),shoes=('shoes_basic_shoes','white'))),
 ('ssg1','Trainer Girl I',L('bronze','head_a',hair=('hair_curly_long','black'),**LR,**SG)),
 ('ssg2','Trainer Girl II',L('olive','head_a',hair=('hair_bob','black'),**LR,**SG)),
 ('ssg3','Trainer Girl III',L('olive','head_a',hair=('hair_bob_side_part','black'),**GL,**LR,**SG)),
 ('ssg4','Trainer Girl IV',L('olive','head_a',hair=('hair_xlong_wavy','black'),**GL,**LR,**SG)),
 ('ssg5','Trainer Girl V',L('olive','head_a',hair=('hair_high_ponytail','black'),**SPORT_B)),
 ('ssg6','Trainer Girl VI',L('bronze','head_a',hair=('hair_wavy','dark_brown'),**SPORT_B)),
 ('bsp1','Rare Boy Portrait I',L('olive','head_b',hair=('hair_plain','dark_brown'),hat=('hat_bonnie','brown'),**SCOUT,shoes=('shoes_basic_boots','brown'),**{'extra:neck':('neck_bowtie_2','green')})),
 ('bsp2','Rare Boy Portrait II',L('olive','head_b',hair=('hair_plain','black'),**SCOUT,shoes=('shoes_basic_shoes','brown'),**{'extra:neck':('neck_bowtie_2','green')})),
 ('gsp1','Rare Girl Portrait I',L('bronze','head_a',hair=('hair_ponytail2','dark_brown'),hat=('bandana_bandana','green'),top=('clothes_tshirt','green'),bottom=('legs_plain_skirt','green'),socks=('socks_high_socks','green'),shoes=('shoes_basic_shoes','brown'),**{'extra:neck':('neck_bowtie_2','yellow')})),
 ('gsp2','Rare Girl Portrait II',L('olive','head_a',hair=('hair_high_ponytail','black'),top=('clothes_tshirt','teal'),bottom=('legs_plain_skirt','teal'),socks=('socks_high_socks','green'),shoes=('shoes_basic_shoes','brown'),**{'extra:neck':('neck_bowtie_2','yellow')})),
 ('premium_boy2','Legendary Boy',L('bronze','head_b',hair=('hair_plain','black'),**{'extra:facial_eyes':('facial_eyes_glasses','yellow'),'extra:cape':('cape_solid','red')},**SB)),
 ('premium_girl1','Legendary Girl',L('bronze','head_a',hair=('hair_relm_w_ponytail','dark_brown'),hat=('headcover_thick_headband','yellow'),**SPORT_B)),
 ('dynokid','Dynokid',L('olive','head_b',hat=('hat_hood','orange'),**GL,**LO,top=('clothes_tshirt_buttoned','white'),bottom=('legs_long_pants','brown'),shoes=('shoes_basic_shoes','black'))),
 ('purplegirl','Purple Girl',L('light','head_a',hair=('hair_bob','purple'),**GL,**LO,top=('clothes_tshirt_buttoned','lavender'),bottom=('legs_long_pants','lavender'),shoes=('shoes_basic_shoes','black'))),
 ('blondegirl','Blonde Girl',L('light','head_a',hair=('hair_wavy','blonde'),**GL,**LO,top=('clothes_shortsleeve','green'),bottom=('legs_long_pants','black'),shoes=('shoes_basic_shoes','black'))),
 ('outdoorgirl','Outdoor Girl',L('olive','head_a',hair=('hair_bob','chestnut'),hat=('bandana_bandana','green'),top=('clothes_tshirt','white'),vest=('vest_open','teal'),bottom=('legs_shorts','tan'),shoes=('shoes_basic_boots','brown'))),
 ('shaggyboy','Shaggy Boy',L('olive','head_b',hair=('hair_halfmessy','dark_brown'),**GL,**LO,**SB)),
 ('spikyboy','Spiky Boy',L('olive','head_b',hair=('hair_spiked_liberty2','blonde'),**GL,top=('clothes_original_sleeveless','black'),bottom=('legs_long_pants','purple'),shoes=('shoes_basic_shoes','black'))),
 ('vestboy','Vest Boy',L('bronze','head_b',hair=('hair_spiked_liberty2','dark_brown'),top=('clothes_tshirt','gray'),vest=('vest_open','orange'),bottom=('legs_long_pants','forest'),shoes=('shoes_basic_boots','brown'))),
]
SAME={'orig_1':'outdoorgirl','orig_2':'blondegirl','orig_3':'vestboy','orig_4':'spikyboy','orig_5':'shaggyboy','orig_6':'purplegirl'}


def encode(look):
    """The same string as encodeLook in lib/lpc/look.ts."""
    wear = sorted(f"{w['id']}.{w['colour']}" for w in look['wear'].values())
    return '~'.join(['1', look['skin'], look['eyes'], look['face'], *wear])


if __name__ == '__main__':
    items = {i['id']: i for i in json.loads((ROOT / 'lib/lpc/wardrobe.json').read_text())['items']}
    for pic, _, look in SETS:
        for w in look['wear'].values():
            it = items[w['id']]
            colours = it['slots'][0]['colours'] if it['slots'] else it['variants']
            assert w['colour'] in colours, (pic, w, colours)
    out = {'note': 'Each old avatar picture remade as an LPC look (Rowil 2026-12-12). Made by tools/lpc/sets_src.py.',
           'sets': [{'pic': p, 'name': n, 'look': encode(l)} for p, n, l in SETS], 'same': SAME}
    (ROOT / 'lib/lpc/sets.json').write_text(json.dumps(out, indent=1) + '\n')
    print(len(SETS), 'sets')
