// Searches and alerts share the same filters, including Saskatchewan posting dates.
const dayMs = 86400000
const normalize = text => text.toLowerCase().trim().replace(/\s+/g, ' ')
export function searchKey({query, city, cats, days, multiple}) {
  return JSON.stringify([normalize(query), city, [...cats].sort(), days, multiple])
}
export function matchingJobs(jobs, {query, city, cats, days, multiple}, today) {
  const tokens = normalize(query).split(' ').filter(Boolean)
  const minDate = today - (days - 1) * dayMs
  return jobs.filter(job => (!city || job.location === city) &&
    (!cats.length || cats.includes(job.noc[0])) && (!multiple || job.positions > 1) &&
    (!days || Date.parse(job.date) >= minDate) &&
    tokens.every(token => job.search.includes(token)))
}

// Compare IDs instead of dates. This catches later additions on the same day.
export function alertResults(jobs, alert, today) {
  const seen = new Set(alert.seen)
  const all = matchingJobs(jobs, alert.filters, today)
  const fresh = all.filter(job => !seen.has(job.id))
  return {all, fresh}
}

const common = new Set('the and for with part full time casual temp temporary permanent term seasonal position contract summer student senior junior shift evening night weekend day days hours needed wanted'.split(' '))
function words(title) {
  return new Set(normalize(title).split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1 && !common.has(w)))
}

// Each result must match a saved search, job title or specific occupation.
// Location affects ranking, but never qualifies an unrelated job by itself.
export function recommendations(jobs, seeds, alertIds = new Set()) {
  const omit = new Set(seeds.map(job => job.id))
  // Index the user's roles once per ranking pass. Avoid scanning every saved
  // role for every posting on a phone with a long application history.
  const byOccupation=new Map(), byWord=new Map(), byTitle=new Map()
  function index(map,key,role) {
    if (!map.has(key)) map.set(key,[])
    map.get(key).push(role)
  }
  for (const job of seeds) {
    const role={...job,titleKey:normalize(job.title),words:words(job.title)}
    index(byOccupation,role.noc,role)
    index(byTitle,role.titleKey,role)
    for (const word of role.words) index(byWord,word,role)
  }
  const ranked = []
  for (const job of jobs) {
    if (omit.has(job.id)) continue
    const isAlert = alertIds.has(job.id)
    if (!isAlert && !seeds.length) continue
    let best = 0, reason = ''
    const titleKey=normalize(job.title)
    const candidates=new Set(byOccupation.get(job.noc))
    for (const role of byTitle.get(titleKey)||[]) candidates.add(role)
    const tokens=words(job.title)
    const overlapCount=new Map()
    for (const word of tokens) {
      for (const role of byWord.get(word)||[]) {
        const amount=(overlapCount.get(role)||0)+1
        overlapCount.set(role,amount)
        if (amount>=2) candidates.add(role)
      }
    }
    for (const role of candidates) {
      const sameOccupation = role.noc === job.noc
      const sameCity = role.location === job.location
      const sameTitle = role.titleKey === titleKey
      const overlap = overlapCount.get(role) || 0
      const similarity = overlap / Math.max(1,role.words.size,tokens.size)
      if (!sameOccupation && !sameTitle && !(overlap >= 2 && similarity >= .6)) continue
      const score = (sameOccupation ? 4 : 0) + (sameTitle ? 4 : 3*similarity) + (sameCity ? 4 : 0)
      if (score > best) {
        best = score
        reason = role.title
      }
    }
    if (isAlert || best) ranked.push({job, score:best + (isAlert ? 14 : 0), reason:isAlert ? 'Matches your job alert' : 'Similar to ' + reason})
  }
  return ranked.sort((a,b) => b.score-a.score || b.job.date.localeCompare(a.job.date))
}

export const dateKey = today => new Date(today).toISOString().slice(0,10)
export const due = (record,today) => Boolean(record.followUp && record.followUp <= dateKey(today))
export function sortApplications(records, today) {
  return [...records].sort((a,b) => Number(due(b,today))-Number(due(a,today)) ||
    (a.followUp || '9999').localeCompare(b.followUp || '9999') || b.time-a.time)
}
export function followUpText(record, today) {
  if (!record.followUp) return ''
  const diff = (Date.parse(record.followUp) - today) / dayMs
  if (diff === 0) return 'Follow up today'
  if (diff === 1) return 'Follow up tomorrow'
  if (diff < 0) return 'Follow-up overdue by ' + (-diff) + (diff === -1 ? ' day' : ' days')
  return 'Follow up ' + new Date(record.followUp).toLocaleDateString('en-CA', {
    timeZone:'UTC', month:'short', day:'numeric', ...(record.followUp.slice(0,4)===dateKey(today).slice(0,4)?{}:{year:'numeric'})
  })
}
