"""DEV1150: reproducible vector draft artwork; not final painted or rigged art."""
from pathlib import Path
import json, uuid, copy, cairosvg
root=Path(__file__).resolve().parents[1]; base=root/'assets/resources/ravenholdt/battle-art'; base.mkdir(exist_ok=True)
ns=uuid.UUID('63c967a4-5bc2-4ba1-bb83-fbd6c3a0a640')
def uid(p): return str(uuid.uuid5(ns,str(p.relative_to(root))))
def meta_dir(p):
    p.with_suffix('.meta').write_text(json.dumps(dict(ver='1.2.0',importer='directory',imported=True,uuid=uid(p),files=[],subMetas={},userData={}),indent=2)+'\n')
meta_dir(base)
template=json.loads((root/'assets/resources/battle-maps/story-0-1/background-hd.png.meta').read_text())
def save(name,body,w=256,h=256):
    p=base/(name+'.png'); p.parent.mkdir(exist_ok=True); meta_dir(p.parent) if p.parent!=base else None
    svg=f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">{body}</svg>'
    cairosvg.svg2png(bytestring=svg.encode(),write_to=str(p))
    m=copy.deepcopy(template); old=m['uuid']; new=uid(p); m=json.loads(json.dumps(m).replace(old,new).replace('background-hd',p.stem)); u=m['subMetas']['f9941']['userData']; u.update(width=w,height=h,rawWidth=w,rawHeight=h,trimType='none'); v=u['vertices']; v.update(rawPosition=[-w/2,-h/2,0,w/2,-h/2,0,-w/2,h/2,0,w/2,h/2,0],uv=[0,h,w,h,0,0,w,0],minPos=[-w/2,-h/2,0],maxPos=[w/2,h/2,0]); m['userData']['hasAlpha']=True; p.with_suffix('.png.meta').write_text(json.dumps(m,indent=2)+'\n')
palettes={'holy':'#9C8957','blood':'#842B40','abyss':'#34456D','fire':'#A34D28','bone':'#676C65','neutral':'#4D4748'}
for k,col in palettes.items():
    save('ground/'+k,f'<defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="{col}"/><stop offset="1" stop-color="#171321"/></linearGradient></defs><path d="M22 8H234L248 22V234L234 248H22L8 234V22Z" fill="url(#g)" stroke="#171321" stroke-width="8"/><g fill="none" stroke="#E7D3AC" opacity=".15" stroke-width="3"><circle cx="128" cy="128" r="83"/><path d="M128 37V219M37 128H219M64 64L192 192M192 64L64 192M46 220V92Q46 52 128 24Q210 52 210 92V220"/></g>')
save('frame/common','<path d="M27 17H229L239 27V229L229 239H27L17 229V27Z" fill="none" stroke="#BA9B65" stroke-width="3"/><path d="M18 48V19H48M208 19H238V48M18 208V238H48M208 238H238V208" fill="none" stroke="#E2C78E" stroke-width="4"/>')
# One motif per icon; compact symmetric engravings, not text glyphs.
motifs={
 'thorn':'M128 35V221M128 73L82 44L100 104L55 95L96 151L63 171L128 174L193 171L160 151L201 95L156 104L174 44L128 73',
 'broken_sword':'M102 202L155 145M84 188L126 225M106 209L89 226M118 178L148 148L142 132L173 102L165 89L205 42L210 81L177 122L181 136L151 166L134 160Z',
 'fang':'M64 48Q128 74 192 48L177 111Q154 190 130 218L139 130L128 104L117 130L126 218Q100 190 79 111Z',
 'drop':'M128 35Q170 92 185 129Q209 205 128 221Q47 205 71 129Q86 92 128 35Z',
 'shield':'M128 35L207 67V129Q202 185 128 222Q54 185 49 129V67Z M128 60V192M75 100H181',
 'cross':'M113 35H143V95H204V125H143V221H113V125H52V95H113Z',
 'gargoyle':'M128 82L100 55L77 92L35 53L48 142L78 172L91 143L107 206H149L165 143L178 172L208 142L221 53L179 92L156 55Z M108 112L120 122M148 112L136 122',
 'chain':'M102 47Q73 24 51 54L39 72Q24 98 48 119L92 155Q116 173 138 146L150 129 M154 209Q183 232 205 202L217 184Q232 158 208 137L164 101Q140 83 118 110L106 127 M91 165L165 91',
 'web':'M128 31V225M31 128H225M59 59L197 197M197 59L59 197M128 69L169 87L187 128L169 169L128 187L87 169L69 128L87 87Z M128 101L155 128L128 155L101 128Z',
 'nail':'M71 48L128 67L185 48L166 91L139 99L128 223L117 99L90 91Z',
 'raven':'M128 82L97 49L105 108L35 67L54 135L98 157L83 212L128 187L173 212L158 157L202 135L221 67L151 108L159 49Z M119 93L128 78L137 93',
 'rose':'M128 43Q174 43 174 91Q222 91 213 136Q204 177 165 165Q174 215 128 215Q82 215 91 165Q52 177 43 136Q34 91 82 91Q82 43 128 43Z M128 82L174 128L128 174L82 128Z',
 'candle':'M128 32Q88 92 128 109Q168 92 128 32Z M100 116H156V204H100Z M82 215H174M112 140V188',
 'chalice':'M62 50H194Q190 133 141 152V196L180 211H76L115 196V152Q66 133 62 50Z M78 75H178',
 'wing':'M128 200L105 146L42 115L26 47L84 79L112 109L128 146L144 109L172 79L230 47L214 115L151 146Z M47 83L103 120M209 83L153 120',
 'bat':'M128 72L109 50L104 92L27 55L41 137L76 128L92 174L128 148L164 174L180 128L215 137L229 55L152 92L147 50Z',
 'cat':'M80 89L65 36L114 70H142L191 36L176 89Q201 152 169 179L128 218L87 179Q55 152 80 89Z M91 125L114 132M165 125L142 132',
 'branch':'M128 222V60M128 160L67 107L42 60M67 107L40 121M128 117L186 69L214 36M186 69L210 94M128 190L185 146L211 120',
 'mirror':'M128 35L188 61L212 128L188 195L128 221L68 195L44 128L68 61Z M128 35L112 97L145 124L105 160L128 221M145 124L205 110M105 160L68 195'
}
for k,p in motifs.items():
    save('motif/'+k,f'<g fill="#B6B3A9" fill-opacity=".18" stroke="#171321" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"><path d="{p}"/></g><g fill="none" stroke="#DAD8CE" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"><path d="{p}"/></g><path d="{p}" fill="none" stroke="#777A79" stroke-width="2" stroke-dasharray="3 7"/>')
# Full-body draft sprites, 5 heads tall, feet at y=232; preserve portrait cues in color/hair/class silhouette.
heroes={ 'lorn':('#754047','#9BA3A9','#49332D','sword'), 'elia':('#353846','#D8D0B9','#DFCE9D','staff'), 'kai':('#713F48','#8E7352','#40312D','bow'), 'veil':('#4F6686','#CCC5AD','#79503A','book'), 'enemy':('#63504A','#777C80','#3C3430','axe') }
for k,(cape,armor,hair,weapon) in heroes.items():
    gear={'sword':'<path d="M157 170L190 47L196 40L199 51L171 174Z" fill="#CAD2D5"/><path d="M148 164L180 174" stroke="#B99B67" stroke-width="8"/>','staff':'<path d="M172 225L177 40" stroke="#B4A079" stroke-width="8"/><circle cx="177" cy="42" r="15" fill="#E9D8A3" stroke="#856D48" stroke-width="5"/>','bow':'<path d="M158 59Q211 126 158 201L166 131Z" fill="none" stroke="#BC9A65" stroke-width="6"/><path d="M158 59L158 201" stroke="#E0D3B3" stroke-width="2"/>','book':'<path d="M143 116L176 106L193 119V159L161 172L143 157Z" fill="#52413C" stroke="#D3BE88" stroke-width="4"/><path d="M161 121V166" stroke="#D3BE88" stroke-width="3"/>','axe':'<path d="M168 218L177 76" stroke="#947B55" stroke-width="8"/><path d="M177 75L205 60L214 103L176 110Z" fill="#9DA5A6" stroke="#4B4541" stroke-width="3"/>'}[weapon]
    extras='<path d="M100 65L92 107L108 112L111 65M142 65L151 107L137 112L131 65" fill="#DFCE9D"/>' if k=='elia' else ('<g transform="translate(18.6 7) scale(.85 .75)"><path d="M98 52H118V64H98ZM124 52H144V64H124ZM118 56H124" fill="none" stroke="#3A3030" stroke-width="3"/></g>' if k=='veil' else '')
    save('actor/'+k,f'<g stroke="#272126" stroke-width="3" stroke-linejoin="round"><path d="M94 79L62 207L112 199L157 209L148 79Z" fill="{cape}"/><path d="M102 153L94 228H115L125 175L133 228H153L144 153Z" fill="#45434A"/><path d="M91 218L116 218V232H84Z M132 218H154L163 232H131Z" fill="#29292D"/><path d="M98 79L85 88L73 142L86 158L104 108L110 147H143L149 108L164 152L178 143L163 89L147 79Z" fill="{armor}"/><path d="M104 82L144 82L148 142L139 159H109L100 142Z" fill="{armor}"/><path d="M105 85L124 111L144 85M104 135H144M108 151H140" fill="none" stroke="#615B56" stroke-width="4"/><path d="M104 141H145V150H104Z" fill="#5B4435"/><rect x="119" y="140" width="10" height="12" fill="#BA9B65"/><path d="M115 62H133V84H115Z" fill="#B18F78"/><g transform="translate(18.6 7) scale(.85 .75)"><path d="M102 39Q123 20 145 39V62Q142 82 124 83Q105 80 102 62Z" fill="#C5A48B"/><path d="M99 58L96 40Q103 23 124 25Q148 24 152 45L145 60L139 43L126 48L116 39L105 55Z" fill="{hair}"/><path d="M108 59L116 58M133 58L140 59M120 72L129 72" fill="none" stroke="#59443E" stroke-width="2"/></g>{extras}{gear}</g>',256,256)
# Four optional symmetrical ornaments: use two in header, two in side frames.
for k in ['gargoyle','rose','thorn','wing']:
    save('ornament/'+k,f'<g transform="translate(0 8)" fill="#6F6047" fill-opacity=".45" stroke="#C5A36A" stroke-width="5" stroke-linejoin="round"><path d="{motifs[k]}"/></g>')
# Rib-vault is the second structural motif, separate from rose-window motif.
save('ornament/vault','<g fill="none" stroke="#B99A63" stroke-width="5"><path d="M35 220V108Q35 57 128 27Q221 57 221 108V220M64 220V113Q64 78 128 49Q192 78 192 113V220M128 49V220M35 108L128 159L221 108"/></g>')
