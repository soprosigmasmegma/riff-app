import asyncio, json, sys, io
from playwright.async_api import async_playwright
S='/tmp/riff-preview'
B='http://localhost:8765'
titles=[('Short One','Artist'),('A Really Quite Absurdly Long Track Title That Goes On And On (Official Extended Remastered Video 2024)','The Extraordinarily Long Named Band Feat. Another Very Long Featured Artist'),('Midnight City','M83'),('Blinding Lights','The Weeknd'),('夜に駆ける','YOASOBI'),('Ünïcödé Âccents','Bjørk & Sigur Rós'),('No Role Modelz','J. Cole'),('LOOOOOOOOOOOOOOOOOOOOOOOOONGWORDWITHNOSPACESATALL','x'),('Song 9','Artist 9'),('Song 10','Artist 10')]
TR=[{'id':f'loc{i}','title':t,'artist':a,'duration':40,'platform':'local','url':f'{B}/{"abc"[i%3]}.wav','thumbnail':f'{B}/cov{i%6}.png','cover':f'{B}/cov{i%6}.png','addedAt':1760000000000-i*1000} for i,(t,a) in enumerate(titles)]
def seed(light):
    d={'devsize_favorites':TR,'devsize_history':TR[:8],'riff_local_tracks':TR,'devsize_playlists':[{'id':'pl_1','name':'My very long playlist name that might overflow its card on a phone','tracks':TR[:5]},{'id':'pl_2','name':'Gym','tracks':TR[2:4]}],'riff_search_history':[{'type':'query','query':'daft punk'},{'type':'query','query':'m83'}]}
    s="if(!localStorage.getItem('__seeded')){"+''.join(f"localStorage.setItem('{k}',{json.dumps(json.dumps(v))});" for k,v in d.items())+"localStorage.setItem('riff_welcome_done','1');localStorage.setItem('__seeded','1');"
    if light: s+="localStorage.setItem('riff_theme_mode','light');"
    return s+"}"
async def route(r):
    u=r.request.url
    if u.startswith(B) or u.startswith('data:') or u.startswith('blob:'): return await r.continue_()
    if r.request.resource_type=='image': return await r.fulfill(path=S+'/www/cov1.png',content_type='image/png')
    return await r.fulfill(body='{}',content_type='application/json',headers={'access-control-allow-origin':'*'})
async def start(p,light=False,vw=412,vh=915):
    b=await p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
    c=await b.new_context(viewport={'width':vw,'height':vh},is_mobile=True,has_touch=True,service_workers='block')
    await c.route('**/*',route); await c.add_init_script(seed(light))
    pg=await c.new_page(); logs=[]
    pg.on('console', lambda m: logs.append(m.type+': '+m.text[:250]) if m.type=='error' else None)
    pg.on('pageerror', lambda e: logs.append('PAGEERROR '+str(e)[:300]))
    await pg.goto(B+'/index.html'); await pg.wait_for_timeout(4000)
    return b,pg,logs
