"""M2-3 non-release test pack: preserves all sixteen source approval labels.
Run generate_ravenholdt_m1_devpack.py and generate_ravenholdt_m22_devpack.py first.
"""
import copy
import json
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
RES = ROOT / 'assets/resources/ravenholdt'

def main():
    pack = json.loads((RES/'m22-development-battle.json').read_text())
    pack['contentVersion'] = 'rh-m23-no-hit-dodge-casterless-dot-immunity-20261123-dev'
    template = next(e for e in pack['effects'] if e['id']=='rh.effect.lorn.guard')
    for effect_id,stack_mode in [('rh.m23.immunity.unique','unique_refresh'),
                                 ('rh.m23.immunity.independent','independent')]:
        effect = copy.deepcopy(template)
        effect.update(id=effect_id, category='buff',tags=['special.immunity','dev_only'],
                      duration={'clock':'round_end','value':3,'startPolicy':'next_eligible'},
                      stacking={'mode':stack_mode,'scope':'global','maxStacks':1,'refresh':'reset'},
                      grantReactionIds=[],damageImmunity={'hitCharges':3})
        pack['effects'].append(effect)
    (RES/'m23-development-battle.json').write_text(json.dumps(pack,ensure_ascii=False,indent=2)+'\n')
    old = json.loads((RES/'m22-skill-approval-status.json').read_text())
    matrix = {'ruleset':'rh-m23-development-only',
              'approval':'NOT_RELEASE',
              'skillLevels':'Only source level-1 entries exist; no higher-level coefficients are authorized',
              'skills':[dict(skillId=row['skillId'],sourceName=row['sourceName'],
                            sourceStatus=row['sourceStatus'],level1Available=True,
                            higherLevelApproved=False,developmentOnly=True)
                        for group in old['skills'].values() for row in group],
              'testEffects':['rh.m23.immunity.unique','rh.m23.immunity.independent']}
    (RES/'m23-skill-growth-approval.json').write_text(json.dumps(matrix,ensure_ascii=False,indent=2)+'\n')
    print('RAVENHOLDT_M23_GENERATED',len(matrix['skills']))
if __name__ == '__main__': main()
