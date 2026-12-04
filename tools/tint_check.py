#!/usr/bin/env python3
# Lays BMW colour's mask (oem_tint.js, ported) over a photo of the cluster to see where the colour lands: the glass spans
# x 122..1972, y 445..1135 in a 2016 x 1512 iPhone photo held level (adjust for another photo). Mind EXIF orientation.
#   python3 tools/tint_check.py photo.jpg out.png
import numpy as np, json, subprocess, sys
from PIL import Image
G=json.loads(subprocess.check_output(['node','-e',"""
const SC=require(require('path').resolve('shared/showcase.js'));
const g=SC.makeGeo({ L: 110, T: 42, B: 604, rTL: 262, rBL: 276, x0: 452, x1: 716, small: 369 });
console.log(JSON.stringify(g))"""]))
TWIN=[600,140,720,452]; TLEAN=156
W,H=1920,720
y,x=np.mgrid[0:H,0:W].astype(np.float32)
def sstep(e0,e1,v):
    t=np.clip((v-e0)/(e1-e0),0,1); return t*t*(3-2*t)
def sdo(px,py):
    cx=G['L']+1000; cy=(G['T']+G['B'])/2; bx=1000; by=(G['B']-G['T'])/2
    dx=px-cx; dy=py-cy
    r=np.where(dx<0, np.where(dy<0,G['rTL'],G['rBL']),0)
    qx=np.abs(dx)-bx+r; qy=np.abs(dy)-by+r
    return np.minimum(np.maximum(qx,qy),0)+np.hypot(np.maximum(qx,0),np.maximum(qy,0))-r
def spar(px,py):
    cTL=G['cTL']; cBL=G['cBL']; seg=G['seg']; mid=(cTL[1]+cBL[1])/2
    out=seg[0]+seg[1]+seg[2]+seg[3]+px-cTL[0]
    out=np.where(px<cTL[0], seg[0]+seg[1]+seg[2]+G['rTL']*np.arctan2(cTL[1]-py,cTL[0]-px), out)
    out=np.where((py>=cTL[1])&(px<cTL[0]), seg[0]+seg[1]+cBL[1]-py, out)
    out=np.where(py>=cBL[1], seg[0]+G['rBL']*(np.pi/2-np.arctan2(py-cBL[1],cBL[0]-px)), out)
    out=np.where((py>=mid)&(px>=cBL[0]), G['x0']-px, out)
    return out
S=G['S']
def side(px,py,val,red,isRev,small):
    sd=sdo(px,py); s=spar(px,py); f=s/S
    m=sstep(46,22,sd)*sstep(-128,-98,sd)*sstep(S+60,S+20,s)
    bottom=(s<=0)*sstep(26,12,np.abs(py-(G['B']-4)))*sstep(880,840,px)
    m=np.maximum(m*sstep(-24,0,s),bottom)
    nd=np.abs(s-val*S); m=m*(sstep(14,26,nd)+(sd<=-75))
    m=m*(1-isRev*sstep(red-0.17,red-0.12,f)*sstep(-70,-40,sd))
    dx=px-G['cBL'][0]; dy=py-G['cBL'][1]; r=np.hypot(dx,dy); a=np.degrees(np.arctan2(dy,-dx)); fs=(50-a)/34
    R=G['small']; sm=sstep(R+50,R+28,r)*sstep(R-84,R-62,r)*sstep(0.02,0.12,fs)*sstep(1.35,1.15,fs)
    sm=sm*(sstep(0.035,0.075,np.abs(fs-small))+(r<=R-40))
    return np.maximum(m,sm)
qx=W-x
ml=side(x,y,0,2,0,0.12); mr=side(qx,y,0,0.875,1,0.45)
m=np.where(x<W/2,ml,mr)
wl=TWIN[0]+(y-TWIN[1])*(TLEAN/TWIN[3])
inWin=sstep(wl-30,wl+10,x)*sstep(W-wl+30,W-wl-10,x)*sstep(TWIN[1]-40,TWIN[1],y)*sstep(TWIN[1]+TWIN[3]+26,TWIN[1]+TWIN[3]+6,y)
m=m*(1-inWin)*sstep(634,620,y)*sstep(44,66,np.hypot(np.minimum(x,qx)-40,y-242))*sstep(46,64,np.hypot(x-524,y-589))
# onto the photo: glass x 122..1972, y 445..1135
from PIL import ImageOps; ph=ImageOps.exif_transpose(Image.open(sys.argv[1])).convert('RGB'); print(ph.size); P=np.array(ph).astype(np.float32)
mi=Image.fromarray((m*255).astype(np.uint8)).resize((1850,690),Image.BILINEAR)
M=np.zeros(P.shape[:2],np.float32); M[445:1135,122:1972]=np.array(mi)/255.0
over=P.copy(); over[...,1]=P[...,1]*(1-M*0.85); over[...,0]=np.maximum(P[...,0],M*120)
Image.fromarray(over.clip(0,255).astype(np.uint8)).crop((100,420,2000,1160)).resize((1140,444)).save(sys.argv[2])
