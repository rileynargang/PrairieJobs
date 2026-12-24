// Read public search result rows and posting fields. Only plain text goes to the client.
const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ndash:'–',mdash:'—',rsquo:'’',lsquo:'‘',ldquo:'“',rdquo:'”',bull:'•',hellip:'…',eacute:'é',Eacute:'É'}
function textOnly(markup, multiline=false){
  let value=markup.replace(/<(script|style|button)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
    .replace(/\s+/g,' ').replace(/<br\s*\/?>|<\/p>/gi,'\n').replace(/<li\b[^>]*>/gi,'\n• ')
    .replace(/<[^>]*>/g,'').replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi,(token,code)=>{
      if(code[0]!=='#')return Object.hasOwn(entities,code)?entities[code]:token
      const n=code[1].toLowerCase()==='x'?parseInt(code.slice(2),16):Number(code.slice(1))
      return n <= 0x10ffff?String.fromCodePoint(n):token
    }).replace(/[\u00a0\t ]+/g,' ')
  return (multiline?value.replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n'):value.replace(/\s+/g,' ')).trim()
}
const months='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
function jobDate(raw){
  const [d,m,y]=raw.split('-')
  const month=months.indexOf(m?.toLowerCase())+1
  if(!month || !/^\d{4}$/.test(y) || !/^\d{1,2}$/.test(d)) throw Error('Date missing')
  return y+'-'+String(month).padStart(2,'0')+'-'+d.padStart(2,'0')
}
export function parseResults(html){
  const pages=Math.max(1,...Array.from(html.matchAll(/listing\.jsp\?[^"']*?\bpage=(\d+)["']/gi),m=>Number(m[1])))
  const jobs=[]
  for(const line of html.split(/<\/tr>/i)){
    const link=/<a\b[^>]*href=["'][^"']*detail\.jsp\?job_order_id=(\d+)["'][^>]*>([\s\S]*?)<\/a>/i.exec(line)
    if(!link)continue
    const rest=line.slice(link.index+link[0].length)
    const noc=rest.split(/<\/td>/i,1)[0].match(/NOC\s*(\d{5})/i)?.[1]
    const fields=Array.from(rest.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi),m=>textOnly(m[1]))
    const [employer,town,date,count]=fields
    const positions=Number(count?.replaceAll(',',''))
    if(!noc || !employer || !town || !Number.isInteger(positions) || positions<1) throw Error('Unexpected listing')
    const location=town.toLowerCase().replace(/\b[a-z]/g,c=>c.toUpperCase()).replace(/\bMc([a-z])/g,(_,c)=>'Mc'+c.toUpperCase())
    jobs.push({id:link[1],title:textOnly(link[2]),employer,location,date:jobDate(date),positions,noc})
  }
  if(!jobs.length || pages>200 || (jobs.length===100 && pages===1))throw Error('Unexpected search page')
  return {jobs,pages}
}
const fieldNames = new Map(Object.entries({
  'Wage/Salary Info':'pay','Employment Terms':'terms','Education':'education','Experience':'experience',
  'Apply By Date':'deadline','Length of Employment':'duration','How To Apply?':'howToApply','How To Apply':'howToApply'
}))
const contactNames = new Map(Object.entries({'Employer Address':'address','Contact Name':'contact','Contact Phone':'phone',
  'Contact Fax':'fax','Contact Email':'email','Employer Website':'website'}))
export function parsePosting(html){
  const data={}
  const order=html.match(/Job Order #\s*:?\s*(\d+)/i)?.[1]
  if(order)data.jobNumber=order
  for(const pair of html.matchAll(/<div[^>]*class=["']left_job_order["'][^>]*>([\s\S]*?)<\/div>\s*<div[^>]*class=["']right_job_order["'][^>]*>([\s\S]*?)<\/div>/gi)){
    const name=fieldNames.get(textOnly(pair[1]).replace(/:$/,''))
    if(name)data[name]=textOnly(pair[2],true)
  }
  const contacts=(html.split(/id=["']emp_details["']/i)[1]||'').split('<!-- end emp_details')[0]
  for(const pair of contacts.matchAll(/<strong>([^<>]+)<\/strong>([\s\S]*?)<\/div>/gi)){
    const name=contactNames.get(textOnly(pair[1]).replace(/:$/,''))
    if(!name)continue
    const link=pair[2].match(/href=["'](https?:\/\/[^"']+)["']/i)?.[1]
    data[name]=textOnly(name==='website'&&link?link:pair[2],true)
  }
  for(const section of html.matchAll(/<h3>\s*(Description|Skills and Abilities)\s*<\/h3>([\s\S]*?)(?=<\/div>|<h3>|$)/gi)){
    const paras=Array.from(section[2].matchAll(/<(p|ul|ol)\b[^>]*>([\s\S]*?)<\/\1>/gi),m=>textOnly(m[2],true))
    data[section[1].toLowerCase()==='description'?'description':'skills']=paras.filter(Boolean).join('\n\n')
  }
  const bank=html.match(/href=["'](https:\/\/(?:sk|www)\.jobbank\.gc\.ca\/jobsearch\/jobposting\/\d+\/?)["']/i)?.[1]
  if(bank)data.bank=bank
  if(!data.description && !data.terms && !data.howToApply)throw Error('Posting unavailable')
  return data
}
