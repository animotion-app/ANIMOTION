import numpy as np, sys, json
from PIL import Image, ImageOps
from scipy.optimize import least_squares
sys.path.insert(0,'.')
HOOD=[[0,273],[100,138],[200,85],[300,57],[400,36],[500,21],[600,18],[700,12],[800,3],[900,2],[1000,1],[1100,2],[1200,5],[1300,10],[1400,19],[1500,37],[1600,67],[1700,84],[1800,128],[1900,196],[1920,240]]
hx=np.array([h[0] for h in HOOD],float); hy=np.array([h[1] for h in HOOD],float)
im=ImageOps.exif_transpose(Image.open(sys.argv[1])).convert('RGB')
L=np.array(im).astype(np.float32).mean(2); Hh,Ww=L.shape
thr=float(sys.argv[2]) if len(sys.argv)>2 else 22
pts={'left':[],'right':[],'bottom':[],'top':[]}
Y0,Y1,XMIN=[int(v) for v in sys.argv[4].split(',')] if len(sys.argv)>4 else (680,1070,90)
for y in range(Y0,Y1,10):
    xs=np.where(L[y,60:Ww-20]>thr)[0]+60
    xs=xs[xs>XMIN]
    if len(xs): pts['left'].append((xs.min(),y)); pts['right'].append((xs.max(),y))
T0,T1=[int(v) for v in sys.argv[7].split(',')] if len(sys.argv)>7 else (260,1900)
for x in range(T0,T1,20):
    ys=np.where(L[380:1300,x]>thr)[0]+380
    N0,N1=[int(v) for v in sys.argv[5].split(',')] if len(sys.argv)>5 else (800,1280)
    if len(ys) and not (N0 <= x <= N1): pts['top'].append((x,ys.min()))
B0,B1=[int(v) for v in sys.argv[6].split(',')] if len(sys.argv)>6 else (400,1940)
for x in range(B0,B1,20):
    col=L[850:1300,x]; ys=np.where(col>thr)[0]+850
    # the face's last bright row before the bezel (skip reflections further down: first gap of 6 dark rows)
    if not len(ys): continue
    last=ys[0]
    for v in ys[1:]:
        if v-last>6: break
        last=v
    BN=[int(v) for v in sys.argv[8].split(',')] if len(sys.argv)>8 else (0,0)
    if not (BN[0] <= x <= BN[1]): pts['bottom'].append((x,last))
P={k:np.array(v,float) for k,v in pts.items()}
def proj(h,xy):   # photo -> panel
    Hm=np.append(h,1).reshape(3,3); p=np.c_[xy,np.ones(len(xy))]@Hm.T; return p[:,:2]/p[:,2:3]
def res(h):
    r=[]
    r.append(proj(h,P['left'])[:,0]-0)
    r.append(proj(h,P['right'])[:,0]-1920)
    b=proj(h,P['bottom']); r.append(b[:,1]-720)
    t=proj(h,P['top']); r.append(t[:,1]-np.interp(t[:,0],hx,hy))
    return np.concatenate(r)
# start: an affine from the rough box
bx0=np.median(P['left'][:,0]); bx1=np.median(P['right'][:,0]); by0=P['top'][:,1].min(); by1=np.median(P['bottom'][:,1])
sx=1920/(bx1-bx0); sy=720/(by1-by0)
h0=np.array([sx,0,-bx0*sx, 0,sy,-by0*sy, 0,0])
r=least_squares(res,h0,x_scale=np.abs(h0)+1e-6,loss='soft_l1',f_scale=3)
print('rms px',np.sqrt(np.mean(res(r.x)**2)).round(2), 'max', np.abs(res(r.x)).max().round(1))
for k in P: 
    q=proj(r.x,P[k]); print(k, len(P[k]))
json.dump(list(r.x),open(sys.argv[3] if len(sys.argv)>3 else '/tmp/H.json','w'))
h=r.x
for k,tgt in [('left',None),('right',None),('bottom',None),('top',None)]:
    q=proj(h,P[k])
    if k=='left': e=q[:,0]
    elif k=='right': e=q[:,0]-1920
    elif k=='bottom': e=q[:,1]-720
    else: e=q[:,1]-np.interp(q[:,0],hx,hy)
    bad=[(int(P[k][i][0]),int(P[k][i][1]),round(float(e[i]),1)) for i in range(len(e)) if abs(e[i])>8]
    print(k,'med',np.median(np.abs(e)).round(1),'bad',bad[:12])
