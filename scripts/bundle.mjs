import fs from 'node:fs'
import { gzipSync } from 'node:zlib'
const assets = {}
const types = {html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',woff2:'font/woff2',png:'image/png',svg:'image/svg+xml',txt:'text/plain; charset=utf-8',webmanifest:'application/manifest+json'}
for(const name of fs.readdirSync('public')) {
  const ext=name.split('.').at(-1)
  if (!types[ext]) throw Error('Unexpected file type: '+name)
  const binary = ext==='woff2'||ext==='png'
  assets['/'+name]=[types[ext],fs.readFileSync('public/'+name, binary?'base64':'utf8'),binary]
}
if (!fs.existsSync('data/jobs.json')) await import('./snapshot.mjs')
const data=fs.readFileSync('data/jobs.json')
const seed=JSON.parse(data)
if(seed.jobs.length<1) throw Error('No jobs in bootstrap')
fs.mkdirSync('dist/server',{recursive:true})
fs.writeFileSync('dist/server/index.js', [
  'const assets='+JSON.stringify(assets),
  'const encodedSeed='+JSON.stringify(gzipSync(data).toString('base64')),
  'const seedTime='+Date.parse(seed.updated)/1000,
  fs.readFileSync('worker/parser.js','utf8'),
  fs.readFileSync('worker/routes.js','utf8')
].join('\n'))
