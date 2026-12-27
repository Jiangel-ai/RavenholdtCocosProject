#!/usr/bin/env python3
"""Produce a self-contained, interactive offline HTML map logic preview for V11 scenario."""
from __future__ import annotations
import argparse,html,json
from pathlib import Path
import sys
from export_tiled_battle_v11 import export,load_json,ExportError

CSS='''
:root{font-family:system-ui,"Microsoft YaHei",sans-serif;color-scheme:dark;color:#e6e9f2;background:#151923}
*{box-sizing:border-box}body{margin:0 auto;max-width:1024px;padding:24px}
h1{font-size:22px;margin:0 0 8px}.small{color:#a9b3c6;font-size:13px}.head{display:flex;flex-wrap:wrap;gap:20px;justify-content:space-between;margin-bottom:24px}
fieldset{border:1px solid #3c4658;border-radius:10px;display:flex;gap:16px;flex-wrap:wrap;padding:10px 14px}
label{cursor:pointer;font-size:13px}.board{display:grid;grid-template-columns:repeat(var(--w),minmax(35px,1fr));border:2px solid #a8afc0;max-width:680px;aspect-ratio:var(--w)/var(--h)}
.cell{position:relative;border:1px solid #4f6359;background:#304e3d;min-height:40px;overflow:hidden;cursor:help}
.cell:nth-child(even){background:#345541}.cell .coord{position:absolute;left:4px;top:3px;font-size:10px;color:#bccbbf;opacity:.65}
.pill{position:absolute;display:flex;align-items:center;justify-content:center;font-weight:800;border:1px solid #f0f3ff;border-radius:7px;font-size:12px;box-shadow:0 2px 3px #0005}
.pill.block{inset:8px;background:#b8494f;color:white;z-index:2}
.pill.deploy{inset:4px;border:3px solid #68ccee;border-radius:6px;background:#18415d70;z-index:1}
.pill.unit{width:24px;height:24px;right:3px;top:3px;background:#2576c1;z-index:4}
.pill.unit.red{background:#ba4751}
.pill.object{width:18px;height:18px;left:3px;bottom:3px;background:#d9a23c;color:#17212a;z-index:5}
.hide-block .block,.hide-deploy .deploy,.hide-units .unit,.hide-interactables .object{display:none}
.legend{display:flex;gap:16px;flex-wrap:wrap;margin:20px 0;color:#b6c2d0;font-size:13px}
.legend b{color:#fff}.details{margin-top:14px;max-width:680px;border:1px solid #354050;border-radius:10px;background:#222b39;padding:14px 18px;min-height:85px;white-space:pre-line;font-size:13px}
code{color:#91dbef}
'''

def make_html(tmx:Path,base:Path,scenario_id:str):
    data,meta,layers=export(tmx,load_json(base),scenario_id)
    s=next(s for s in data['scenarios'] if s['id']==scenario_id)
    w,h=s['width'],s['height']
    blocked={(p['x'],p['y']) for p in s.get('blocked',[])}
    deployment={(p['x'],p['y']) for p in s.get('deployment',{}).get('allowedTiles',[])}
    unit_templates={t['id']:t.get('name',t['id']) for t in data.get('units',[])}
    units={}
    for u in s.get('units',[]):
        p=u['position'];units.setdefault((p['x'],p['y']),[]).append(u)
    objs={}
    for o in s.get('interactables',[]):
        p=o['position'];objs.setdefault((p['x'],p['y']),[]).append(o)
    cells=[]; data_for_click=[]
    for y in range(h):
        for x in range(w):
            p=(x,y); unit=units.get(p,[]);inter=objs.get(p,[])
            desc=[f'格子 ({x},{y})','不可通行' if p in blocked else '可通行', '蓝方可部署' if p in deployment else '非部署区']
            for u in unit: desc.append(f'单位：{u["instanceId"]} / {unit_templates.get(u["templateId"],u["templateId"])} / 阵营 {u["teamId"]}')
            for obj in inter: desc.append(f'交互：{obj["id"]} / {obj.get("name", "")}')
            tiles=[f'<span class="coord">{x},{y}</span>']
            if p in deployment:tiles.append('<span class="pill deploy" aria-label="部署区"></span>')
            if p in blocked:tiles.append('<span class="pill block">×</span>')
            if unit:
                u=unit[0]; team='red' if u['teamId']!='blue' else ''
                tiles.append(f'<span class="pill unit {team}">{"敌" if team else "我"}</span>')
            if inter:tiles.append('<span class="pill object">互</span>')
            desc_s='\n'.join(desc);data_for_click.append(desc_s)
            title=html.escape(desc_s,quote=True)
            cells.append(f'<div class="cell" role="button" tabindex="0" aria-label="{title}" title="{title}" data-index="{len(data_for_click)-1}">'+''.join(tiles)+'</div>')
    script=json.dumps(data_for_click,ensure_ascii=False).replace('<','\\u003c').replace('>','\\u003e').replace('&','\\u0026')
    sid=html.escape(scenario_id)
    return f'''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>V11 TileMap 关卡逻辑预览 - {sid}</title><style>{CSS}</style><body>
<div class="head"><div><h1>V11 · 关卡逻辑预览</h1><div class="small">{sid} · {w}×{h} 格 · 仅用于检查逻辑数据，非最终地图美术</div></div>
<fieldset><legend>显示图层</legend><label><input type="checkbox" checked data-layer="block"> 阻挡</label>
<label><input type="checkbox" checked data-layer="deploy"> 部署区</label>
<label><input type="checkbox" checked data-layer="units"> 单位</label>
<label><input type="checkbox" checked data-layer="interactables"> 交互点</label></fieldset></div>
<div class="board" style="--w:{w};--h:{h}">{''.join(cells)}</div>
<div class="legend"><span><b>×</b> 不可通行</span><span><b>蓝框</b> 部署区</span><span><b>我/敌</b> 单位</span><span><b>互</b> 交互对象</span></div>
<div class="details" id="details">点击任意格子查看坐标、单位 ID、部署和交互对象信息。</div>
<p class="small">生成工具只读取 TMX 和基础 JSON，不修改正式关卡。美术地图以 Cocos/Tiled 中实际效果为准。</p>
<script>const info={script};const display=document.getElementById('details');
for(const el of document.querySelectorAll('.cell')){{const show=()=>display.textContent=info[Number(el.dataset.index)];el.addEventListener('click',show);el.addEventListener('keydown',e=>{{if(e.key==='Enter'||e.key===' '){{e.preventDefault();show()}}}})}}
for(const el of document.querySelectorAll('input[data-layer]'))el.addEventListener('change',()=>document.body.classList.toggle('hide-'+el.dataset.layer,!el.checked));
</script></body></html>'''


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--tmx',type=Path,required=True);ap.add_argument('--base',type=Path,required=True)
    ap.add_argument('--scenario',required=True);ap.add_argument('--out',type=Path,required=True)
    args=ap.parse_args()
    try:
        result=make_html(args.tmx,args.base,args.scenario)
        args.out.parent.mkdir(parents=True,exist_ok=True)
        args.out.write_text(result,encoding='utf-8')
        print('[Tiled preview] created',args.out)
        return 0
    except (ExportError,ValueError,OSError) as e:
        print('[Tiled preview] FAIL',e,file=sys.stderr);return 1
if __name__=='__main__':sys.exit(main())
