const version = 'prairiejobs-public-v3'
const files = ['/','/app.js','/format.js','/discovery.js','/icons.js','/style.css','/manifest.webmanifest','/dm-sans.woff2','/logo.svg','/prairie.svg','/icon-180.png','/icon-192.png','/icon-512.png']
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(version).then(async cache=>{
    await cache.addAll(files)
    const response = await fetch('/api/jobs')
    if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
      await cache.put('/api/jobs',response)
    }
    await self.skipWaiting()
  }))
})
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for (const key of await caches.keys()) if (key.startsWith('prairiejobs-') && key!==version) await caches.delete(key)
    await self.clients.claim()
  })())
})
self.addEventListener('fetch',event=>{
  const url = new URL(event.request.url)
  if(event.request.method!=='GET'||url.origin!==self.location.origin) return
  const jobs=url.pathname==='/api/jobs'
  if(!jobs && !files.includes(url.pathname)) return
  event.respondWith((async()=>{
    const cache=await caches.open(version)
    if(!jobs) return (await cache.match(url.pathname)) || fetch(event.request)
    try {
      const res=await fetch(event.request)
      if(res.ok && res.headers.get('content-type')?.includes('application/json')) {
        await cache.put('/api/jobs',res.clone())
        return res
      }
    } catch {}
    const cached=await cache.match('/api/jobs')
    return cached ? new Response(cached.body,{headers:{'Content-Type':'application/json','X-Offline':'1'}}) : Response.error()
  })())
})
