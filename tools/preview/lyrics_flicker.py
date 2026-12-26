# Lyrics flicker check: python3 lyrics_flicker.py none|clock|lag|clock-lag CPU_SLOWDOWN
# "resets" = the word highlight restarting (visible flicker). Needs setup.sh and serve.py running.
import asyncio, json
from lib import *
import lib
lib.TR[0]['title']='Midnight Harbour'; lib.TR[0]['artist']='The Lanterns'
WORDS=['Stretch','every','single','word','today']
def lrc(): return '\n'.join(f'[00:{5+i*5:02d}.00] Stretch every single word today part{i}' for i in range(6))
def plus():
    lines=[]
    for i in range(6):
        t=(3+i*5)*1000
        syl=[{'time':t,'duration':400,'text':'Stretch '},{'time':t+500,'duration':200,'text':'ev'},{'time':t+700,'duration':200,'text':'ery '},
             {'time':t+1000,'duration':2000,'text':'single '},{'time':t+3200,'duration':400,'text':'word '},{'time':t+3700,'duration':400,'text':'today '},{'time':t+4200,'duration':300,'text':f'part{i}'}]
        lines.append({'time':t,'duration':4600,'text':f'Stretch every single word today part{i}','syllabus':syl})
    return {'type':'Word','metadata':{'source':'Apple','totalDuration':'0:50.000'},'lyrics':lines}
import sys
JIT=sys.argv[1]; CPU=int(sys.argv[2])
async def main():
    async with async_playwright() as p:
        b,pg,logs=await start(p)
        track=await pg.evaluate("()=>{const t=JSON.parse(localStorage.devsize_favorites)[0];return {title:t.title,artist:t.artist}}")
        asked=[]
        entry={'id':1,'trackName':track['title'],'artistName':track['artist'],'duration':40,'syncedLyrics':lrc()}
        H={'access-control-allow-origin':'*'}
        async def lr(r):
            asked.append(r.request.url[:200]); await asyncio.sleep(0.8 if '/api/get' in r.request.url else 0.1)
            await r.fulfill(body=json.dumps([entry] if 'search' in r.request.url else entry),content_type='application/json',headers=H)
        async def lp(r):
            asked.append(r.request.url[:200]); await r.fulfill(body=json.dumps(plus()),content_type='application/json',headers=H)
        await pg.context.route('**/lrclib.net/**',lr); await pg.context.route('**/lyricsplus.*/**',lp)
        await pg.evaluate("()=>{window.__f=[];const o=window.fetch;window.fetch=async(...a)=>{const u=String(a[0]&&a[0].url||a[0]);const r=await o(...a);if(u.includes('lyrics'))r.clone().text().then(t=>window.__f.push([u.slice(u.indexOf('/api'),u.indexOf('/api')+90),t.slice(0,200)]));return r}}")
        await pg.click('#sp-quick .sp-tile:nth-child(2)'); await pg.wait_for_timeout(150)
        await pg.evaluate("()=>{state.currentTrack.platform='youtube';state.currentTrack.source='youtube';}")
        await pg.wait_for_timeout(4000)
        await pg.mouse.click(120,808); await pg.wait_for_timeout(1200)
        await pg.click('#btn-tvk-lyrics-toggle'); await pg.wait_for_timeout(1000)
        await pg.evaluate("""(JIT)=>{
          const a=el.nativeAudio;
          const d=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'currentTime');
          if(JIT.includes('clock')){let shown=0,last=0;Object.defineProperty(a,'currentTime',{configurable:true,set(v){shown=v;d.set.call(a,v)},get(){const n=performance.now();const r=d.get.call(a);if(n-last>100+Math.random()*120){last=n;shown=r+(Math.random()-.5)*.09}return shown}})}
          if(JIT.includes('lag')){Object.defineProperty(AudioContext.prototype,'outputLatency',{configurable:true,get(){return 0.04+Math.random()*0.16}})}
        }""", JIT)
        await pg.evaluate("()=>{el.nativeAudio.currentTime=2;el.nativeAudio.play()}"); await pg.wait_for_timeout(1500)
        cdp=await pg.context.new_cdp_session(pg); await cdp.send('Emulation.setCPUThrottlingRate',{'rate':CPU})
        await pg.evaluate("""()=>{window.__resets=[];window.__clk=[];const v=document.getElementById('tvk-braccato-lyrics');const p=Object.getOwnPropertyDescriptor(v.constructor.prototype,'currentTime');Object.defineProperty(v,'currentTime',{configurable:true,get(){return p.get.call(v)},set(x){window.__clk.push([performance.now(),x]);p.set.call(v,x)}})}""")
        await pg.wait_for_timeout(14000)
        r=await pg.evaluate("""()=>{const c=window.__clk;let back=0,hold=0,jump=0,speed=[];for(let i=1;i<c.length;i++){const dt=(c[i][0]-c[i-1][0])/1000,dv=c[i][1]-c[i-1][1];if(dv<-0.001)back++;else if(dv<0.2*dt)hold++;else if(dv>dt*2&&dv>0.03)jump++}return {ticks:c.length,back,hold,jump,resets:window.__resets.length,first:window.__resets.slice(0,4)}}""")
        print(JIT,CPU,r)
        await b.close()
asyncio.run(main())
