"""DEV1153 reproducible engraved icon and role-specific vector sprite refinement.
Not painted art or rigged Spine data. Preserve all existing resource paths and .meta.
Run from any directory; requires cairosvg. Existing .meta files are never written.
"""
from pathlib import Path
import ast, math, cairosvg
root=Path(__file__).resolve().parents[1]
base=root/'assets/resources/ravenholdt/battle-art'
source=ast.parse((root/'tools/generate-battle-gothic-art.py').read_text())
motifs=next(ast.literal_eval(n.value) for n in source.body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='motifs' for t in n.targets))
def render(name,body):
    p=base/(name+'.png')
    assert p.exists() and p.with_suffix('.png.meta').exists(), f'missing existing asset: {p}'
    cairosvg.svg2png(bytestring=('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">'+body+'</svg>').encode(),write_to=str(p))
def path(d,fill='none',stroke='#272129',sw=2,extra=''):
    return f'<path d="{d}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}" stroke-linejoin="round" stroke-linecap="round" {extra}/>'
def grad(id,a,b,c=None):
    return f'<linearGradient id="{id}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="{a}"/>'+ (f'<stop offset=".42" stop-color="{b}"/><stop offset="1" stop-color="{c}"/>' if c else f'<stop offset="1" stop-color="{b}"/>')+'</linearGradient>'
# Engraving remains one neutral symbol; color is supplied only by the existing ground layer.
for k,d in motifs.items():
    closed = k not in {'chain','web','branch'}
    fill='url(#metal)' if closed else 'none'
    defs='<defs>'+grad('metal','#EEECE2','#A9AAA4','#575B5D')+f'<clipPath id="clip"><path d="{d}"/></clipPath></defs>'
    hatches=''.join(path(f'M{x} 18L{x+158} 238','none','#24252A',1.8) for x in range(-175,246,10))
    texture=f'<g clip-path="url(#clip)" opacity=".37">{hatches}</g>' if closed else ''
    render('motif/'+k,defs+path(d,fill,'#171321',13)+texture+path(d,'none','#E8E6DD',5.5)+path(d,'none','#858A87',1.7,'stroke-dasharray="5 9"'))
# Symmetric architectural and heraldic ornaments with subtle inner engraving.
ornaments={
'gargoyle':'M128 205H29V194H45V179H62L68 149L46 137L30 104L32 54L59 73L78 97L86 64L104 77L116 111L110 139L91 150L92 179H128 M128 205H227V194H211V179H194L188 149L210 137L226 104L224 54L197 73L178 97L170 64L152 77L140 111L146 139L165 150L164 179H128',
'vault':'M30 224V106Q30 53 128 21Q226 53 226 106V224 M54 224V108Q54 64 128 43Q202 64 202 108V224 M78 224V114Q78 88 128 62Q178 88 178 114V224 M30 106L128 166L226 106 M128 43V224 M22 224H234',
 'thorn':'M128 229C87 213 43 185 43 144C43 105 98 91 87 48L128 28 M128 229C169 213 213 185 213 144C213 105 158 91 169 48L128 28 M46 132L18 102L60 112M61 182L31 177L57 153M88 75L56 57L89 99M210 132L238 102L196 112M195 182L225 177L199 153M168 75L200 57L167 99',
 'wing':'M128 220L110 166L71 149L37 120L18 52L71 80L101 103L128 145L155 103L185 80L238 52L219 120L185 149L146 166Z M29 75L104 136M41 108L111 151M227 75L152 136M215 108L145 151M128 145V220',
 'rose':motifs['rose']}
for k,d in ornaments.items():
    render('ornament/'+k,'<defs>'+grad('bronze','#D7B87F','#96754C','#42382D')+'</defs>'+path(d,'url(#bronze)' if k in {'gargoyle','wing'} else 'none','#28232A',10)+path(d,'none','#B99A63',4)+path(d,'none','#E0BD7D',1.2,'stroke-dasharray="7 6"'))
# Distinct clothing silhouettes. Core body from crown y25 to sole y232; weapons may extend sideways.
colors={'lorn':('#A05456','#41232D','#B6BDC3','#48505D','#49352F'), 'elia':('#626579','#30313D','#F1E8D2','#9A9384','#DCCB9C'), 'kai':('#9D5052','#402A30','#9E8160','#514232','#47352F'), 'veil':('#6C83A2','#293549','#E7DFCA','#A49E91','#8A543D')}
for name,(cl,cd,al,ad,hair) in colors.items():
    defs='<defs>'+grad('cloth',cl,cd)+grad('armor',al,ad)+grad('skin','#F1C7A8','#B4816D')+grad('hair',hair,'#28242B' if name in {'lorn','kai'} else '#765044')+grad('leather','#795941','#352C2D')+grad('steel','#E9E8E1','#9AA6AE','#434C57')+'</defs>'
    robe=name in {'elia','veil'}
    # Legs and boots; cape/robe panels give each class its own shape.
    body=path('M99 82L80 104L66 192L91 209L123 190L165 211L187 190L158 92L145 80Z','url(#cloth)') if name=='lorn' else path('M104 77L88 89L72 151L59 208L103 223L133 209L177 223L188 207L167 151L155 87L145 77Z','url(#cloth)') if robe else path('M98 79L79 89L69 127L86 169L108 145L158 157L175 125L157 86L145 79Z','url(#cloth)')
    body+=path('M103 145L97 211L91 223L90 231H115L121 215L128 174L137 214L133 232H160L156 216L150 145Z','url(#leather)')
    if robe:
        body+=path('M102 131L88 161L77 216L106 225L128 212L153 225L177 216L161 163L145 131Z','url(#armor)')
        body+=path('M112 140L101 207L109 220M140 140L153 213M128 147V207','none',cd,2.3)
    # asymmetric three-quarter arms, layered torso and waist
    body+=path('M103 81L86 89L73 114L77 140L91 147L103 117L111 91Z','url(#armor)')+path('M144 80L161 92L172 119L165 143L150 136L140 107Z','url(#armor)')
    body+=path('M105 82L143 82L152 106L145 139L135 152L112 149L101 132L98 103Z','url(#armor)')
    body+=path('M101 134L147 137L145 147L102 144Z','url(#leather)')+path('M121 136H132V145H121Z','#BDA272','#5B4933',1.5)
    body+=path('M77 135L91 137L94 148L87 157L78 151Z','url(#skin)')+path('M153 132L166 133L170 145L163 153L154 146Z','url(#skin)')
    if name=='lorn':
        body+=path('M92 90L108 85L112 103L95 112L79 105Z','url(#steel)')+path('M144 85L159 91L170 104L151 110L140 101Z','url(#steel)')
        body+=path('M106 96L124 108L143 96M105 112L124 122L143 112M107 126L124 134L143 126','none','#454A51',3)+path('M103 90L125 104L145 90','none','#E1DECE',1.7)
        body+=path('M81 155L97 146L102 173L91 194L72 181L67 161Z','#703D45','#B89B68',3)+path('M87 154L84 181M74 166H94','none','#C7A471',2)
        body+=path('M157 143L185 65L192 55L194 70L171 149Z','url(#steel)')+path('M153 140L177 150','none','#C4A367',5)+path('M163 147L158 160','none','#352C2D',5)
        body+=path('M100 80Q126 88 147 77L155 86L129 97L101 91Z','url(#cloth)')
    elif name=='elia':
        body+=path('M102 82L125 97L144 82L141 113L126 137L109 114Z','#E8E3D4','#AFA78F',1.5)+path('M125 100V123M118 109H132','none','#B8A16F',2)
        body+=path('M169 147L178 224','none','#907549',5)+path('M171 150L174 70','none','#C9AD72',4)+path('M174 72L159 53L174 36L189 53Z','url(#steel)','#C9AD72',2)+path('M174 43V63M165 53H183','none','#FFF2C8',2)
        body+=path('M104 145L123 160L143 145M89 212L109 218M149 218L168 212','none','#A99A76',2)
    elif name=='kai':
        body+=path('M96 83L142 137L149 131L106 79Z','url(#leather)')+path('M80 124L75 66L95 61L112 109Z','url(#leather)')
        for x,y in [(77,57),(84,53),(91,56)]:body+=path(f'M{x} {y+29}L{x-5} {y}M{x-7} {y+7}L{x-5} {y}L{x+1} {y+5}','none','#D0BD94',2)
        body+=path('M151 73Q211 125 157 202M151 73L157 202','none','#BE9C65',4)+path('M151 73L157 202','none','#F0E0BD',1)+path('M100 80Q127 91 148 79L155 96L126 109L104 94Z','url(#cloth)')
        body+=path('M108 108L132 115M113 122L137 129','none','#D1B78C',1.5)
    else:
        body+=path('M98 83L125 100L149 83L158 101L134 123L119 123L89 104Z','url(#cloth)')+path('M125 99L132 108L125 118L118 108Z','#B59B67','#45372B',1.5)
        body+=path('M151 119L175 112L193 124V153L172 167L151 154Z','#574339','#B99C68',3)+path('M153 123L172 130L190 120M172 130V164M157 135L168 140M177 139L189 134','none','#D6C7A9',1.8)
        body+=path('M102 143L125 160L147 143M101 201L110 213M145 213L155 201','none','#9F8967',2)
    # All four have distinct hairline, face, eye/brow and portrait-derived silhouette.
    if name=='elia':body+=path('M103 44Q94 64 98 91L105 110L112 89L113 57M139 43Q153 66 151 91L143 109L136 89L137 57','url(#hair)')
    body+=path('M117 62L115 84L135 87L138 62Z','url(#skin)')
    head=''
    if name=='veil':head+=path('M100 35Q83 47 93 61Q86 78 101 86Q94 98 108 105L115 83L142 81L147 104Q163 93 153 78Q165 66 153 52Q157 33 141 29Z','url(#hair)')
    head+=path('M103 42Q111 28 128 29Q146 31 151 45L145 64L138 75L128 81L114 73L104 61Z','url(#skin)')
    styles={
      'lorn':'M100 55L95 43Q98 32 109 30L117 25L130 28L139 25L152 36L154 50L145 58L140 40L130 46L118 36L110 48L104 60Z',
      'elia':'M99 56L95 43Q103 24 126 25Q149 24 156 43L148 60L143 43L128 36L117 43L106 61Z',
      'kai':'M100 57L96 46L101 31L111 35L117 25L128 31L141 26L153 37L155 51L147 57L140 44L133 48L122 38L113 49L105 61Z',
      'veil':'M100 56L95 43Q90 33 104 29Q108 22 120 28Q132 20 140 28Q158 27 156 43L148 59L141 42L131 39L119 46L109 42L105 61Z'}
    head+=path(styles[name],'url(#hair)')+path('M109 53L118 52M134 51L143 52','none','#533A35',1.7)+path('M111 58L118 58M135 57L141 57','none','#3C3537',1.8)+path('M127 58L124 65L129 65M120 70L134 69','none','#8B554A',1.2)
    if name=='lorn':head+=path('M109 66L117 75L128 78L140 69','none','#785443',1.5,'stroke-dasharray="2 2"')
    if name=='veil':head+=path('M106 53H120V63H106ZM132 53H146V63H132ZM120 56H132','none','#4A3B39',1.6)
    if name=='elia':head+=path('M97 49Q96 23 127 25Q156 23 159 47L151 43Q125 24 104 43Z','#C8C0AF','#514D51',1.5)
    # 207 px body / ~43 px crown-to-chin = ~4.8 heads. Long hair and headwear may extend further.
    body+='<g transform="translate(128 25) scale(.82 .76) translate(-128 -25)">'+head+'</g>'
    # fine metal and fabric highlights, not additional gameplay decoration
    body+=path('M98 217L112 218M140 218L153 219','none','#AE9373',1.3)
    render('actor/'+name,defs+body)
