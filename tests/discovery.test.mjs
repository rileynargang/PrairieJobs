import test from 'node:test'
import assert from 'node:assert/strict'
import {matchingJobs,searchKey,alertResults,recommendations,sortApplications,followUpText,due} from '../public/discovery.js'

const today = Date.parse('2026-12-24')
const example = {id:'1',title:'Child Care Worker',date:'2026-12-24',location:'Regina',positions:4,noc:'44100',search:'child care worker regina 44100'}
const jobs=[example,{...example,id:'2',location:'Saskatoon',search:'child care worker saskatoon 44100'},
  {...example,id:'3',title:'Child Care Worker (Casual)',date:'2026-12-22'},
  {...example,id:'4',noc:'10010',title:'Financial manager',search:'financial manager regina 10010'},
  {...example,id:'5',positions:1}]
const filters={query:'care worker',city:'Regina',cats:['4'],days:3,multiple:true}
const ids=jobs=>jobs.map(job=>job.id)
test('Job alerts keep all filters and distinguish same-day additions from existing results',()=>{
  assert.deepEqual(ids(matchingJobs(jobs,filters,today)),['1','3'])
  assert.deepEqual(ids(alertResults(jobs,{filters,seen:['3']},today).fresh),['1'])
  assert.deepEqual(ids(alertResults(jobs,{filters,seen:['3','1']},today).fresh),[])
  assert.deepEqual(ids(matchingJobs(jobs,filters,today+86400000)),['1'])
  assert.deepEqual(ids(matchingJobs(jobs,{...filters,days:0,query:'44100'},today)),['1','3'])
  assert.equal(searchKey(filters),searchKey({...filters,query:'  CaRe  WORKER'}))
  assert.notEqual(searchKey(filters),searchKey({...filters,multiple:false}))
})
test('Recommendations omit saved and applied roles, rank close matches and explain alerts',()=>{
  const picks = recommendations(jobs,[example])
  assert.deepEqual(ids(picks.map(row=>row.job)),['5','3','2'])
  assert.equal(picks[0].reason,'Similar to Child Care Worker')
  const alerts = recommendations(jobs,[example,jobs[1]],new Set(['4']))
  assert.equal(alerts[0].reason,'Matches your job alert')
  assert.deepEqual(ids(alerts.map(row=>row.job)),['4','5','3'])
  assert.deepEqual(recommendations(jobs,[]),[])
  assert.deepEqual(recommendations(jobs,[],new Set(['3'])).map(row=>row.job.id),['3'])
})
test('Application dates put overdue items first and work with existing undated applications',()=>{
  const rows=[{id:'1',time:5},{id:'2',followUp:'2026-12-25'},{id:'3',followUp:'2026-12-24'},{id:'4',followUp:'2026-12-22'}]
  assert.deepEqual(ids(sortApplications(rows,today)),['4','3','2','1'])
  assert.deepEqual(rows.map(r=>due(r,today)),[false,false,true,true])
  assert.deepEqual(rows.map(r=>followUpText(r,today)),['','Follow up tomorrow','Follow up today','Follow-up overdue by 2 days'])
})
