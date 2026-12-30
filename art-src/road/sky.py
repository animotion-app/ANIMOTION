import numpy as np,json,zlib,base64
from PIL import Image
W,H=2400,190; rng=np.random.default_rng(5)
def noise(cx,cy,seed):
    r=np.random.default_rng(seed).random((cy+2,cx)); u=np.arange(W)/W*cx; v=np.linspace(0,cy,H); i=u.astype(int); j=np.minimum(v.astype(int),cy); fu=u-i; fv=v-j; fu=fu*fu*(3-2*fu); fv=fv*fv*(3-2*fv)
    g=lambda a,b:r[np.minimum(a,cy+1)][:,b%cx]; return (g(j,i)*(1-fu)+g(j,i+1)*fu)*(1-fv)[:,None]+(g(j+1,i)*(1-fu)+g(j+1,i+1)*fu)*fv[:,None]
def fbm(cx,cy,s): return sum(noise(cx*2**k,max(1,int(cy*2**k)),s+k)*.5**k for k in range(5))/1.94
X=np.arange(W)[None]/W; Y=np.linspace(0,1,H)[:,None]
def mix(a,b,t): return a+(b-a)*t[...,None]
S=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
col=lambda *c:np.array(c,float)
def ramp(st):
    o=np.zeros((H,W,3)); y=np.broadcast_to(Y,(H,W)); o[:]=st[0][1]
    for (a,c),(b,d) in zip(st,st[1:]): o=np.where((y>=a)[...,None],mix(np.broadcast_to(col(*c),o.shape),col(*d),np.clip((y-a)/(b-a),0,1)),o)
    return o
sunx=.31
def ang(x0): d=np.abs(X-x0); return np.minimum(d,1-d)
def land(o,cols,seed):
    # far hills, then a low dark tree line, tiling round
    for k,(c,base,amp,f) in enumerate(cols):
        r=np.random.default_rng(seed+k); n=np.zeros(W); u=np.arange(W)/W*2*np.pi
        for q in range(1,f): n+=np.sin(u*q+r.random()*6.3)*r.random()/q**(.75 if k<len(cols)-1 else .35)
        n=(n-n.min())/(n.max()-n.min()); top=H-(base+amp*n)
        m=np.clip(np.arange(H)[:,None]-top[None],0,1); o=mix(o,col(*c),m)
    return o
def make(kind):
    cl=fbm(9,3,20); cl2=fbm(16,7,40)
    if kind=='dusk':
        o=ramp([(0,(52,72,122)),(.45,(112,118,160)),(.75,(206,150,140)),(1,(250,186,130))])
        d=ang(sunx); o+=col(255,150,70)[None,None]*(np.exp(-(d/.10)**2)*S(.2,1,Y))[...,None]*.42
        r=np.hypot(d*W,(Y-.86)*H); o=mix(o,col(255,238,200),np.broadcast_to(np.exp(-(r/20)**2.2),(H,W))); o+=col(255,190,110)*np.exp(-r/75)[...,None]*.5
        m=S(.50,.72,cl*.65+cl2*.35)*S(1.05,.3,Y)*.75; lit=mix(np.full((H,W,3),1.)*col(112,96,128),col(255,176,130),np.broadcast_to(np.exp(-(d/.22)**2)*S(.1,.8,Y),(H,W))); o=o*(1-m[...,None])+lit*m[...,None]
        o=land(o,[((150,118,138),13,13,9),((96,80,102),8,9,14),((40,40,50),3,6,150)],3)
    elif kind=='day':
        o=ramp([(0,(62,118,190)),(.6,(134,180,222)),(1,(206,224,234))]); m=S(.50,.74,cl*.65+cl2*.35)*S(1.1,.4,Y)*.9; o=mix(o,col(246,248,250),m)
        o=land(o,[((150,174,190),13,13,9),((110,136,136),8,9,14),((58,82,60),3,6,150)],3)
    else:
        o=ramp([(0,(6,10,24)),(.6,(14,22,46)),(1,(40,46,72))]); s=(rng.random((H,W))>.9985)*rng.random((H,W))*(1-Y); o+=(s*230)[...,None]; m=S(.5,.75,cl*.65+cl2*.35)*.5; o=mix(o,col(20,26,44),m); o+=col(120,90,50)*(np.exp(-(ang(.62)/.08)**2)*S(.6,1,Y))[...,None]*.5
        o=land(o,[((26,30,48),13,13,9),((16,20,34),8,9,14),((8,10,16),3,6,150)],3)
        rr=np.random.default_rng(9)
        for _ in range(70): x=int(rr.random()*W); y=H-2-int(rr.random()*7); o[y,x:x+1]=col(255,206,130)*(.4+.6*rr.random())
    return np.clip(o+rng.random((H,W,1))*1.2-.6,0,255).astype(np.uint8)
res={}
for k in('dusk','day','night'):
    a=make(k); Image.fromarray(a).save(f'/tmp/rv/out/sky-{k}.png'); p=a.transpose(2,0,1).astype(np.int16); p[...,1:]-=p[...,:-1].copy(); z=zlib.compress(p.astype(np.uint8).tobytes(),9); print(k,len(z)); res[k]=dict(w=W,h=H,z=base64.b64encode(z).decode())
json.dump(res,open('/tmp/rv/road-sky.json','w'))
Image.fromarray(np.concatenate([np.array(Image.open(f'/tmp/rv/out/sky-{k}.png')) for k in('dusk','day','night')])).save('/tmp/rv/out/skies.png')
