import {searchKey, matchingJobs, alertResults, recommendations, due, sortApplications, followUpText} from './discovery.js'
import { icon } from './icons.js'
import { formatPosting } from './format.js'

const $ = selector => document.querySelector(selector)
const all = selector => [...document.querySelectorAll(selector)]
const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const number = n => n.toLocaleString('en-CA')
const source = id => 'https://www.saskjobs.ca/jsp/joborder/detail.jsp?job_order_id=' + id
const dayFormat = new Intl.DateTimeFormat('en-CA', {timeZone:'America/Regina', year:'numeric', month:'2-digit', day:'2-digit'})
const day = () => {
  const parts = Object.fromEntries(dayFormat.formatToParts(new Date()).map(p=>[p.type,p.value]))
  return Date.UTC(+parts.year,+parts.month-1,+parts.day)
}
const fmtDate = date => new Date(date+'T12:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'})
const ago = (date, today) => {
  const days = (today-Date.parse(date))/86400000
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days > 1 && days < 8) return days+' days ago'
  return fmtDate(date).replace(', '+new Date().getFullYear(),'')
}
const categories = [
  ['Management','briefcase'], ['Business & finance','building'], ['Science & tech','laptop'],
  ['Health care','health'], ['Education & social services','heart'], ['Arts & recreation','art'],
  ['Sales & service','store'], ['Trades & transport','trades'], ['Natural resources','farm'],
  ['Manufacturing','factory']
]
const dates = [[0,'Any time'], [1,'Today'], [3,'Past 3 days'], [7,'Past week'], [30,'Past month']]
const titles = {alerts:'Job alerts',jobs:'Job listings', saved:'Saved jobs', applications:'Applications'}
const statuses = ['Applied','Interviewing','Offer received','Not selected','Withdrawn']
const chunk = 20
let jobs = [], matches = [], cityCounts = [], active, byId = new Map()
let tab = 'jobs', city = '', query = '', limit = chunk, lastUpdated, loadFailed = false
let saved = {}, applications = {}, alerts = []
let personal=false, onlyDue=false, openSearch, editing, draft
let reasons=new Map(), newIds=new Set()
const historyStack=[]
let installPrompt, toastTimer
const key = 'prairie-jobs:personal:v1'
const tags = $('#tags'), list = $('#jobs'), details = $('#details'), places = $('#places')

all('[data-icon]').forEach(node => node.outerHTML = icon(node.dataset.icon))
function toast(message) {
  clearTimeout(toastTimer)
  const host = $('dialog[open]') || document.body
  host.append($('#toast'))
  $('#toast').textContent = message
  $('#toast').hidden = false
  toastTimer = setTimeout(() => $('#toast').hidden = true, 2600)
}
function restore() {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}')
    saved = value.saved || {}
    applications = value.applications || {}
    alerts = value.alerts || []
  } catch { toast('Device storage is unavailable.') }
}
function persist(message) {
  try {
    localStorage.setItem(key, JSON.stringify({saved, applications, alerts}))
    toast(message)
  } catch { toast('Change available for this session only.') }
}
restore()
window.addEventListener('storage', event => {
  if (event.key === key) { restore(); render(); if (details.open) updateActions() }
})

function switchTab(name, id) {
  openSearch=id
  onlyDue=false
  tab = name
  all('[data-tab]').forEach(button => {
    if (button.dataset.tab === tab) button.setAttribute('aria-current','page')
    else button.removeAttribute('aria-current')
  })
  $('#discover').hidden = $('#rail').hidden = tab !== 'jobs'
  $('#layout').classList.toggle('personal',tab !== 'jobs')
  $('#sortBox').hidden = tab !== 'jobs'
  $('#sectionTitle').textContent = titles[tab]
  render(true)
  window.scrollTo(0,0)
}
all('[data-tab]').forEach(button => button.onclick = () => switchTab(button.dataset.tab))
$('.brand').onclick = event => { event.preventDefault(); reset(); switchTab('jobs') }

function avatar(job) {
  const type = job.noc[0]
  const glyph = /leasing agent|real estate/i.test(job.title) ? 'home' : categories[type][1]
  return `<span class="avatar c${type}">${icon(glyph)}</span>`
}
function category(job) {
  return `<span class="category c${job.noc[0]}">${categories[job.noc[0]][0]}</span>`
}
const positions = job => number(job.positions) + (job.positions === 1 ? ' position' : ' positions')
function saveButton(job, large = false) {
  const isSaved = !!saved[job.id]
  const text = isSaved ? 'Unsave' : 'Save'
  return `<button class="save ${large ? 'outline' : 'icon'}" data-save="${job.id}" aria-pressed="${isSaved}"
    title="${text} job" aria-label="${text} ${escape(job.title)}">${icon('bookmark')}${large ? (isSaved?'Saved':'Save') : ''}</button>`
}
function card(job,today) {
  const status = applications[job.id]?.status
  const date = ago(job.date,today)
  const record = applications[job.id]
  return `<article data-id="${job.id}">
    ${avatar(job)}
    <div class="cardInfo">
      <h3><button data-open="${job.id}">${escape(job.title)}</button></h3>
      <div class="employer">${escape(job.employer)}</div>
    </div>
    ${saveButton(job)}
    <div class="meta">
      ${newIds.has(job.id)?'<strong class="fresh">New</strong>':''}
      <span>${icon('pin')}${escape(job.location)}</span>
      <span class="positions">${icon('people')}${positions(job)}</span>
      ${status ? `<span class="status">${escape(status)}</span>` : category(job)}
      <time title="${fmtDate(job.date)}" datetime="${job.date}">${icon('clock')}${date}</time>
    </div>
    ${reasons.has(job.id)?`<div class="why">${icon('sparkle')}${escape(reasons.get(job.id))}</div>`:''}
    ${tab==='applications'?`<div class="noteStrip">${showNotes(record)}</div>`:''}
  </article>`
}

$('#dates').innerHTML = dates.map(([n,label]) =>
  `<label><input type="radio" name="days" value="${n}" ${n===0?'checked':''}>${label}</label>`).join('')
const daysFilter = () => Number($('input[name=days]:checked').value)
const chosenCats = () => all('#categories input:checked').map(input=>input.value)
function buildFilters() {
  const totals = new Map()
  for (const job of jobs) totals.set(job.location,(totals.get(job.location)||0)+1)
  cityCounts = [...totals].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0]))
  const selected = chosenCats()
  const counts = categories.map(()=>0)
  jobs.forEach(job=>counts[job.noc[0]]++)
  $('#categories').innerHTML = categories.map(([label],i) =>
    `<label><input type="checkbox" value="${i}" ${selected.includes(String(i))?'checked':''}>${label}<small>${number(counts[i])}</small></label>`).join('')
}

function currentFilters() {
  return {query,city,cats:chosenCats(),days:daysFilter(),multiple:$('#multiple').checked}
}
function describeFilters(f) {
  return [...f.cats.map(i=>categories[i][0]),f.days?dates.find(d=>d[0]===f.days)[1]:'',
    f.multiple?'Multiple positions':''].filter(Boolean).join(' · ')
}
function searchLabel(f) {
  return [f.query || 'All jobs',f.city || 'All Saskatchewan',describeFilters(f)].filter(Boolean).join(' · ')
}
function badge(id,total,label) {
  const el=$(id)
  el.hidden = !total
  el.textContent = total>99 ? '99+' : number(total)
  el.setAttribute('aria-label',number(total)+' '+label)
}
function setFeed(value) {
  personal=value
  $('#sort').value=personal?'relevant':'recent'
  render(true)
}
$('#allJobs').onclick=()=>setFeed(false)
$('#forYou').onclick=()=>setFeed(true)
$('#dueOnly').onclick=()=>{onlyDue=!onlyDue; render(true)}

function openAlert(fromSearch) {
  draft = fromSearch ? {...currentFilters(),query:$('#query').value.trim()} :
    {query:'',city:'',days:0,cats:[],multiple:false}
  $('#alertQuery').value=draft.query
  const locations = [...new Set([...(draft.city?[draft.city]:[]),...cityCounts.map(pair=>pair[0])])].sort()
  $('#alertCity').innerHTML='<option value="">All Saskatchewan</option>'+
    locations.map(city=>'<option>'+escape(city)+'</option>').join('')
  $('#alertCity').value=draft.city
  $('#alertFilters').textContent=describeFilters(draft)
  $('#alertFilters').hidden=!describeFilters(draft)
  previewAlert()
  $('#alertDialog').showModal()
}
function previewAlert() {
  draft.query=$('#alertQuery').value.trim()
  draft.city=$('#alertCity').value
  const existing=alerts.some(a=>searchKey(a.filters)===searchKey(draft))
  const count=matchingJobs(jobs,draft,day()).length
  $('#alertPreview').textContent=existing?'You already have this alert.':number(count)+' current '+(count===1?'match':'matches')+'. Only new listings will be flagged.'
  $('#alertForm button[type=submit]').disabled=existing || !lastUpdated
}
$('#alertForm').oninput=previewAlert
$('#alertCity').onchange=previewAlert
$('#alertForm').onsubmit=e=>{
  e.preventDefault()
  previewAlert()
  if ($('#alertForm button[type=submit]').disabled) return
  alerts.unshift({id:crypto.randomUUID(),filters:draft,seen:matchingJobs(jobs,draft,day()).map(j=>j.id)})
  $('#alertDialog').close()
  persist('Job alert saved. Find new matches in Alerts.')
  render(true)
}
$('#newAlert').onclick=()=>{
  const key=searchKey({...currentFilters(),query:$('#query').value.trim()})
  const existing=alerts.find(a=>searchKey(a.filters)===key)
  if(existing) switchTab('alerts',existing.id)
  else openAlert(true)
}
$('#addAlert').onclick=()=>openAlert(false)
function syncAlertButton() {
  const key=searchKey({...currentFilters(),query:$('#query').value.trim()})
  $('#newAlert span').textContent=alerts.some(a=>searchKey(a.filters)===key)?'View alert':'Create alert'
  $('#newAlert').disabled=$('#addAlert').disabled=!lastUpdated
}

function showAlerts(results, current) {
  const context=$('#context'), container=$('#alertList')
  context.hidden=false
  if(!current) {
    context.textContent='New matches appear here when you open the app. Your alerts stay on this device.'
    container.hidden=!alerts.length
    container.innerHTML=results.map(({alert,all,fresh})=>{
      const f=alert.filters
      return `<div class="alertRow">
        <button class="alertSearch" data-alert="${alert.id}">
          <span class="alarm">${icon('bell')}</span>
          <span><strong>${escape(f.query||'All jobs')}</strong>
          <span>${escape([f.city || 'All Saskatchewan',describeFilters(f)].filter(Boolean).join(' · '))}</span>
          <span class="alertStats">${number(all.length)} ${all.length===1?'match':'matches'} ${fresh.length?`<b>${number(fresh.length)} new</b>`:''}</span></span>
        </button>
        <button class="icon" aria-label="Delete alert for ${escape(searchLabel(f))}" data-delete="${alert.id}">${icon('trash')}</button>
      </div>`
    }).join('')
    return []
  }
  const {all,fresh,alert}=current
  newIds = new Set(fresh.map(job=>job.id))
  context.innerHTML=`<div class="alertDetail"><strong>${escape(searchLabel(alert.filters))}</strong>
    <div><button class="textBtn" id="backAlerts">All alerts</button>
    ${fresh.length?`<button class="textBtn" id="markSeen">${icon('check')}Mark ${number(fresh.length)} seen</button>`:''}
    <button class="textBtn" id="useSearch">Use search</button></div></div>`
  $('#backAlerts').onclick=()=>switchTab('alerts')
  $('#useSearch').onclick=()=>useSearch(alert.filters)
  if(fresh.length) $('#markSeen').onclick=()=>{
    alert.seen=all.map(job=>job.id)
    persist('Matches marked as seen')
    render(true)
  }
  return [...fresh,...all.filter(j=>!newIds.has(j.id))]
}
function useSearch(f) {
  query=$('#query').value=f.query
  city=f.city
  $('#multiple').checked=f.multiple
  all('#categories input').forEach(input=>input.checked=f.cats.includes(input.value))
  $('#dates input[value="'+f.days+'"]').checked=true
  personal=false
  $('#sort').value='recent'
  switchTab('jobs')
}
$('#alertList').onclick=e=>{
  const button=e.target.closest('button')
  if(!button) return
  if(button.dataset.alert) return switchTab('alerts',button.dataset.alert)
  const item=alerts.find(a=>a.id===button.dataset.delete)
  if(!item || !window.confirm('Delete the alert for '+searchLabel(item.filters)+'?'))return
  alerts=alerts.filter(a=>a.id!==item.id)
  persist('Alert deleted')
  render()
}

function showNotes(record) {
  const info=followUpText(record,day())
  return `<button class="textBtn notesBtn" data-notes="${record.job.id}">${icon('note')}${record.note||record.followUp?'Edit notes & date':'Notes & follow-up'}</button>
    ${info?`<span class="followDate ${due(record,day())?'due':''}">${icon('calendar')}${escape(info)}</span>`:''}`
}
function editNotes(id) {
  const record=applications[id]
  if(!record) return
  editing=id
  $('#noteJob').textContent=record.job.title+' · '+record.job.employer
  $('#note').value=record.note||''
  $('#followUp').value=record.followUp||''
  $('#clearDate').hidden=!record.followUp
  $('#noteDialog').showModal()
}
$('#followUp').oninput=()=>$('#clearDate').hidden=!$('#followUp').value
$('#clearDate').onclick=()=>{$('#followUp').value='';$('#clearDate').hidden=true}
$('#noteForm').onsubmit=e=>{
  e.preventDefault()
  $('#noteDialog').close()
  const record=applications[editing]
  if(!record) return toast('This application is no longer tracked.')
  record.note=$('#note').value.trim()
  record.followUp=$('#followUp').value
  persist('Application updated')
  render()
  if(details.open)updateActions()
}

function render(resetLimit = false) {
  if (resetLimit) limit = chunk
  const today = day()
  const filters=currentFilters()
  const {days,cats,multiple}=filters
  const alertMatches=alerts.map(alert=>({alert,...alertResults(jobs,alert,today)}))
  const current=alertMatches.find(row=>row.alert.id===openSearch)
  const appRows=Object.values(applications)
  const dueCount=appRows.filter(item=>due(item,today)).length
  if (!dueCount) onlyDue=false
  const sources=Object.values({...saved,...applications}).map(item=>item.job)
  const hasSources=sources.length || alerts.length
  const context=$('#context')
  newIds=new Set()
  reasons=new Map()
  context.hidden=$('#alertList').hidden=true
  $('#sectionTitle').textContent=tab==='jobs' && personal ? 'Top picks' : tab==='alerts' && current ? 'Matches' : titles[tab]
  $('#feedBar').hidden=tab!=='jobs'
  $('#forYou').setAttribute('aria-pressed',String(personal))
  $('#allJobs').setAttribute('aria-pressed',String(!personal))
  $('#sort option[value=relevant]').hidden=!personal
  $('#addAlert').hidden=tab!=='alerts'||!!current
  $('#dueOnly').hidden=tab!=='applications'||!dueCount
  $('#dueOnly').textContent='Due now ('+number(dueCount)+')'
  $('#dueOnly').setAttribute('aria-pressed',String(onlyDue))
  if (tab === 'jobs') {
    matches = matchingJobs(jobs,filters,today)
    const sort = $('#sort').value
    if (personal) {
      const alertIds=new Set(alertMatches.flatMap(row=>row.all.map(j=>j.id)))
      const picks=recommendations(matches,sources,alertIds)
      reasons = new Map(picks.map(({job,reason})=>[job.id,reason]))
      matches = picks.map(pick=>pick.job)
      if (sort!=='relevant') matches.sort((a,b)=>b.date.localeCompare(a.date))
      context.hidden=!matches.length
      context.textContent='Based on the jobs you save, your applications and your alerts.'
    }
    if (sort === 'positions') matches.sort((a,b) => b.positions-a.positions)
    if (sort === 'title' || sort === 'employer') matches.sort((a,b) => a[sort].localeCompare(b[sort]))
    $('#sortText').textContent = $('#sort').selectedOptions[0].text
  } else if(tab==='alerts') {
    matches=showAlerts(alertMatches,current)
  } else {
    const rows=tab==='saved'?Object.values(saved).sort((a,b)=>b.time-a.time):
      sortApplications(onlyDue ? appRows.filter(r=>due(r,today)) : appRows,today)
    matches=rows.map(item=>byId.get(item.job.id)||item.job)
  }
  const label = city || 'All Saskatchewan'
  $('#location span').textContent = label
  $('#location').classList.toggle('selected',!!city)
  $('#clearQuery').hidden = !$('#query').value
  const activeFilters = Number(!!days)+cats.length+Number(multiple)
  $('#filterCount').textContent = activeFilters
  $('#filterCount').hidden = !activeFilters
  const count = number(matches.length)
  $('#applyFilters').textContent = 'Show '+count+(matches.length===1?' job':' jobs')
  $('#count').textContent = tab==='alerts'&&!current ? number(alerts.length) : count
  badge('#savedCount',Object.keys(saved).length,'saved jobs')
  badge('#alertCount',new Set(alertMatches.flatMap(row=>row.fresh.map(j=>j.id))).size,'new matches')
  badge('#dueCount',dueCount,'follow-ups due')
  syncAlertButton()
  tags.replaceChildren()
  if(tab === 'jobs') {
    if(query) tag(query,clearQuery)
    if(city) tag(city,()=>selectCity(''))
    if(days) tag(dates.find(item=>item[0]===days)[1],()=>{$('#dates input').checked=true})
    cats.forEach(c=>tag(categories[c][0],()=>{$('#categories input[value="'+c+'"]').checked=false}))
    if(multiple) tag('Multiple positions',()=>$('#multiple').checked=false)
  }
  list.innerHTML = matches.slice(0,limit).map(job=>card(job,today)).join('')
  $('#more').hidden = matches.length<=limit
  if (!matches.length && $('#alertList').hidden) {
    if (!lastUpdated && !loadFailed && (tab==='jobs'||tab==='alerts')) {
      list.innerHTML='<p class="loading">Loading jobs…</p>'
      return
    }
    const empty = {
      saved:['bookmark','No saved jobs yet','Use the bookmark on a posting to keep it here.','Browse jobs'],
      applications:['tracker','No applications yet','After applying, tap “Mark as applied” on a job to add notes and follow-up dates.','Browse jobs'],
      alerts: current ? ['bell','No matches right now','We’ll check this search when you open the app.','All alerts'] :
        ['bell','Get alerts for jobs you want','Choose a role or town, or create an alert from a filtered search.','Create an alert'],
      jobs: loadFailed && !lastUpdated ? ['briefcase','Couldn’t load jobs','Check your connection and try again.','Try again'] :
        personal && !hasSources ? ['sparkle','Find jobs picked for you','Save jobs or set up an alert to get personalized recommendations.','Create an alert'] :
        personal ? ['sparkle','No new picks here','Try a broader search or save another job you like.','See all jobs'] :
        ['search','No matching jobs','Try a different search or remove a filter.','Clear all filters']
    }[tab]
    list.innerHTML=`<div class="empty">${icon(empty[0])}<h3>${empty[1]}</h3><p>${empty[2]}</p><button class="primary">${empty[3]}</button></div>`
    $('.empty button').onclick = () => {
      if(!lastUpdated) return refreshOnOpen()
      if(tab==='alerts') return current?switchTab('alerts'):openAlert(false)
      if(tab!=='jobs') return switchTab('jobs')
      if(personal && !hasSources) return openAlert(true)
      if(personal) setFeed(false)
      reset()
    }
  }
}

function tag(label,remove) {
  const btn = document.createElement('button')
  btn.innerHTML = escape(label) + icon('x')
  btn.setAttribute('aria-label','Remove '+label)
  btn.onclick=()=>{ remove(); render(true) }
  tags.append(btn)
}
function clearQuery() { query = $('#query').value = '' }
function reset() {
  clearQuery()
  city = ''
  $('#dates input').checked = true
  all('#filters input[type=checkbox]').forEach(input=>input.checked=false)
  render(true)
}
$('#reset').onclick = reset
$('#filterBody').onchange = $('#sort').onchange = ()=>render(true)
$('#more').onclick = () => {
  const start = limit
  limit += chunk
  list.insertAdjacentHTML('beforeend',matches.slice(start,limit).map(job=>card(job,day())).join(''))
  $('#more').hidden = matches.length<=limit
}
const compact = window.matchMedia('(max-width:370px), (min-width:761px) and (max-width:820px)')
function fitPlaceholder() {
  $('#query').placeholder = compact.matches ? 'Job title or employer' : 'Job title, keyword or employer'
}
fitPlaceholder()
compact.addEventListener('change', fitPlaceholder)
$('#query').oninput = () => {
  syncAlertButton()
  $('#clearQuery').hidden = !$('#query').value
  if (!$('#query').value && query) { query=''; render(true) }
}
$('#clearQuery').onclick=()=>{clearQuery(); render(true); $('#query').focus()}
$('#search').onsubmit = event => {
  event.preventDefault()
  query = $('#query').value.trim()
  $('#query').blur()
  render(true)
  $('.tools').scrollIntoView({block:'start'})
}

function towns() {
  const value = $('#placeQuery').value.trim().toLowerCase()
  const rows = cityCounts.filter(([name])=>name.toLowerCase().includes(value))
  if (!value) rows.unshift(['',jobs.length])
  $('#towns').innerHTML = rows.map(([location,n]) =>
    `<button data-place="${escape(location)}" aria-pressed="${city===location}">${escape(location || 'All Saskatchewan')}
    ${city===location?icon('check'):''}<small>${number(n)}</small></button>`).join('') || '<p>No matching towns</p>'
  $('#towns').scrollTop=0
}
function selectCity(name) { city=name; places.close(); render(true) }
$('#location').onclick=()=>{ $('#placeQuery').value=''; towns(); places.showModal() }
$('#towns').onclick=e=>{
  const choice=e.target.closest('[data-place]')
  if (choice) selectCity(choice.dataset.place)
}
$('#placeQuery').oninput=towns
$('#placeQuery').onkeydown=e=>{if(e.key==='Enter') $('#towns button')?.click()}
$('#openFilters').onclick=()=>{
  $('#filterDialog').append($('#filters'))
  $('#filterDialog').showModal()
}
$('#filterDialog').onclose=()=>$('#rail').append($('#filters'))
all('dialog').forEach(dialog=>{
  dialog.addEventListener('close',()=>{if (dialog.contains($('#toast'))) document.body.append($('#toast'))})
  dialog.onclick=event=>{
    if(event.target.closest('[data-close]')) dialog.close()
    const r=dialog.getBoundingClientRect()
    if(event.target===dialog && (event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom)) dialog.close()
  }
})

function snapshot(job) {
  const {search, rank, ...record} = job
  return {job:record, time:Date.now()}
}
function toggleSaved(job) {
  if(saved[job.id]) delete saved[job.id]
  else saved[job.id] = snapshot(job)
  persist(saved[job.id] ? 'Job saved' : 'Removed from saved jobs')
  render()
  if(details.open) updateActions()
  else list.querySelector('[data-save="'+job.id+'"]')?.focus({preventScroll:true})
}
list.addEventListener('click',event=>{
  const article = event.target.closest('article')
  if(!article) return
  const job=matches.find(j=>j.id===article.dataset.id)
  if(event.target.closest('[data-notes]')) editNotes(job.id)
  else if(event.target.closest('[data-save]')) toggleSaved(job)
  else showJob(job)
})

function updateActions() {
  const tracked = applications[active.id]
  $('#actions').innerHTML = saveButton(active,true) +
    `<button class="outline" id="share">${icon('share')}Share</button>`
  $('#actions .save').onclick = ()=>toggleSaved(active)
  $('#share').onclick = async () => {
    const url=source(active.id)
    try {
      if(navigator.share) await navigator.share({title:active.title,url})
      else { await navigator.clipboard.writeText(url); toast('Posting link copied') }
    } catch (err) { if(err.name!=='AbortError') window.prompt('Copy posting link',url) }
  }
  $('#track').innerHTML = tracked ?
    `<label>Application status<select id="stage">${statuses.map(s=>`<option${s===tracked.status?' selected':''}>${s}</option>`).join('')}</select></label>
     <button class="textBtn" id="untrack">Stop tracking</button>` :
    `<button class="textBtn" id="applied">${icon('tracker')}Mark as applied</button><span>For your records only</span>`
  if (tracked) {
    $('#track').insertAdjacentHTML('beforeend',`<div class="noteStrip">${showNotes(tracked)}</div>`)
    $('#track .notesBtn').onclick=()=>editNotes(active.id)
    $('#stage').onchange=()=>track($('#stage').value)
    $('#untrack').onclick=()=>track(null)
  } else $('#applied').onclick=()=>track(statuses[0])
}
function track(status) {
  const old=applications[active.id]
  if(!status && (old?.note || old?.followUp) && !window.confirm('Stop tracking and delete the notes and follow-up for this job?'))return
  if(status) applications[active.id]={...old,...snapshot(active),status}
  else delete applications[active.id]
  persist(status?'Application status updated':'Removed from applications')
  updateActions()
  render()
}
const fields = {pay:'Pay', terms:'Employment', duration:'Duration', deadline:'Apply by', education:'Education', experience:'Experience'}

const protectedEmail = '[email protected]'
const emailPattern = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i
const mailLink = address => 'mailto:' + encodeURIComponent(address).replace('%40','@')

function postingText(text, id) {
  // Build links from plain text only. Never render markup from a posting.
  return text.split(/(\[email protected\]|https?:\/\/[^\s<>"']+|[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+)/i).map(part=>{
    if (part === protectedEmail) {
      const label = text === protectedEmail ? 'View email address on SaskJobs' : 'the email address on SaskJobs'
      return `<a href="${source(id)}#emp_details" target="_blank" rel="noopener">${label}</a>`
    }
    if (emailPattern.test(part)) return `<a href="${escape(mailLink(part))}">${escape(part)}</a>`
    if (/^https?:\/\//i.test(part)) {
      const url = part.replace(/[.,;!?]+$/, '')
      return `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(url)}</a>` + escape(part.slice(url.length))
    }
    return escape(part)
  }).join('')
}

function postingBody(text, id) {
  return formatPosting(text, part=>postingText(part, id))
}

function postingDetails(data, id) {
  const facts = Object.entries(fields).filter(([key])=>data[key]).map(([key,label])=>
    `<div><dt>${label}</dt><dd>${escape(data[key])}</dd></div>`).join('')
  const description = data.description || data.excerpt
  return (facts ? '<dl>'+facts+'</dl>' : '') +
    (description ? `<section id="description"><h3>About the job</h3>${postingBody(description,id)}</section>` : '') +
    (data.skills ? `<section id="skills"><h3>Skills and abilities</h3>${postingBody(data.skills,id)}</section>` : '') +
    `<a class="textBtn sourceLink" href="${source(id)}" target="_blank" rel="noopener">Original SaskJobs posting ${icon('external')}</a>`
}

function contactRow(label, glyph, content, copyValue = '') {
  if (!content) return ''
  const copy = copyValue ? `<button class="icon copyContact" aria-label="Copy ${label.toLowerCase()}" data-copy="${escape(copyValue)}">${icon('copy')}</button>` : ''
  return `<div class="contactRow">${icon(glyph)}<div><dt>${label}</dt><dd>${content}</dd></div>${copy}</div>`
}

function websiteLink(value) {
  if (!value) return ''
  try {
    const url = new URL(/^www\./i.test(value) ? 'https://'+value : value)
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) {
      return `<a href="${escape(url.href)}" target="_blank" rel="noopener noreferrer">${escape(url.hostname)} ${icon('external')}</a>`
    }
  } catch {}
  return escape(value)
}

function deadlineLabel(value) {
  const match = value.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/)
  return match ? match[2]+' '+Number(match[1])+', '+match[3] : value
}

function applicationInfo(data, job) {
  const instructions = (data.howToApply || '').replace(/^apply for the job:\s*-\s*(?=\S)/i, '')
  const email = data.email || instructions.split(/[\s,;<>]+/).find(word=>emailPattern.test(word))
  const phone = data.phone || ''
  const dial = phone.match(/^(\+?[0-9 .()-]{7,})(?:\s*(?:ext\.?|x)\s*(\d+))?$/i)
  const call = dial ? 'tel:'+dial[1].replace(/[^+\d]/g,'')+(dial[2]?';ext='+dial[2]:'') : ''
  const bank = /^https:\/\/(?:sk|www)\.jobbank\.gc\.ca\/jobsearch\/jobposting\/\d+\/?$/.test(data.bank)
  const rows =
    contactRow('Contact', 'person', escape(data.contact || '')) +
    contactRow('Email', 'mail', email ? postingText(email,job.id) : '', emailPattern.test(email) ? email : '') +
    contactRow('Phone', 'phone', call ? `<a href="${call}">${escape(phone)}</a>` : escape(phone), phone) +
    contactRow('Fax', 'building', escape(data.fax || ''), data.fax) +
    contactRow('Employer website', 'globe', websiteLink(data.website)) +
    contactRow('Address', 'pin', escape(data.address || ''), data.address)
  return `<div class="applyMeta">${icon('pin')}${escape(job.location)}${data.jobNumber ? ' · Job #'+escape(data.jobNumber) : ''}</div>
    <section class="instructions">
      <h3>${icon('calendar')}${data.deadline ? 'Apply by '+escape(deadlineLabel(data.deadline)) : 'Application instructions'}</h3>
      ${instructions ? postingBody(instructions,job.id) : '<p>Check the original posting for application instructions.</p>'}
      ${bank ? `<a class="outline" href="${escape(data.bank)}" target="_blank" rel="noopener">Open Job Bank posting ${icon('external')}</a>` : ''}
    </section>
    ${rows ? `<h3>Application information</h3><dl class="contacts">${rows}</dl>` : ''}`
}

async function showJob(job, restoreTop=0) {
  if (!details.open) historyStack.length=0
  if (details.contains($('#toast'))) document.body.append($('#toast'))
  active=job
  details.innerHTML=`
    <div class="dialogHead">
      <button id="backToJob" class="icon" aria-label="Back to job details" hidden>${icon('back')}</button>
      <h2 id="detailHeading">Job details</h2><button class="icon" data-close aria-label="Close">${icon('x')}</button>
    </div>
    <div class="detailScroll">
      <div class="detailTitle">${avatar(job)}<div><h2>${escape(job.title)}</h2><p>${escape(job.employer)}</p></div></div>
      <div id="jobOverview">
        <div class="facts">
          <span>${icon('pin')}${escape(job.location)}, SK</span>
          <span>${icon('people')}${positions(job)}</span>
          <span>${icon('clock')}Posted ${fmtDate(job.date)}</span>
        </div>
        <div class="facts" id="orderFacts">${category(job)}<span>NOC ${escape(job.noc)}</span></div>
        <div id="extra"><p class="loading">Checking posting details…</p></div>
      </div>
      <div id="applyInfo" aria-live="polite" hidden><p class="loading">Loading application information…</p></div>
      <div id="track"></div>
      <section id="similar" hidden><h3>Similar jobs</h3></section>
    </div>
    <div class="detailFoot">
      <div id="actions"></div>
      <button class="primary" id="showApply" aria-controls="applyInfo">How to apply ${icon('mail')}</button>
      <a class="primary" id="original" href="${source(job.id)}" target="_blank" rel="noopener" hidden>View on SaskJobs ${icon('external')}</a>
    </div>`
  details.setAttribute('aria-labelledby','detailHeading')
  updateActions()
  if (!details.open) details.showModal()
  const extra=$('#extra'), apply=$('#applyInfo'), scroll=$('.detailScroll')
  const open=$('#showApply'), back=$('#backToJob')
  let previousScroll=restoreTop
  const related=$('#similar')
  const otherJobs=recommendations(jobs,[job]).filter(({job})=>!applications[job.id]).slice(0,3)
  if(otherJobs.length){
    related.hidden=false
    related.insertAdjacentHTML('beforeend',otherJobs.map(({job:j})=>
      `<button data-similar="${j.id}">${avatar(j)}<span>${escape(j.title)}<small>${escape(j.employer)} · ${escape(j.location)}</small></span></button>`
    ).join(''))
    related.onclick=e=>{
      const next=byId.get(e.target.closest('button')?.dataset.similar)
      if(!next)return
      historyStack.push({job,top:scroll.scrollTop})
      showJob(next)
    }
  }
  back.hidden=!historyStack.length
  back.setAttribute('aria-label','Back to previous job')
  if(!back.hidden) back.focus({preventScroll:true})

  function switchView(applying) {
    if (applying) previousScroll=scroll.scrollTop
    $('#jobOverview').hidden = open.hidden = applying
    related.hidden = applying || !otherJobs.length
    apply.hidden = $('#original').hidden = !applying
    back.hidden = !applying && !historyStack.length
    back.setAttribute('aria-label',applying?'Back to job details':'Back to previous job')
    $('#detailHeading').textContent = applying ? 'How to apply' : 'Job details'
    scroll.scrollTop = applying ? 0 : previousScroll
    const focusTarget = applying ? back : open
    focusTarget.focus({preventScroll:true})
  }
  open.onclick=()=>switchView(true)
  back.onclick=()=>{
    if (!apply.hidden) return switchView(false)
    const previous=historyStack.pop()
    if(previous) showJob(previous.job,previous.top)
  }
  details.oncancel=event=>{
    if (!back.hidden) { event.preventDefault(); back.click() }
  }
  apply.onclick=async event=>{
    const copy=event.target.closest('[data-copy]')
    if(!copy) return
    try {
      await navigator.clipboard.writeText(copy.dataset.copy)
      toast('Copied to clipboard')
    } catch { window.prompt('Copy this contact detail',copy.dataset.copy) }
  }
  if(!byId.has(job.id)) {
    extra.textContent=apply.textContent='This job is no longer in the current listings. Check SaskJobs for availability.'
    return
  }
  try {
    const res=await fetch('/api/jobs/'+job.id,{headers:{'X-Full-Posting':'1'},signal:AbortSignal.timeout(20000)})
    if(!res.ok) throw Error('unavailable')
    const data=await res.json()
    if (!extra.isConnected) return
    if (data.jobNumber) {
      details.querySelector('#orderFacts').insertAdjacentHTML('beforeend', `<span>Job #${escape(data.jobNumber)}</span>`)
    }
    extra.innerHTML = postingDetails(data, job.id)
    apply.innerHTML = applicationInfo(data,job)
    if (apply.hidden && restoreTop) scroll.scrollTop=restoreTop
  } catch {
    extra.textContent=apply.textContent='Additional details unavailable. Open SaskJobs to check the posting and how to apply.'
  }
}

let refreshing = false, refreshFailed = false, pollTimer, refreshRun = 0

function showFreshness() {
  const offline = !navigator.onLine || loadFailed
  const stale = Date.now()-Date.parse(lastUpdated)>8*3600000
  const notice=$('#notice')
  notice.hidden= !lastUpdated || (!offline && !stale && !refreshFailed)
  $('#refreshing').hidden = !refreshing || offline
  const label=lastUpdated?new Date(lastUpdated).toLocaleString('en-CA',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):''
  $('#updated').textContent = refreshing && !offline ? 'Checking SaskJobs…' : label ? 'Updated '+label : ''
  if(!notice.hidden) notice.textContent=(offline?'Offline or unable to refresh. ':refreshFailed?'SaskJobs refresh failed. ':'')+'Showing listings from '+label+'. Check SaskJobs before applying.'
}

async function load(run = refreshRun) {
  try {
    const response = await fetch('/api/jobs',{cache:'no-cache'})
    if(!response.ok) throw Error('unavailable')
    const data = await response.json()
    if (run !== refreshRun) return
    loadFailed = response.headers.has('X-Offline')
    if(!lastUpdated || Date.parse(data.updated) > Date.parse(lastUpdated)) {
      // Within a single posting day, show distinct roles before repeated titles.
      const repeats = new Map()
      jobs = data.jobs.map(job => {
        const group = JSON.stringify([job.date,job.title,job.employer])
        const rank = repeats.get(group) || 0
        repeats.set(group,rank+1)
        return {...job,rank,search:[job.title,job.employer,job.location,job.noc,categories[job.noc[0]][0]].join(' ').toLowerCase()}
      }).sort((a,b)=>b.date.localeCompare(a.date)||a.rank-b.rank)
      byId = new Map(jobs.map(j=>[j.id,j]))
      lastUpdated=data.updated
      $('#openings').textContent = number(jobs.reduce((sum,j)=>sum+j.positions,0))
      buildFilters()
    }
  } catch {
    if (run !== refreshRun) return
    loadFailed = true
  }
  showFreshness()
  render()
}

// Opening starts or joins a shared import. Each poll advances it in bounded steps
// and downloads the full job index only once a complete snapshot is available.
async function checkRefresh(run, start) {
  let delay = 1200
  try {
    const response = await fetch('/api/refresh', {
      method: 'POST',
      headers: {'X-PrairieJobs':start?'open':'continue'},
      cache:'no-store',
      signal:AbortSignal.timeout(15000)
    })
    if (!response.ok) throw Error('Refresh unavailable')
    const status = await response.json()
    if (run !== refreshRun) return
    delay = status.delay || delay
    refreshing = status.state === 'running'
    refreshFailed = status.state === 'failed'
    if (status.updated && (!lastUpdated || loadFailed || status.updated*1000 > Date.parse(lastUpdated))) {
      await load(run)
    }
  } catch {
    if (run !== refreshRun) return
    refreshing = false
    refreshFailed = true
  }
  if (run !== refreshRun) return
  showFreshness()
  if (refreshing && !document.hidden) {
    pollTimer = setTimeout(()=>checkRefresh(run, false), delay)
  }
}

async function refreshOnOpen() {
  clearTimeout(pollTimer)
  const run = ++refreshRun
  refreshFailed = false
  refreshing = navigator.onLine && !document.hidden
  showFreshness()
  if (!lastUpdated) await load(run)
  else render()
  if (run === refreshRun && refreshing) checkRefresh(run, true)
}

window.addEventListener('offline',()=>{
  clearTimeout(pollTimer)
  ++refreshRun
  refreshing = false
  showFreshness()
})
window.addEventListener('online',refreshOnOpen)
document.addEventListener('visibilitychange',()=>{
  if (document.hidden) clearTimeout(pollTimer)
  else refreshOnOpen()
})
window.addEventListener('pageshow',event=>{
  if (event.persisted && !document.hidden) refreshOnOpen()
})
setInterval(()=>{
  if(document.hidden || refreshing) return
  if(!lastUpdated || Date.now()-Date.parse(lastUpdated)>=6*3600000) refreshOnOpen()
  else load()
},30*60000)
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event})
window.addEventListener('appinstalled',()=>{$('#install').hidden=true})
$('#install').onclick=async()=>{
  if(!installPrompt) return $('#installHelp').showModal()
  await installPrompt.prompt()
  installPrompt=null
}
if(window.matchMedia('(display-mode: standalone)').matches || navigator.standalone) $('#install').hidden=true
if('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(()=>{})
refreshOnOpen()
