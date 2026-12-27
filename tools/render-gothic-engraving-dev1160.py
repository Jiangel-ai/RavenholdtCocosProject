"""DEV1160: deterministic, replaceable 256px engraving artwork. Only writes
existing ground/motif/frame/ornament PNGs; never writes actor or .meta files.
Requires CairoSVG and Pillow. --out can point to a separate review directory.
"""
from pathlib import Path
import argparse, math, random, io
import cairosvg
from PIL import Image
ROOT=Path(__file__).resolve().parents[1]/'assets/resources/ravenholdt/battle-art'
P=argparse.ArgumentParser();P.add_argument('--out',type=Path,default=ROOT);args=P.parse_args()
OUT=args.out
PALETTES={'holy':('#9C8957','#FFF3D1'),'blood':('#842B40','#EDB4B7'),'abyss':('#34456D','#BBD6EB'),'fire':('#A34D28','#FFD1A0'),'bone':('#676C65','#E4E3D7'),'neutral':('#4D4748','#E4E3D7')}
def path(d,fill='none',stroke='none',w=1,extra=''):
 return f'<path d="{d}" fill="{fill}" stroke="{stroke}" stroke-width="{w}" stroke-linejoin="round" stroke-linecap="round" {extra}/>'
def ellipse(x,y,rx,ry,fill='none',stroke='none',w=1,extra=''):
 return f'<ellipse cx="{x}" cy="{y}" rx="{rx}" ry="{ry}" fill="{fill}" stroke="{stroke}" stroke-width="{w}" {extra}/>'
def circle(x,y,r,fill='none',stroke='none',w=1,extra=''):
 return ellipse(x,y,r,r,fill,stroke,w,extra)
def transform(s,t): return f'<g transform="{t}">{s}</g>'
def linear(id,a,b,c): return f'<linearGradient id="{id}" x1="0" y1="0" x2=".85" y2="1"><stop stop-color="{a}"/><stop offset=".46" stop-color="{b}"/><stop offset="1" stop-color="{c}"/></linearGradient>'
DEFS=linear('metal','#F4F2E9','#B8B9B5','#777D7D')+linear('bronze','#F0D39B','#A68450','#5E4832')
def render(name,body,defs=''):
 p=OUT/(name+'.png'); p.parent.mkdir(parents=True,exist_ok=True)
 if OUT==ROOT: assert p.exists() and p.with_suffix('.png.meta').exists(),p
 svg=f'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><defs>{DEFS}{defs}</defs>{body}</svg>'
 im=Image.open(io.BytesIO(cairosvg.svg2png(bytestring=svg.encode(),output_width=768,output_height=768))).convert('RGBA').resize((256,256),Image.Resampling.LANCZOS)
 im.save(p,optimize=True)
# Dark, beveled ground with restrained ecclesiastical geometry. The approved color
# is an exact gradient stop, never a functional color. Noise is deterministic.
plate='M30 8H226L248 30V226L226 248H30L8 226V30Z'
for i,(k,(base,light)) in enumerate(PALETTES.items()):
 rng=random.Random(116000+i)
 flecks=''.join(circle(rng.randrange(16,241),rng.randrange(16,241),rng.choice([.45,.7,1.1]),light,extra=f'opacity="{rng.uniform(.05,.20):.2f}"') for _ in range(760))
 rose=circle(128,128,85,'none',light,2)+circle(128,128,68,'none',light,1.5)
 for a in range(0,360,45):
  rose+=transform(path('M128 128Q91 90 128 54Q165 90 128 128','none',light,2),'rotate(%s 128 128)'%a)
 rib=path('M32 226V102Q32 53 128 22Q224 53 224 102V226M49 219V108Q49 68 128 39Q207 68 207 108V219','none',light,2)
 defs=f'<radialGradient id="ground" cx=".5" cy=".39" r=".72"><stop stop-color="{base}"/><stop offset=".49" stop-color="{base}"/><stop offset="1" stop-color="#171321"/></radialGradient><clipPath id="plate"><path d="{plate}"/></clipPath>'
 render('ground/'+k,path(plate,'url(#ground)','#171321',7)+f'<g clip-path="url(#plate)">{flecks}<g opacity=".15">{rose+rib}</g></g>'+path('M34 17H222L239 34V222L222 239H34L17 222V34Z','none',light,1.6,'opacity=".28"'),defs)
# Main engraved silhouettes, individually designed rather than relying on tiny glyphs.
# Fine hatching is clipped to the metal silhouette; heavy outline and broad highlights
# survive 20px status badges as well as 80px skills.
shapes={
 'thorn':('M128 31L146 70L137 99L181 72L205 80L169 123L141 137L183 139L215 169L170 171L137 158L138 218L128 229L118 218L119 158L86 171L41 169L73 139L115 137L87 123L51 80L75 72L119 99L110 70Z','M128 47V211M69 85L128 130L187 85M61 163L128 145L195 163'),
 'broken_sword':('M46 178L67 159L92 184L132 142L122 124L145 101L137 87L195 29L224 30L222 60L181 105L190 119L157 153L144 148L104 196L127 218L109 235L83 209L62 231L45 214L67 193Z','M98 185L137 143M155 129L174 108M151 85L207 40L198 63L163 99M57 208L80 185M65 217L87 195'),
 'fang':('M58 44Q80 52 102 46Q124 66 113 96Q105 145 82 210L69 225Q83 148 57 105Q45 80 58 44Z M154 46Q176 52 198 44Q211 80 199 105Q173 148 187 225L174 210Q151 145 143 96Q132 66 154 46Z','M72 65Q94 85 83 139M184 65Q162 85 173 139'),
 'drop':('M128 29C115 64 65 110 63 156C61 195 90 225 128 225C166 225 195 195 193 156C191 110 141 64 128 29Z','M111 79Q79 125 83 159Q86 192 110 201M144 116Q164 147 157 172Q152 188 141 194'),
 'shield':('M128 30Q167 58 206 65V133Q203 187 128 228Q53 187 50 133V65Q89 58 128 30Z','M128 51Q160 72 186 80V131Q184 174 128 206Q72 174 70 131V80Q96 72 128 51Z M128 54V203M74 105Q128 88 182 105'),
 'cross':('M112 33L128 25L144 33V87H194L209 104L194 121H144V202L128 229L112 202V121H62L47 104L62 87H112Z','M128 43V208M68 104H188M119 93L128 84L137 93L146 104L137 115L128 124L119 115L110 104Z'),
 'gargoyle':('M128 70L112 44L98 70L76 90L39 52L45 121L66 159L91 144L85 189L108 206L97 224H159L148 206L171 189L165 144L190 159L211 121L217 52L180 90L158 70L144 44Z','M128 80L105 97L111 120L128 135L145 120L151 97Z M105 105L119 110M151 105L137 110M117 126H139M52 77L73 124L90 118M204 77L183 124L166 118M106 147L128 171L150 147M103 185L118 194M153 185L138 194'),
 'nail':('M57 45L77 33L128 44L179 33L199 45L180 76L148 91L139 169L128 229L117 169L108 91L76 76Z','M79 48L128 59L177 48M87 68L128 80L169 68M128 88V204M110 92L128 107L146 92'),
 'raven':('M132 57Q150 35 172 50L196 66L167 76L151 98L167 114L217 75L207 132L186 160L153 161L171 219L128 194L85 219L104 166L70 161L49 135L33 77L98 114L112 99L109 73Z','M151 56L158 60M51 98L104 139L120 123M65 123L105 151M205 95L154 139L140 123M192 122L154 151M128 142L128 184'),
 'candle':('M128 28Q139 56 155 77Q166 107 128 119Q90 107 101 77Q117 57 128 28Z M103 128H153V198L179 211V224H77V211L103 198Z','M128 60Q111 88 128 103Q145 88 128 60Z M112 137V190M143 137Q132 146 142 160V188M94 211H162'),
 'chalice':('M53 46H203L196 79Q186 135 145 153V192L181 211V225H75V211L111 192V153Q70 135 60 79Z','M70 62H186M82 84Q128 111 174 84M91 105Q128 133 165 105M128 155V203M94 213H162'),
 'wing':('M28 43Q86 73 110 105Q122 123 128 141Q134 123 146 105Q170 73 228 43L214 101L188 141L151 164L128 225L105 164L68 141L42 101Z','M43 65L104 120L122 152M53 91L95 135L111 151M68 119L106 154M213 65L152 120L134 152M203 91L161 135L145 151M188 119L150 154M128 159V211'),
 'bat':('M128 76L109 47L101 94Q63 54 26 50L41 133Q66 115 89 166Q108 147 128 195Q148 147 167 166Q190 115 215 133L230 50Q193 54 155 94L147 47Z','M39 69Q70 97 89 152M59 117L102 112L128 169M217 69Q186 97 167 152M197 117L154 112L128 169M116 104L123 111M140 104L133 111'),
 'cat':('M76 87L61 32L114 65Q128 59 142 65L195 32L180 87Q196 118 183 160Q171 192 128 223Q85 192 73 160Q60 118 76 87Z','M80 61L101 78M176 61L155 78M84 118Q104 109 116 129Q96 132 84 118Z M172 118Q152 109 140 129Q160 132 172 118Z M128 149L118 156L128 166L138 156Z M128 166V180M90 151L112 156M84 171L111 167M166 151L144 156M172 171L145 167'),
 'mirror':('M128 31L185 54L216 103V161L185 203L128 226L71 203L40 161V103L71 54Z','M128 50L174 69L196 110V154L173 187L128 207L83 187L60 154V110L82 69Z M128 50L110 102L146 123L111 166L128 207M146 123L196 111M111 166L83 187M110 102L61 116'),
}
# Hatching follows each silhouette. Intrinsic line width is retained at small size.
for k,(sil,detail) in shapes.items():
 clip=f'<clipPath id="symbol"><path d="{sil}"/></clipPath>'
 hatches=''.join(path(f'M{x} 20L{x+104} 236','none','#363B40',1.45) for x in range(-125,260,9))
 crossh=''.join(path(f'M{x} 238L{x+65} 137','none','#35373A',1.05) for x in range(-70,240,13))
 body=path(sil,'url(#metal)','#171321',13)+f'<g clip-path="url(#symbol)" opacity=".33">{hatches+crossh}</g>'+path(sil,'none','#E8E6DD',4.0)+path(detail,'none','#383E42',5.2)+path(detail,'none','#D7D8D4',1.25,'transform="translate(-1 -1)" opacity=".72"')
 render('motif/'+k,body,clip)
# Openwork symbols: separate negative spaces instead of filled-in self-intersections.
def metal_line(d,w=12,ink='url(#metal)'):
 return path(d,'none','#171321',w+9)+path(d,'none','#E4E3D7',w+3)+path(d,'none',ink,w-3)
chain='M121 70L95 44Q79 29 61 47L43 65Q28 80 45 98L78 132Q95 147 112 130L128 114 M135 186L161 212Q177 227 195 209L213 191Q228 176 211 158L178 124Q161 109 144 126L128 142 M95 161L161 95'
render('motif/chain',metal_line(chain,17)+path('M59 74L85 100M171 156L197 182','none','#555A5C',3))
web='M128 30V226M30 128H226M59 59L197 197M197 59L59 197 M128 53L181 75L203 128L181 181L128 203L75 181L53 128L75 75Z M128 90L155 101L166 128L155 155L128 166L101 155L90 128L101 101Z'
render('motif/web',metal_line(web,8))
branch='M128 226Q139 164 120 114Q108 78 123 31 M130 173L83 136L53 77M83 136L45 145M111 102L76 68L67 38M125 123L169 88L195 40M169 88L212 98M133 186L179 156L215 113M179 156L201 185'
render('motif/branch',metal_line(branch,13)+path('M128 214L135 175M85 135L62 91M169 89L190 52','none','#555A5C',2))
rose=circle(128,128,85,'none','#171321',20)+circle(128,128,85,'none','#E7E5DD',11)+circle(128,128,85,'none','#999E9B',5)
for a in range(0,360,45):rose+=transform(metal_line('M128 128Q97 101 128 48Q159 101 128 128Z',9),f'rotate({a} 128 128)')
rose+=circle(128,128,15,'url(#metal)','#171321',6)+circle(128,128,8,'#E4E3D7')
render('motif/rose',rose)
# Bronze borders use mirrored corner filigree without occluding the icon center.
outer='M29 10H227L246 29V227L227 246H29L10 227V29Z'
inner='M36 21H220L235 36V220L220 235H36L21 220V36Z'
corner=path('M22 63V34L34 22H63M22 45Q45 48 45 22M26 34L34 26L42 34L34 42Z','none','#E4C68E',4.1)+path('M25 54Q38 49 54 25','none','#805B39',2.5)
frame=path(outer,'none','#171321',10)+path(outer,'none','url(#bronze)',5)+path(inner,'none','#725936',2)
for a in range(0,360,90):frame+=transform(corner,f'rotate({a} 128 128)')+transform(path('M113 10L128 5L143 10L128 16Z','url(#bronze)','#332A24',2),f'rotate({a} 128 128)')
render('frame/common',frame)
def bronze(d,w=7):return metal_line(d,w,'url(#bronze)')
def mirrorhalf(s):return s+transform(s,'translate(256 0) scale(-1 1)')
# Symmetric independent ornaments; authored for the actual 22–44px HUD placements.
garg=path('M128 218H24V204H45L53 185L40 161L30 81L60 105L78 69L98 85L111 116L100 151L84 168L94 202H128Z','url(#bronze)','#332A24',8)+path('M44 96L64 139L82 125M82 89L96 111L86 136L72 143L64 124M66 124L76 118M59 174L80 174M52 192H86','none','#E2C28B',4)
render('ornament/gargoyle',mirrorhalf(garg)+path('M28 218H228M49 202H207','none','#D3B47B',5))
vault=bronze('M28 226V104Q28 57 128 24Q228 57 228 104V226 M54 226V108Q54 75 128 46Q202 75 202 108V226 M78 226V116Q78 94 128 72Q178 94 178 116V226 M28 104L128 170L228 104M128 46V226M20 226H236',7)+circle(128,170,10,'url(#bronze)','#332A24',4)
render('ornament/vault',vault)
th=bronze('M128 230C84 212 42 182 42 140C42 102 97 92 88 48L128 27 M42 140L17 104L61 113M59 180L30 175L58 153M88 75L55 56L89 99',7)
render('ornament/thorn',mirrorhalf(th)+path('M128 55L142 79L128 103L114 79Z','url(#bronze)','#332A24',4))
wing=path('M128 225L110 174L70 156L35 124L17 54L59 76L95 108L128 157Z','url(#bronze)','#332A24',7)+path('M29 76L113 157M40 107L106 161M62 138L110 168','none','#E5C78C',4)
render('ornament/wing',mirrorhalf(wing)+path('M128 139L141 161L128 184L115 161Z','url(#bronze)','#332A24',4))
ornrose=circle(128,128,92,'none','#332A24',13)+circle(128,128,92,'none','#C4A16A',7)
for a in range(0,360,45):ornrose+=transform(bronze('M128 128Q96 96 128 39Q160 96 128 128Z',7),f'rotate({a} 128 128)')
render('ornament/rose',ornrose+circle(128,128,15,'url(#bronze)','#332A24',4))
print('DEV1160_RENDER_OK 19 motifs + 6 grounds + 1 frame + 5 ornaments')
