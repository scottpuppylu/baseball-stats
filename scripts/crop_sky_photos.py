"""One photograph -> a phone picture (1180x2560) and a wide one (2560x1440): the aircraft sits where the page title is, the sky below stays clear.
Outside the photograph the sky goes on in the photograph's own colours (smooth fill from its edges), so nothing is stretched or repeated."""
import os
import sys,json,numpy as np
from pathlib import Path
from PIL import Image,ImageFilter
Image.MAX_IMAGE_PIXELS=None
S=sys.argv[1]+'/'; O=Path(sys.argv[2]); O.mkdir(exist_ok=True)
# id: subject box in the photo (l,t,r,b); phone: width share, centre x, centre y; wide: the same; clip = part of the photo that may be used
T=json.load(open(Path(__file__).with_name('crop_sky_photos.json'),encoding='utf-8'))
def smooth_fill(a,m):
    """fill where m==0 from the known pixels: average down, then blend back up (push-pull)."""
    if min(a.shape[:2])<=2:
        k=m.sum(); mean=(a*m[...,None]).sum((0,1))/max(k,1e-6); return np.where(m[...,None]>0,a,mean)
    h,w=a.shape[:2]; H,W=(h+1)//2,(w+1)//2; A=np.zeros((H,W,3),np.float32); M=np.zeros((H,W),np.float32)
    for dy in (0,1):
        for dx in (0,1):
            p=a[dy::2,dx::2]; q=m[dy::2,dx::2]; A[:p.shape[0],:p.shape[1]]+=p*q[...,None]; M[:p.shape[0],:p.shape[1]]+=q
    A/=np.maximum(M,1e-6)[...,None]; low=smooth_fill(A,(M>0).astype(np.float32)); up=np.stack([np.asarray(Image.fromarray(low[...,c]).resize((w,h),Image.BICUBIC)) for c in range(3)],-1)
    return np.where(m[...,None]>0,a,up)
def path(i):
    i=T[i].get('src',i)
    return S+i+'.jpg' if Path(S+i+'.jpg').exists() else os.environ.get('SKY_PHOTOS_OLD','.')+'/'+i+'.jpg'  # a second folder of originals
def whole(i,kind,size):
    """A picture that fills the page (clouds from the cabin, a formation): cover crop, then its own light brought down so white words read on it."""
    t=T[i]; im=Image.open(path(i)).convert('RGB'); cw,ch=size; cx,cy,z=t[kind]; k=max(cw/im.width,ch/im.height)*z; im=im.resize((round(im.width*k)+1,round(im.height*k)+1),Image.LANCZOS)
    x=min(max(round(cx*im.width-cw/2),0),im.width-cw); y=min(max(round(cy*im.height-ch/2),0),im.height-ch); a=lin(np.asarray(im.crop((x,y,x+cw,y+ch)),np.float32)/255)
    yy=np.linspace(0,1,ch,dtype=np.float32)[:,None]; e=np.clip((yy-.12)/.4,0,1); cap=t['top']+(t['low']-t['top'])*(e*e*(3-2*e)); Y=a@W3
    hi=np.quantile(Y[::8,::8],.97); gain=np.minimum(cap/hi,1.9); mix=t.get('tint',0); blue=np.array([.16,.42,1],np.float32); blue/=blue@W3
    o=(a*(1-mix)+Y[...,None]*blue*mix)*gain[...,None]; o=Image.fromarray((srgb(np.clip(o,0,1))*255+.5).clip(0,255).astype(np.uint8)); o.save(O/f'air-{i}-{"m" if kind=="phone" else "d"}.webp',quality=80,method=5); return o
def make(i,kind,size):
    if T[i].get('full'): return whole(i,kind,size)
    t=T[i]; im=Image.open(path(i)).convert('RGB'); W,H=im.size; l,tp,r,b=t['box']; share,cx,cy=t[kind]; cw,ch=size
    k=share*cw/((r-l)*W); im=im.resize((round(W*k),round(H*k)),Image.LANCZOS); ox=round(cx*cw-(l+r)/2*W*k); oy=round(cy*ch-(tp+b)/2*H*k)
    cl,ct,cr,cb=t.get('clip',[0,0,1,1]); src=im.crop((round(cl*im.width),round(ct*im.height),round(cr*im.width),round(cb*im.height))); ox+=round(cl*im.width); oy+=round(ct*im.height)
    c=Image.new('RGB',size); c.paste(src,(ox,oy)); a=np.asarray(c,np.float32); yy,xx=np.mgrid[0:ch,0:cw].astype(np.float32)
    x0,y0,x1,y1=ox,oy,ox+src.width,oy+src.height; F=t.get('feather',220)*(1 if cw<2000 else 1.1)
    d=np.full((ch,cw),1e6,np.float32)
    for v,used in ((xx-x0,x0>0),(x1-1-xx,x1<cw),(yy-y0,y0>0),(y1-1-yy,y1<ch)): d=np.minimum(d,np.where(used,v,1e6))
    inside=(d>=0)
    if inside.all(): out=a
    else:
        q=8; s=np.asarray(Image.fromarray(a.astype(np.uint8)).resize((cw//q,ch//q),Image.BOX),np.float32); m=(np.asarray(Image.fromarray(np.where(d>F*.5,255,0).astype(np.uint8)).resize((cw//q,ch//q),Image.BOX))>250).astype(np.float32)
        known=s[m>0]; med=np.median(known,0); near=np.sqrt(((s-med)**2).sum(-1))<t.get('thr',42); m=m*near  # only clear sky feeds the fill, never the aircraft
        f=smooth_fill(s,m); f=np.stack([np.asarray(Image.fromarray(f[...,c]).filter(ImageFilter.GaussianBlur(9))) if False else f[...,c] for c in range(3)],-1)
        f=np.asarray(Image.fromarray(f.clip(0,255).astype(np.uint8)).resize((cw//32,ch//32),Image.BOX).filter(ImageFilter.GaussianBlur(1.6)).resize(size,Image.BICUBIC),np.float32)
        e=np.clip(d/F,0,1); e=e*e*(3-2*e); out=a*e[...,None]+f*(1-e[...,None])
    out+=np.random.default_rng(3).normal(0,1.1,out.shape[:2])[...,None]
    o=Image.fromarray(out.clip(0,255).astype(np.uint8)); o=grade(o,t); o.save(O/f'air-{i}-{"m" if kind=="phone" else "d"}.webp',quality=82,method=5); return o
kind_of=lambda w:'phone' if w<2000 else 'wide'
W3=np.array([.2126,.7152,.0722],np.float32)
def lin(c): return np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)
def srgb(c): return np.where(c<=.0031308,c*12.92,1.055*np.clip(c,0,1)**(1/2.4)-.055)
def grade(img,t):
    """The sky becomes a clear deep blue, lighter at the top and deep where the figures stand; the aircraft keeps its own colours."""
    a=np.asarray(img,np.float32)/255; h,w=a.shape[:2]; sky=np.median(a[h//2:].reshape(-1,3),0); base=lin(sky)
    hue=np.array(t.get('sky',[.10,.36,.78]),np.float32); own=base/(base.max()+1e-6); hue=hue/hue.max()
    y=np.linspace(0,1,h,dtype=np.float32)[:,None]; top,low=t.get('lum',[.215,.062]); e=np.clip((y-.03)/.42,0,1); L=top+(low-top)*(e*e*(3-2*e)); g=e[...,None]; deep=np.array(t.get('deep',[.035,.13,.62]),np.float32); mix=hue*(1-g)+deep/deep.max()*g
    target=mix*(L/(mix@W3))[...,None]
    d=np.sqrt(((a-np.asarray(img.resize((w//40,h//40),Image.BOX).filter(ImageFilter.MedianFilter(9)).resize((w,h),Image.BICUBIC),np.float32)/255)**2).sum(-1))
    d0=np.sqrt(((a-sky)**2).sum(-1)); m=np.clip((np.minimum(d*1.6,d0)-.10)/.16,0,1); m=np.asarray(Image.fromarray((m*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)),np.float32)/255
    if t.get('dark'):  # dark aircraft in front of clouds: only the aircraft stay, the clouds become the same clear sky
        Y=lin(a)@W3; m=np.clip((t['dark']-Y)/.05,0,1); m=np.asarray(Image.fromarray((m*255).astype(np.uint8)).filter(ImageFilter.MedianFilter(3)).filter(ImageFilter.GaussianBlur(.8)),np.float32)/255
        m*=1-np.clip((y-t[kind_of(w)][2]-.16)/.04,0,1); n=np.random.default_rng(1).uniform(-.6,.6,(h,w))[...,None]
        return Image.fromarray((srgb(np.clip(target*(1-m[...,None])+lin(a)*1.5*m[...,None],0,1))*255+.5+n).clip(0,255).astype(np.uint8))
    l=lin(a); ratio=target/np.maximum(base,1e-3); s1=l*ratio; keep=l*t.get('plane',.62)*(1-.35*np.clip((y-.18)/.3,0,1))[...,None]
    cl=(s1@W3); cap=np.minimum(1,(L*1.9)/np.maximum(cl,1e-4))[...,None]; o=s1*cap*(1-m[...,None])+keep*m[...,None]
    if t.get('fade'):  # long vapour trails end before the figures start
        f0,f1=t['fade'][kind_of(w)]; k=np.clip((y-f0)/(f1-f0),0,1); k=(k*k*(3-2*k))[...,None]; o=o*(1-k)+target*k
    n=np.random.default_rng(1).uniform(-.6,.6,(h,w))[...,None]
    return Image.fromarray((srgb(np.clip(o,0,1))*255+.5+n).clip(0,255).astype(np.uint8))
if __name__=='__main__':
    from concurrent.futures import ProcessPoolExecutor
    ids=sys.argv[3:] or [i for i in T if Path(path(i)).exists()]
    with ProcessPoolExecutor(3) as ex:
        a=list(ex.map(make,ids,['phone']*len(ids),[(1180,2560)]*len(ids))); b=list(ex.map(make,ids,['wide']*len(ids),[(2560,1440)]*len(ids)))
    n=len(ids); o=Image.new('RGB',(n*250,520+150),'white')
    for k,(p,w) in enumerate(zip(a,b)): o.paste(p.resize((240,520)),(k*250,0)); o.paste(w.resize((246,138)),(k*250,526))
    o.save(O/'sheet.png'); print(o.size)
