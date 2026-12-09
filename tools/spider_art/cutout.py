"""Lift the swinging man and his two web lines off the owner's picture (art-src/spider/swing.png), so they can move."""
import numpy as np, cv2
from PIL import Image


def cutout(path):
    """The owner's picture with the man and both web lines lifted off: {clean, fig, webL, webR} at the picture's size
    (clean RGB with the man and webs filled in; fig RGBA; webL / webR white RGBA, alpha unblended from the sky)."""
    out = {}
    src=np.array(Image.open(path).convert('RGB'))
    H,W,_=src.shape
    f=src.astype(np.float32)
    # ---------- figure mask (refined) ----------
    x0,x1,y0,y1=185,350,175,300
    sky=np.zeros_like(f)
    for y in range(H):
        L=np.median(f[y,x0-6:x0],axis=0); R=np.median(f[y,x1:x1+6],axis=0)
        t=np.clip((np.arange(W)-x0)/(x1-x0),0,1)[:,None]
        sky[y]=L*(1-t)+R*t
    d=np.sqrt(((f-sky)**2).sum(2))
    m=np.zeros((H,W),np.uint8)
    m[y0:y1,x0:x1]=(d[y0:y1,x0:x1]>38)*255
    wh=(src.min(2)>225); m[wh&(np.arange(W)[None,:]>336)]=0
    m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,np.ones((5,5),np.uint8))
    # fill only small holes
    inv=255-m; n,lab,st,_=cv2.connectedComponentsWithStats(inv)
    for i in range(1,n):
        if st[i,4]<40: m[lab==i]=255
    n,lab,st,_=cv2.connectedComponentsWithStats(m); k=1+np.argmax(st[1:,4]); fig=((lab==k)*255).astype(np.uint8)
    print('fig bbox',st[k])
    # soft alpha: erode 1 then blur
    core=cv2.erode(fig,np.ones((3,3),np.uint8))
    alpha=cv2.GaussianBlur(core.astype(np.float32),(3,3),0.8)/255.
    # defringe: replace edge colours where alpha<1 with nearest interior colour
    rgb=f.copy()
    ring=(cv2.dilate(fig,np.ones((5,5),np.uint8))>0)&(core==0)
    inner=cv2.inpaint(src,ring.astype(np.uint8)*255,2,cv2.INPAINT_TELEA).astype(np.float32)
    # not ideal: instead pull colour from eroded interior via dilation of interior colours
    interior=cv2.erode(fig,np.ones((5,5),np.uint8))
    tmp=f.copy(); tmp[interior==0]=0; w=(interior>0).astype(np.float32)
    for _ in range(4):
        tmp2=cv2.blur(tmp,(3,3)); w2=cv2.blur(w,(3,3))
        fillc=tmp2/np.maximum(w2[...,None],1e-6)
        upd=(w==0)&(w2>0)
        tmp[upd]=fillc[upd]; w[upd]=1
    edge=(alpha>0)&(interior==0)
    rgb[edge]=0.5*rgb[edge]+0.5*tmp[edge]
    alpha=np.where(d<50,0,alpha)
    figrgba=np.dstack([rgb,alpha*255]).clip(0,255).astype(np.uint8)
    out['fig']=figrgba
    # ---------- web masks along rough paths ----------
    def polymask(pts,rad):
        mm=np.zeros((H,W),np.uint8)
        cv2.polylines(mm,[np.array(pts,np.int32)],False,255,rad*2)
        return mm>0
    disp=[(600,128),(545,50),(500,60),(500,110),(430,140),(380,190),(390,240),(440,265),(530,262),(640,245),(740,232),(820,250),(870,290),(895,340),(885,400),(850,450),(780,500),(680,550),(580,600),(480,635),(380,660),(260,678),(150,682),(60,672),(0,665)]
    lp=[(x/3,350+y/3) for x,y in disp]
    lm=polymask(lp,6)
    cb=np.zeros((H,W),bool); cb[356:398,158:206]=True
    lm|=cb
    mn=src.min(2).astype(int); mx=src.max(2).astype(int)
    whiteish=(mn>200)&((mx-mn)<45)
    webL=lm&whiteish
    rm=np.zeros((H,W),bool); rm[178:202,330:490]=True
    webR=rm&whiteish
    masks={}
    for nm,w_ in (('L',webL),('R',webR)):
        w_=w_.astype(np.uint8)*255
        n,lab,st,_=cv2.connectedComponentsWithStats(w_)
        keep=np.zeros_like(w_)
        for i in range(1,n):
            if st[i,4]>=5: keep[lab==i]=255
        masks[nm]=keep
    webL=masks['L']; webR=masks['R']
    # ---------- clean background ----------
    clean=src.copy()
    # figure: row interpolation in sky
    figd=cv2.dilate(fig,np.ones((7,7),np.uint8))
    for y in range(H):
        xs=np.where(figd[y]>0)[0]
        if len(xs)==0: continue
        # fill each run
        runs=np.split(xs,np.where(np.diff(xs)>1)[0]+1)
        for r in runs:
            a,b=r[0]-1,r[-1]+1
            L=f[y,max(a-3,0):a+1].mean(0); R=f[y,b:b+4].mean(0)
            t=np.linspace(0,1,len(r)+2)[1:-1,None]
            clean[y,r]=(L*(1-t)+R*t).astype(np.uint8)
    # add tiny noise grain match
    # webs: telea inpaint
    wm=cv2.dilate(((webL>0)|(webR>0)).astype(np.uint8)*255,np.ones((5,5),np.uint8))
    clean=cv2.inpaint(clean,wm,4,cv2.INPAINT_TELEA)
    out['clean']=clean
    # web alpha (unblend against clean)
    cf=clean.astype(np.float32)
    a=((f-cf)/np.maximum(255-cf,8)).max(2).clip(0,1)
    for nm,w_ in (('L',webL),('R',webR)):
        region=cv2.dilate(w_,np.ones((5,5),np.uint8))>0
        aa=a*region
        aa=np.where(aa>0.12,aa,0)
        aa=np.clip(aa*1.15,0,1)
        o_=np.zeros((H,W,4),np.uint8); o_[...,:3]=255; o_[...,3]=(aa*255).astype(np.uint8)
        out['web'+nm]=o_

    return out
