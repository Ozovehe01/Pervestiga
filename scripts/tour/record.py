# Records the landing's experiment (components/app/tour.tsx): four attempts at train.py, each really run.
# Every score is checked against what the file itself prints. Needs numpy.
#   python record.py > ../../src/lib/tour/spirals.json
import json, subprocess, sys, time
import numpy as np
src=open(__file__.replace('record.py','train.py')).read()
head=src[:src.index('sizes, lr =')]
g={}; exec(head,g); spirals,Net=g['spirals'],g['Net']
A=[([],.3),([8],.3),([32]*3,.3),([32]*3,.01)]
G=44; ax=np.linspace(-1.12,1.12,G); grid=np.stack([np.tile(ax,G),np.repeat(ax,G)],1)
out=[]
SNAP=[0,10,25,45,70,100,150,220,320,480,720,1200]
for sizes,lr in A:
    x,y=spirals(400,1); new,truth=spirals(1000,2); net=Net([2,*sizes,1],lr); loss=[]; acc=[]; fields=[]
    snaps=SNAP if lr==.01 else [1200]
    for step in range(1201):
        if step in snaps: fields.append(''.join('0123456789abcdef'[min(15,int(v*16))] for v in net.forward(grid)))
        if step==1200: break
        l=net.train(x,y)
        if step%15==0: loss.append(round(float(l),4)); acc.append(round(float(np.mean((net.forward(new)>.5)==truth)),3))
    final=float(np.mean((net.forward(new)>.5)==truth))
    # the same numbers the file itself prints
    code=src.replace('sizes, lr = [32, 32, 32], 0.01 ',f'sizes, lr = {sizes}, {lr} ')
    t=time.time(); said=subprocess.run([sys.executable,'-c',code],capture_output=True,text=True).stdout.strip(); ms=int((time.time()-t)*1000)
    assert f'{final:.1%}' in said,(final,said)
    out.append(dict(sizes=sizes,lr=lr,accuracy=round(final,3),said=said,ms=ms,loss=loss,seen=acc,fields=fields)); print(sizes,lr,said,ms,file=sys.stderr)
x,y=spirals(400,1)
json.dump(dict(grid=G,snaps=SNAP,points=[[round(float(a),2),round(float(b),2),int(c)] for (a,b),c in zip(x[:260],y[:260])],attempts=out),sys.stdout,separators=(',',':'))
