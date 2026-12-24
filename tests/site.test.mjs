import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../dist/server/index.js'
import {parsePosting,parseResults} from '../worker/parser.js'

const fixture = '<table><tr><td><a href="detail.jsp?job_order_id=123">A &amp; B</a><br><span>NOC 12345</span></td><td>Neighbourhood</td><td>MOOSE JAW</td><td>23-Dec-2026</td><td>2</td></tr></table>'
const detail='<div class="left_job_order"><strong>How To Apply?:</strong></div><div class="right_job_order">Visit us</div><div id="emp_details"><div><strong>Contact Phone:</strong><br>555</div></div><!-- end emp_details --><div><h3>Description</h3><p>Long<br>text</p></div><div><h3>Skills and Abilities</h3><p>Typing</p></div>'

test('Read all job fields from an HTML result',()=>{
  assert.equal(parseResults(fixture).jobs[0].location,'Moose Jaw')
  assert.equal(parseResults(fixture).jobs[0].title,'A & B')
  assert.deepEqual(parsePosting(detail),{howToApply:'Visit us',phone:'555',description:'Long\ntext',skills:'Typing'})
  assert.throws(()=>parseResults('No data'))
})

test('The anonymous app works without credentials and updates using only upstream data',async t=>{
 const state=new Map()
 const env={BUCKET:{
   get:async k=>state.get(k),
   head:async k=>state.get(k),
   put:async(k,v,o={})=>{
     const old=state.get(k)
     if((o.onlyIf?.etagMatches && old?.etag!==o.onlyIf.etagMatches) || (o.onlyIf?.etagDoesNotMatch==='*'&&old))return null
     const record={etag:crypto.randomUUID(),customMetadata:o.customMetadata,uploaded:new Date(),json:async()=>JSON.parse(v),text:async()=>v}
     state.set(k,record)
     return record
   }
 }}
 const call=(path,options={})=>worker.fetch(new Request('https://site.test'+path,options),env)
 assert.match(await (await call('/')).text(),/PrairieJobs/)
 const first=await (await call('/api/jobs')).json()
 assert(first.jobs.length>0)
 const req={method:'POST',headers:{'X-PrairieJobs':'open'}}
 assert.equal((await call('/api/refresh',{method:'POST'})).status,400)
 t.mock.method(globalThis,'fetch',async url=>new Response(url.endsWith('listing.jsp')?fixture:detail))
 assert.equal((await (await call('/api/refresh',req)).json()).state,'idle')
 assert.equal((await (await call('/api/jobs')).json()).jobs[0].id,'123')
 assert.equal((await (await call('/api/jobs/123')).json()).howToApply,'Visit us')
 assert.equal((await call('/api/jobs/234')).status,404)
})
