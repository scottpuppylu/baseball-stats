"""table -> ui-scenes.css (usage: python -X utf8 scripts/build_scenes_css.py . ; the table is scripts/scenes.json). Set 0 is what the site had before; a few of its sky photographs are cut again (sky0)."""
import sys,json,os
R=sys.argv[1]; T=json.load(open(os.path.dirname(os.path.abspath(__file__))+'/scenes.json',encoding='utf-8'))
N=''.join(f':not(#q{i})' for i in range(22)); L=[]
L.append('''/* WO-53 (PO-438): more backgrounds. boot.js draws one of three sets for each visit (html[data-art]). Set 0 is the original pictures and lives in
   ui-art.css / ui-simple.css / ui-theme.css; sets 1 and 2 are the table below: one picture per page, none twice in a set.
   Every picture here keeps its subject beside or behind the title and leaves the lower part plain, so the figures stay easy to read. */
@layer fl {''')
def sel(look,art,page): 
    b={'Setup':'[data-page="Scorebook"].v2-setup-on'}.get(page,f'[data-page="{page}"]'); return f'html.art-{look}[data-art="{art}"]{N} body{b}'
for wide in (1,0):
    if not wide: L.append('  @media (orientation: portrait) {')
    p='  ' if wide else '    '
    for look in ('star','sky'):
        for art in ('1','2'):
            for page,pic in T[look][art].items():
                if wide and look=='star': pic=T['starwide'].get(art,{}).get(page,pic)
                f=(f'assets/air-{pic}-{"d" if wide else "m"}.webp' if look=='sky' else f'assets/bg-{pic}{"" if wide else "-portrait"}.webp')
                L.append(f'{p}{sel(look,art,page)} {{ --a-photo: url("{f}") !important; --scene-url: url("{f}") !important;'+(' --a-pos: 50% 0 !important;' if look=='sky' else '')+' }')
    if not wide: L.append('  }')
L.append('  /* upright tablets: Saturn stands to the right of the title */\n  @media (min-width: 768px) and (orientation: portrait) {')
for art,pages in T['startablet'].items():
    for page in pages: L.append(f'    {sel("star",art,page)} {{ --a-photo: url("assets/bg-records-tablet.webp") !important; --scene-url: var(--a-photo) !important; }}')
L.append('  }')
L.append('  /* phones: a smaller eclipse and black hole, right of the title and under the links (WO-56) */\n  @media (max-width: 767.98px) and (orientation: portrait) {')
for art,pages in T['starphone'].items():
    for page,pic in pages.items(): L.append(f'    {sel("star",art,page)} {{ --a-photo: url("assets/bg-{pic}-portrait.webp") !important; --scene-url: var(--a-photo) !important; }}')
for page,pic in T['sky0phone'].items(): L.append(f'    {sel("sky","0",page)} {{ --a-photo: url("assets/air-{pic}-m.webp") !important; --scene-url: var(--a-photo) !important; --a-pos: 50% 0 !important; }}')
L.append('  }')
L.append('  /* set 0: the same photograph on the same page, cut again so the aircraft stands beside the title and not behind the figures */')
for wide in (1,0):
    if not wide: L.append('  @media (orientation: portrait) {')
    for page,pic in T['sky0'].items(): L.append(f'{"  " if wide else "    "}{sel("sky","0",page)} {{ --a-photo: url("assets/air-{pic}-{"d" if wide else "m"}.webp") !important; --scene-url: var(--a-photo) !important; --a-pos: 50% 0 !important; }}')
    if not wide: L.append('  }')
L.append(f'''  /* the opening page in the space look: the picture sits high, the numbers stand on black */
  html.art-sky:is([data-art="1"], [data-art="2"]){N} body[data-page="Home"] {{ --a-veil: linear-gradient(rgba(8, 22, 48, .56), rgba(8, 22, 48, .4) 56px, rgba(8, 22, 48, .06) 150px, rgba(8, 22, 48, .06) 30%, rgba(8, 22, 48, .5) 62%, rgba(8, 22, 48, .78)) !important; }}
  html.art-star:is([data-art="1"], [data-art="2"]){N} body[data-page="Home"] #appWorkspace::before {{ background: linear-gradient(rgba(0, 0, 0, 0) 40%, rgba(0, 0, 0, .5) 78%), var(--a-photo) 50% -52px / cover no-repeat, #0a0b0e !important; }}
}}''')
open(R+'/ui-scenes.css','w',encoding='utf-8',newline='\n').write('\n'.join(L)+'\n'); print(len(L))
