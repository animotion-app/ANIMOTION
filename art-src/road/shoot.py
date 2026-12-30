import sys,json,base64,io,http.server,threading,functools
from PIL import Image
from playwright.sync_api import sync_playwright
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8155),functools.partial(Q,directory='/tmp/rv')); threading.Thread(target=srv.serve_forever,daemon=True).start()
def run(jobs,cb):
    with sync_playwright() as p:
        b=p.chromium.launch(args=['--use-angle=swiftshader','--enable-unsafe-swiftshader']); g=b.new_page(); g.on('console',lambda m:print('js',m.text[:300])); g.on('pageerror',lambda e:print('ERR',str(e)[:400]))
        g.goto('http://127.0.0.1:8155/cars.html'); g.wait_for_function('window.ready===true',timeout=60000)
        if any(j[0]=='mine' for j in jobs): g.evaluate('window.preload()'); g.wait_for_function('window.photo===true')
        for j in jobs:
            r=g.evaluate('(a)=>window.shot(...a)',list(j)); im=Image.open(io.BytesIO(base64.b64decode(r['url'].split(',')[1]))).convert('RGBA'); cb(j,im,r)
        b.close()
if __name__=='__main__':
    ims=[]
    run([('own',13,0,0,150),('own',13,25,0,150),('car',13,-20,0,150),('car',14,0,1,150),('suv',13,30,0,150),('van',15,-20,0,130),('truck',18,18,0,90),('bike',13,-15,0,170),('person',13,10,0,170)],lambda j,i,r:ims.append(i.crop(i.getbbox())))
    W=1500;x=y=hm=0;c=Image.new('RGBA',(W,1300),(110,112,122,255))
    for i in ims:
        if x+i.width>W: x=0;y+=hm+6;hm=0
        c.alpha_composite(i,(x,y)) if y+i.height<1300 else None; x+=i.width+8; hm=max(hm,i.height)
    c.convert('RGB').save('/tmp/rv/out/sheet.png')
