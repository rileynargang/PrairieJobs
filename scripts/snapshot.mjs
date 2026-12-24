// Bootstrap from the app's public search index. Never upload a user's browser data.
import {mkdir, writeFile, rename} from 'node:fs/promises'

const endpoint = 'https://prairiejobs.foggyonyx1024.chatgpt.site/api/jobs'
const response = await fetch(endpoint, {signal:AbortSignal.timeout(30000)})
if (!response.ok) throw Error('Could not load the PrairieJobs index (HTTP ' + response.status + ')')
const {jobs,updated} = await response.json()
if (!Number.isFinite(Date.parse(updated)) || !Array.isArray(jobs) || !jobs.length ||
    !jobs.every(j=>/^\d{1,12}$/.test(j.id) && /^\d{5}$/.test(j.noc) &&
      [j.title,j.employer,j.location,j.date].every(x=>typeof x==='string' && x.length) &&
      Number.isInteger(j.positions) && j.positions>0)) {
  throw Error('Unexpected response. The previous index has been preserved.')
}
await mkdir('data',{recursive:true})
await writeFile('data/jobs.json.tmp', JSON.stringify({jobs,updated}))
await rename('data/jobs.json.tmp', 'data/jobs.json')
console.log('Downloaded ' + jobs.length + ' listings updated ' + updated)
