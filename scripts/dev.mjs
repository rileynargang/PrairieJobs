import http from 'node:http'
import worker from '../dist/server/index.js'
const arg=process.argv.indexOf('--port')
const port=Number(arg<0?(process.env.PORT || 4173):process.argv[arg+1])
if(!Number.isInteger(port) || port<1 || port>65535) throw Error('Choose a valid port')
const values=new Map()
const bucket={
  head:async k=>values.get(k),
  get:async k=>values.get(k),
  put:async(k,text,opts={})=>{
    const old=values.get(k)
    if(opts.onlyIf?.etagMatches && old?.etag!==opts.onlyIf.etagMatches || opts.onlyIf?.etagDoesNotMatch==='*' && old)return null
    const obj={etag:crypto.randomUUID(),customMetadata:opts.customMetadata,uploaded:new Date(),text:async()=>text,json:async()=>JSON.parse(text)}
    values.set(k,obj)
    return obj
  }
}
http.createServer(async(req,res)=>{
  const request=new Request('http://localhost'+req.url,{method:req.method,headers:req.headers})
  const out=await worker.fetch(request,{BUCKET:bucket})
  res.writeHead(out.status,Object.fromEntries(out.headers))
  res.end(new Uint8Array(await out.arrayBuffer()))
}).listen(port,'127.0.0.1',()=>console.log('PrairieJobs running at http://127.0.0.1:'+port))
