const headers = {
  'Cache-Control':'no-store',
  'Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff',
  'Content-Security-Policy':"default-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'"
}
const json = (data,status=200) => Response.json(data,{headers,status})
const bytes = ascii=>Uint8Array.from(atob(ascii),c=>c.charCodeAt(0))
const wait = ms=>new Promise(done=>setTimeout(done,ms))
const origin = 'https://www.saskjobs.ca/jsp/joborder/'
const indexKey='listings.json', runKey='sync.json'
let seed, memory

async function getSeed(){
  if (!seed) {
    const stream = new Response(bytes(encodedSeed)).body.pipeThrough(new DecompressionStream('gzip'))
    const raw=await new Response(stream).text()
    seed={raw,ids:new Set(JSON.parse(raw).jobs.map(job=>job.id)),version:seedTime}
  }
  return seed
}
async function readIndex(store){
  try{
    const head=await store.head(indexKey)
    if(!head || Number(head.customMetadata?.version)<=seedTime)return await getSeed()
    if(head.etag!==memory?.etag){
      const obj=await store.get(indexKey)
      const raw=await obj.text()
      memory={raw,ids:new Set(JSON.parse(raw).jobs.map(job=>job.id)),etag:obj.etag,version:Number(obj.customMetadata.version)}
    }
    return memory
  }catch(e){
    console.error('Index read failed',e.message)
    return memory||getSeed()
  }
}

async function upstream(relative){
  const controller=new AbortController()
  const timeout=setTimeout(()=>controller.abort(),8500)
  try{
    const res=await fetch(origin+relative,{redirect:'error',signal:controller.signal,
      headers:{Accept:'text/html','User-Agent':'PrairieJobs/1.0 (Saskatchewan job search)'}})
    if(!res.ok){
      const error=Error('SaskJobs HTTP '+res.status)
      if(res.status===429)error.retryAfter=Math.max(300,Number(res.headers.get('Retry-After'))||0)
      throw error
    }
    const html=await res.text()
    if(html.length>2000000)throw Error('Unexpected page size')
    return html
  }finally{clearTimeout(timeout)}
}

async function jobDetail(id,store){
  const index=await readIndex(store)
  if(!index.ids.has(id))return json({error:'Listing no longer active'},404)
  const key='posting/'+id+'.json'
  let cached
  try{
    cached=await store.get(key)
    if(cached && Date.now()-cached.uploaded.getTime()<3600000)return json(await cached.json())
  }catch{}
  try{
    const data=parsePosting(await upstream('detail.jsp?job_order_id='+id))
    try{await store.put(key,JSON.stringify(data))}catch{}
    return json(data)
  }catch(e){
    console.warn('Detail unavailable',e.message)
    return json({error:'Check the original posting'},502)
  }
}

// Each on-open refresh has one lease across visitors. No data or URLs are
// accepted from clients. Only the last complete result is exposed to readers.
async function refresh(request,store){
  const action=request.headers.get('X-PrairieJobs')
  const start=action==='open'
  const poll=action==='continue'
  if(request.method==='POST' && !start && !poll)return json({error:'Invalid request'},400)
  const current=await store.get(runKey)
  const state=current?await current.json():{}
  const now=Date.now()
  const updated=Math.max(seedTime,state.updated||0)
  const running=()=>json({state:'running',updated,delay:1100})
  if(state.retryAt>now)return json({state:'failed',updated})
  if(state.leaseUntil>now)return json({state:'running',updated,delay:3200})
  const active=state.next>1 && now-state.started<900000
  if((!start && !active)||request.method==='GET')return json({state:active?'running':'idle',updated})
  if(state.after>now)return running()
  const run=active?state:{started:now,next:1,pages:1,jobs:[],updated}
  const lease=await store.put(runKey,JSON.stringify({...run,leaseUntil:now+26000}),
    {onlyIf:current?{etagMatches:current.etag}:{etagDoesNotMatch:'*'}})
  if(!lease)return running()
  const save=data=>store.put(runKey,JSON.stringify(data),{onlyIf:{etagMatches:lease.etag}})
  try{
    const known = new Set(run.jobs.map(job=>job.id))
    for(let i=0; i<5 && run.next<=run.pages; i++){
      if(i>0){
        if(Date.now()-now>4500)break
        await wait(1000)
      }
      const page=run.next
      const html=await upstream(page===1?'listing.jsp':'listing.jsp?filter_by=2&catsort=0&page='+page)
      const result=parseResults(html)
      if(page===1)run.pages=result.pages
      const before=known.size
      for(const job of result.jobs)if(!known.has(job.id)){
        known.add(job.id)
        run.jobs.push(job)
      }
      if(known.size===before)throw Error('Repeated page')
      run.next++
    }
    if(run.next<=run.pages){
      await save({...run,leaseUntil:0,after:Date.now()+1000})
      return running()
    }
    const version=Date.now()/1000
    const raw=JSON.stringify({jobs:run.jobs,updated:new Date(version*1000).toISOString()})
    const obj=await store.put(indexKey,raw,{customMetadata:{version:String(version)}})
    memory={raw,ids:known,version,etag:obj.etag}
    await save({updated:version,after:Date.now()+1000})
    return json({state:'idle',updated:version})
  }catch(e){
    console.warn('Listing refresh failed',run.next,e.message)
    await save({updated,retryAt:Date.now()+(e.retryAfter||30)*1000})
    return json({state:'failed',updated})
  }
}

export default {
  async fetch(request,env){
    const url=new URL(request.url)
    const path=url.pathname==='/'?'/index.html':url.pathname
    const read=request.method==='GET'||request.method==='HEAD'
    try{
      if(path==='/api/refresh' && (read||request.method==='POST'))return await refresh(request,env.BUCKET)
      if(!read)return json({error:'Method not allowed'},405)
      if(path==='/api/jobs'){
        const index=await readIndex(env.BUCKET)
        return new Response(index.raw,{headers:{...headers,'Content-Type':'application/json; charset=utf-8'}})
      }
      const match=path.match(/^\/api\/jobs\/([0-9]{1,12})(?:\/application)?$/)
      if(match)return await jobDetail(match[1],env.BUCKET)
      if(!Object.hasOwn(assets,path))return json({error:'Not found'},404)
      const [mime,body,binary]=assets[path]
      return new Response(request.method==='HEAD'?null:binary?bytes(body):body,
        {headers:{...headers,'Content-Type':mime,'Cache-Control':'no-cache'}})
    }catch(e){
      console.error('Could not load data',e.message)
      return json({error:'Temporarily unavailable'},503)
    }
  }
}
