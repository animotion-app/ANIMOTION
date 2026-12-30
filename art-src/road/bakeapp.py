import json,zlib,base64,numpy as np
src=open('/tmp/rv/shoot.py').read().replace('window.shot(...a)','window.shotc(...a)').replace('8155','8157'); ns={'__name__':'x'}; exec(src,ns)
HC=4.6; out=[]; blob=bytearray()
jobs=[('mine',14.5,a,HC,84) for a in range(-32,33,8)]
for k,step in(('car',15),('van',30),('truck',30),('bike',30)):
    for d,p in((17,62),(38,30)):
        if k=='truck' and d==17: d,p=22,40
        jobs+=[(k,d,a,HC,p) for a in range(0,181,step)]
jobs+=[('person',17,0,HC,62)]
def cb(j,im,r):
    k,d,a,h,p=j; b=im.getbbox(); im=im.crop(b); x=np.asarray(im).copy(); x[x[...,3]<6]=0
    pl=x.transpose(2,0,1).astype(np.int16); pl[...,1:]-=pl[...,:-1].copy(); z=zlib.compress(pl.astype(np.uint8).tobytes(),9)
    out.append([ 'own' if k=='mine' else k,d,a,round(p,3),im.width,im.height,round(r['ax']-b[0],1),round(r['ay']-b[1],1),len(blob),len(z)]); blob.extend(z)
ns['run'](jobs,cb)
A='/home/claude/animotion/apps/custom_allinone/art/'; json.dump({'%02d'%i:base64.b64encode(bytes(blob[s[8]:s[8]+s[9]])).decode() for i,s in enumerate(out)},open(A+'road-cars.json','w'),separators=(',',':')); json.dump([s[:8] for s in out],open(A+'road-list.json','w'),separators=(',',':'))
print(len(out),'z KB',len(blob)//1024,'raw MB',sum(s[4]*s[5]*4 for s in out)/1e6,'own MB',sum(s[4]*s[5]*4 for s in out if s[0]=='own')/1e6,'biggest KB',max(s[4]*s[5]*4 for s in out)//1024)
