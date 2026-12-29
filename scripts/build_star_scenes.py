"""WO-53: more space pictures, drawn from scratch like build-backgrounds.py.
usage: python -X utf8 scripts/build_star_scenes.py <out dir> <m|d|md> [name ...]"""
import sys,math,importlib.util,numpy as np
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
from PIL import Image,ImageDraw,ImageFilter
sp=importlib.util.spec_from_file_location('bb',str(Path(__file__).with_name('build-backgrounds.py'))); bb=importlib.util.module_from_spec(sp); sp.loader.exec_module(bb)
glow,space,stars,fbm,fbm3,render_planet=bb.glow,bb.space,bb.stars,bb.fbm,bb.fbm3,bb.render_planet
A=lambda *c: np.array(c,np.float32)
def grid(w,h): return np.mgrid[0:h,0:w].astype(np.float32)
SIZE=1.0
def at(w,h,portrait,px=.66,py=.2,lx=.74,ly=.36): return (w*px,h*py) if portrait else (w*lx,h*ly)

def eclipse(w,h,seed,portrait):
    """Total solar eclipse: a black Moon, a thin fire-white ring, long soft corona streamers and one diamond."""
    rng=np.random.default_rng(seed); img=space(rng,w,h)*.8; cx,cy=at(w,h,portrait); r=min(w,h)*(.17 if portrait else .16)*SIZE
    yy,xx=grid(w,h); dx,dy=(xx-cx)/r,(yy-cy)/r; d=np.sqrt(dx*dx+dy*dy); a=np.arctan2(dy,dx)
    n=np.zeros_like(a)
    for k,amp in ((2,.5),(5,.28),(9,.2),(17,.13),(31,.08)): n+=amp*np.sin(a*k+rng.random()*6.28)
    reach=.55+.22*n
    c=np.exp(-np.clip(d-1,0,None)/np.clip(reach,.18,1.2))*(d>1)
    img+=(c*.42)[...,None]*A(.80,.88,1.0)+(np.exp(-np.clip(d-1,0,None)/.07)*(d>1)*.9)[...,None]*A(1,.95,.88)
    img*=np.clip((d-1)*r/1.4+.5,0,1)[...,None]
    glow(img,cx+r*.72,cy-r*.70,r*.075,(1,.96,.9),2.2); glow(img,cx+r*.72,cy-r*.70,r*.22,(.9,.94,1),.35)
    return img,rng

def blackhole(w,h,seed,portrait):
    """A black hole: the shadow, a photon ring and a warm disk whose far side is bent over the top."""
    rng=np.random.default_rng(seed); img=space(rng,w,h); cx,cy=at(w,h,portrait,.6,.215,.72,.38); r=min(w,h)*(.13 if portrait else .125)*SIZE
    yy,xx=grid(w,h); t=math.radians(-14); X,Y=(xx-cx)/r,(yy-cy)/r; dx,dy=X*math.cos(t)-Y*math.sin(t),X*math.sin(t)+Y*math.cos(t)
    d=np.sqrt(dx*dx+dy*dy); dop=np.clip(1-.42*dx/np.maximum(d,.3),.45,1.6)
    hot,warm=A(1,.86,.62),A(1,.52,.2)
    grain=.95
    halo=np.exp(-((d-1.42)/.16)**2)*np.where(dy<0,1,.42)+np.exp(-np.clip(d-1.42,0,None)/.35)*(d>1.42)*.22
    ring=np.exp(-((d-1.06)/.035)**2)
    img=img*np.clip((d-1.0)*r/2+.5,0,1)[...,None]
    img+=(halo*dop*grain*.8)[...,None]*hot+(ring*dop*.8)[...,None]*A(1,.93,.8)
    q=np.sqrt(dx*dx+(dy/.10)**2)   # the near side of the disk, seen almost edge-on, crosses in front of the shadow
    disk=np.clip((q-1.15)/.45,0,1)*np.exp(-(np.clip(q-1.6,0,None)/1.5)**1.4)*(.88+.12*np.sin(q*6+1))*(.85+.3*fbm(rng,w,h,4,4))
    disk*=np.where(dy<0,np.clip((d-1.25)/.35,0,1),1)   # the far half is hidden by the hole (its light is the bent arc above)
    k=np.clip(disk*1.6,0,1)[...,None]*(np.abs(dy)<.6)[...,None]
    mix=np.clip(np.exp(-np.clip(q-1.6,0,None)/.7),0,1)[...,None]
    img=img*(1-k*.8)+(disk*dop*1.1)[...,None]*(hot*mix+warm*(1-mix))
    glow(img,cx,cy,r*2.2,(1,.5,.22),.05)
    return img,rng

def crescent(w,h,seed,portrait):
    """A thin crescent Moon with earthshine and real relief along the terminator."""
    rng=np.random.default_rng(seed); img=space(rng,w,h); cx,cy=at(w,h,portrait,.64,.2); r=min(w,h)*(.24 if portrait else .22)
    cr=[]
    for _ in range(230):
        u,v=rng.random()*2-1,rng.random()*2-1
        if u*u+v*v<.97: cr.append((u,v,math.sqrt(1-u*u-v*v),.012+rng.random()**5*.16))
    def surface(px,py,pz):
        maria=np.clip((fbm3(px*1.7+3,py*1.7,pz*1.7,4,1,.5,seed)-.5)*4,0,1); g=fbm3(px*9,py*9,pz*9,6,1,.55,seed+3); H=g*.10
        for x,y,z,a in cr:
            d=np.arccos(np.clip(px*x+py*y+pz*z,-1,1))/a; near=d<1.6
            H=H+(np.where(d<1,(d*d-1)*.12,0)+np.exp(-((d-1)/.2)**2)*.05)*near
        b=(.62+g*.3)*(1-maria*.42); return np.stack([b,b*.985,b*.95],-1),H
    render_planet(img,cx,cy,r,(.86,.34,-.42),surface,bump=1.0,night=lambda x,y,z:(np.clip(z,0,1)*.035)[...,None]*A(.55,.7,1))
    glow(img,cx+r*.8,cy-r*.32,r*.75,(.75,.82,1),.05)
    return img,rng

def neptune(w,h,seed,portrait):
    """A deep blue ice giant with thin cirrus, half in shadow, and two small moons."""
    rng=np.random.default_rng(seed); img=space(rng,w,h); cx,cy=at(w,h,portrait,.7,.2,.76,.38); r=min(w,h)*(.27 if portrait else .24)
    def surface(px,py,pz):
        t=.3; y=py*math.cos(t)-px*math.sin(t); warp=(fbm3(px*2,py*2,pz*2,5,1,.5,seed)-.5)*.22
        b=np.sin((y+warp*.5)*13)*.5+.5; c=np.clip((fbm3((px)*3,y*22,pz*3,5,1,.5,seed+4)-.6)*5,0,1)*np.exp(-((y-.25)/.22)**2)
        return np.stack([.07+b*.05,.24+b*.12,.66+b*.2],-1)+c[...,None]*A(.5,.55,.5),None
    render_planet(img,cx,cy,r,(-.72,.5,.42),surface,limb_dark=.35,atmosphere=((.32,.6,1),max(5,r*.02),.45))
    for dx,dy,s in ((-1.75,.35,.045),(-1.38,-.62,.026)):
        render_planet(img,cx+dx*r,cy+dy*r,r*s,(-.72,.5,.42),lambda x,y,z:(np.ones(x.shape+(3,),np.float32)*A(.78,.78,.76),None))
    return img,rng

def pleiades(w,h,seed,portrait):
    """A young blue star cluster wrapped in fine reflecting dust."""
    rng=np.random.default_rng(seed); img=space(rng,w,h); cx,cy=at(w,h,portrait,.6,.2,.7,.36); u=min(w,h)*(.3 if portrait else .26)
    pts=[(-.05,.02,1),(.52,.10,.8),(-.50,-.16,.75),(-.36,.30,.75),(-.72,.12,.6),(.10,-.42,.55),(-.52,-.44,.5),(.58,-.05,.42),(-.18,.55,.3),(.28,.42,.3),(.85,-.38,.28)]
    yy,xx=grid(w,h); dust=fbm(rng,w,h,6,5); s=blur=np.abs(dust-.5)*2; f=np.clip(1-s*1.5,0,1)**2
    lit=sum(m*np.exp(-np.sqrt((xx-cx-x*u)**2+(yy-cy-y*u)**2)/(u*.34)) for x,y,m in pts)
    img+=(lit*(.10+f*.42))[...,None]*A(.30,.52,1)
    for x,y,m in pts: glow(img,cx+x*u,cy+y*u,u*(.012+.018*m),(.86,.93,1),1.1*m+.5); glow(img,cx+x*u,cy+y*u,u*.09*m,(.45,.66,1),.22)
    return img,rng

def startrails(w,h,seed,portrait):
    """A long exposure: stars turning around the pole, a dark ridge below the first screen."""
    rng=np.random.default_rng(seed); ss=2; cx,cy=at(w,h,portrait,.62,.19,.7,.34); img=np.zeros((h,w,3),np.float32)+A(.008,.012,.024)
    far=math.hypot(max(cx,w-cx),max(cy,h-cy))
    for cnt,tint in ((560,(.62,.78,1)),(260,(1,.86,.66)),(200,(.95,.97,1))):
        L=Image.new('L',(w*ss,h*ss)); dr=ImageDraw.Draw(L)
        for _ in range(cnt):
            q=rng.random()**.62*far+4; a=rng.random()*360; b=int(30+150*min(1,rng.pareto(2.2)*.35+.12))
            dr.arc([(cx-q)*ss,(cy-q)*ss,(cx+q)*ss,(cy+q)*ss],a,a+38,fill=b,width=ss)
        img+=(np.asarray(L.resize((w,h),Image.LANCZOS),np.float32)/255)[...,None]*A(*tint)*.55
    yy,xx=grid(w,h); img*=(1-.55*np.clip((yy/h-.34)/.4,0,1))[...,None]
    glow(img,cx,cy,min(w,h)*.004,(1,1,1),.8)
    return img,rng

def marble(w,h,seed,portrait):
    """The whole Earth, sunlit from the left, clouds and oceans, small enough to sit behind the title."""
    rng=np.random.default_rng(seed); img=space(rng,w,h); cx,cy=at(w,h,portrait,.68,.2,.75,.38); r=min(w,h)*(.27 if portrait else .24)
    def surface(px,py,pz):
        n=fbm3(px*1.9+7,py*1.9,pz*1.9,7,1,.52,seed); land=np.clip((n-.53)*26,0,1); dry=np.clip((fbm3(px*3,py*3,pz*3+5,4,1,.5,seed+2)-.42)*4,0,1)
        q=fbm3(px*2.4,py*2.4,pz*2.4,4,1,.5,seed+8); c=np.clip((fbm3(px*3.2+q*2.2,py*5+q*1.4,pz*3.2,7,1,.56,seed+9)-.52)*4.6,0,1); ice=np.clip((np.abs(py)-.86)*14,0,1)
        sea=A(.018,.085,.24); gnd=A(.07,.16,.06)*(1-dry[...,None])+A(.36,.27,.15)*dry[...,None]
        a=sea*(1-land[...,None])+gnd*land[...,None]; a=a*(1-ice[...,None])+A(.8,.85,.9)*ice[...,None]
        return a*(1-c[...,None])+c[...,None]*A(.86,.89,.92),c*.05
    render_planet(img,cx,cy,r,(-.7,.42,.5),surface,bump=.7,atmosphere=((.35,.65,1),max(5,r*.022),.7))
    return img,rng

def meteors(w,h,seed,portrait):
    """A meteor shower over a faint band of the Milky Way."""
    rng=np.random.default_rng(seed); img=space(rng,w,h); yy,xx=grid(w,h); n=fbm(rng,w,h,6,6)
    t=math.radians(62 if portrait else 24); p=((xx-w*.72)*math.sin(t)-(yy-h*.18)*math.cos(t))/(min(w,h)*.26)
    img+=(np.exp(-p*p)*(.25+n)*np.clip(1.15-yy/h*1.1,0.1,1))[...,None]*A(.11,.13,.2)
    stars(rng,w,h,int(w*h/2600),img)
    rx,ry=(w*.95,-h*.06)
    for i in range(9):
        a=math.radians(100+rng.random()*62) if portrait else math.radians(112+rng.random()*62); s=min(w,h)*(.32+rng.random()*(.75 if portrait else .6)); L=min(w,h)*(.12+rng.random()*.26); m=.35+rng.random()*.9
        x1,y1=rx+math.cos(a)*(s+L),ry+math.sin(a)*(s+L); al=(xx-x1)*math.cos(a)+(yy-y1)*math.sin(a); ac=-(xx-x1)*math.sin(a)+(yy-y1)*math.cos(a); k=np.clip(-al/L,0,1)
        on=(al<0)*(k<1)*(1-k)**1.6; wd=1.5+2*(1-k)
        img+=(on*np.exp(-(ac/wd)**2)*m)[...,None]*A(.92,.97,1)+(on*np.exp(-np.abs(ac)/9)*m*.16)[...,None]*A(.4,.8,.85)
    return img,rng

SC=dict(eclipse=eclipse,blackhole=blackhole,crescent=crescent,neptune=neptune,pleiades=pleiades,startrails=startrails,marble=marble,meteors=meteors)
def raised(f,x,y):
    """the same picture with its subject half above the top edge, for wide pages whose table starts right under the title"""
    def g(w,h,seed,portrait):
        global at
        keep=at; at=lambda *_a,**_k:(w*x,h*y)
        try: return f(w,h,seed,portrait)
        finally: at=keep
    return g
SC['eclipse-high']=raised(eclipse,.60,-.02); SC['blackhole-high']=raised(blackhole,.62,-.01)
def small(f,x,y,k):
    """phones: the same picture, smaller and right of the page title (WO-56)"""
    def g(w,h,seed,portrait):
        global at,SIZE
        keep=at,SIZE; at=lambda *_a,**_k:(w*x,h*y); SIZE=k
        try: return f(w,h,seed,portrait)
        finally: at,SIZE=keep
    return g
SC['eclipse-small']=small(eclipse,.668,.115,.453); SC['blackhole-small']=small(blackhole,.725,.114,.415)
def pair_small(w,h,seed,portrait): return bb.binary(w,h,seed,portrait,small=True)
SC['compare-small']=pair_small
def saturn_tablet(src,out):
    """Saturn moved to the right on upright tablets, so its ring starts beside the title and not behind it"""
    im=Image.open(src).convert('RGB'); W,H=1536,2048; k=1.0; im=im.resize((round(1536*k),round(im.height*1536*k/im.width)),Image.LANCZOS); a=np.asarray(im,np.float32)
    base=np.zeros((H,W,3),np.float32); low=a[-H//2:]; base[:H//2]=low[:, ::-1]; base[H//2:]=low; dx,dy=430,60
    y,x=np.mgrid[0:H,0:W].astype(np.float32); m=np.clip((x-dx)/260,0,1)*np.clip((y-dy)/90,0,1)*np.clip((1180-y)/300,0,1); m=(m*m*(3-2*m))[...,None]
    top=np.zeros_like(base); top[dy:,dx:]=a[:H-dy,:W-dx]; Image.fromarray((base*(1-m)+top*m+.5).clip(0,255).astype(np.uint8)).save(out,quality=82,method=6)
def job(a):
    name,portrait,out=a; w,h=(1290,2400) if portrait else (2560,1440)
    img,rng=SC[name](w,h,7300+list(SC).index(name)*11,portrait); bb.finish(img,rng,Path(out)/f"bg-{name}{'-portrait' if portrait else ''}.webp"); return name
if __name__=='__main__':
    out=sys.argv[1]; Path(out).mkdir(parents=True,exist_ok=True); names=sys.argv[3:] or list(SC); pr={'m':[True],'d':[False],'md':[True,False]}[sys.argv[2]]
    with ProcessPoolExecutor(3) as ex: list(ex.map(job,[(n,p,out) for n in names for p in pr]))
    if True in pr:
        ims=[Image.open(f'{out}/bg-{n}-portrait.webp').resize((258,480)) for n in names]; o=Image.new('RGB',(266*4,488*-(-len(ims)//4)),'white')
        for k,i in enumerate(ims): o.paste(i,(k%4*266,k//4*488))
        o.save(f'{out}/sheet_m.png')
    if False in pr:
        ims=[Image.open(f'{out}/bg-{n}.webp').resize((640,360)) for n in names]; o=Image.new('RGB',(648*2,368*-(-len(ims)//2)),'white')
        for k,i in enumerate(ims): o.paste(i,(k%2*648,k//2*368))
        o.save(f'{out}/sheet_d.png')
