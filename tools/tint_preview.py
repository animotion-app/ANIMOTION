#!/usr/bin/env python3
# BMW colour on a flattened photo of the cluster (the min blend over BMW's own, needles at rest), two colours one above the other:
#   python3 tools/tint_preview.py <hue> <hue> flat.png out.png        (run from the repo root; flat.png is 1920 x 720)
import numpy as np, json, subprocess, zlib, base64, cv2, sys
from PIL import Image
info=json.loads(subprocess.check_output(['node','-e',"""const T=require('./shared/oem_tint.js'),MK=require('./shared/oem_tint_mask.js');
console.log(JSON.stringify({mask:MK.MASK,n1:T.needleAt(MK.SPEED,0,[600,470]),n2:T.needleAt(MK.REV,0,[1320,470]),c1:T.hueRgb(%s),c2:T.hueRgb(%s)}))"""%(sys.argv[1],sys.argv[2])]))
m=np.frombuffer(zlib.decompress(base64.b64decode(info['mask'])),np.uint8).reshape(360,960).astype(np.float32)/255
m=cv2.resize(m,(1920,720),interpolation=cv2.INTER_LINEAR)
yy,xx=np.mgrid[0:720,0:1920].astype(np.float32)
def seg(s):
    ax,ay,bx,by=s; pax,pay=xx-ax,yy-ay; bax,bay=bx-ax,by-ay
    h=np.clip((pax*bax+pay*bay)/max(bax*bax+bay*bay,1),0,1); return np.hypot(pax-bax*h,pay-bay*h)
def ss(e0,e1,v): t=np.clip((v-e0)/(e1-e0),0,1); return t*t*(3-2*t)
m=m*ss(13,24,seg(info['n1']))*ss(13,24,seg(info['n2']))
base=np.array(Image.open(sys.argv[3])).astype(np.float32)/255
outs=[]
for c in (info['c1'],info['c2']):
    src=1-m[...,None]*(1-np.array(c)[None,None,:])
    outs.append((np.minimum(base,src)*255).astype(np.uint8))
o=np.vstack(outs); Image.fromarray(o).resize((1152,864)).save(sys.argv[4])
