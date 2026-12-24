// Keep the original words. Only infer layout from explicit markers, section
// labels, and the line breaks supplied by the employer.
const headings = [
  'about us', 'about the role', 'about the position', 'position summary',
  'job description', 'job profile', 'job summary', 'working conditions',
  'responsibilities', 'key responsibilities', 'duties and responsibilities',
  'duties', 'primary duties', 'key duties', 'attributes', 'benefits',
  'qualifications', 'required qualifications', 'qualification/certifications',
  'qualifications/certifications', 'requirements', 'skills and abilities',
  'what we offer', 'how to apply'
]
const inlineHeading = new RegExp('(^|[.!?] +)(' + headings.join('|') + '): *', 'gim')
const listHeading = /\b(duties|responsibilities|attributes|benefits|qualifications?|certifications?|requirements|skills|abilities|competencies|tasks|job profile)\b/i
const bullet = /^(?:[•▪●‣]|[-–—*](?=\s))\s*(.+)/
const numbered = /^(\d{1,3})[.)](?:\s+|(?=[^\s\d]))(.+)/

// An inline marker must belong to a sequence. Avoid breaking pay amounts,
// times, dates, licence classes and ordinary sentences ending in a number.
function splitNumbered(line) {
  const markers = [...line.matchAll(/(?:^|\s)(\d{1,3})[.)](?:\s+(?=\S)|(?=[A-Za-z]))/g)]
  const starts = []
  markers.forEach((marker,i)=>{
    const n = Number(marker[1])
    if (Number(markers[i-1]?.[1]) === n-1 || Number(markers[i+1]?.[1]) === n+1) {
      starts.push(marker.index)
    }
  })
  if (!starts.length) return [line]
  return [line.slice(0,starts[0]), ...starts.map((pos,i)=>line.slice(pos,starts[i+1]))]
}

function classify(line, next) {
  const number = line.match(numbered)
  if (number) return {type:'ol', number:Number(number[1]), text:number[2]}
  const item = line.match(bullet)
  if (item) return {type:'ul', text:item[1]}
  if (line.length <= 65 && (line.endsWith(':') || headings.includes(line.toLowerCase()) ||
      (bullet.test(next) && !/[.!?]$/.test(line)))) {
    return {type:'h4', text:line}
  }
  const label = line.match(/^([A-Za-z][A-Za-z0-9 #&()/'-]{0,45}:)\s+(.+)$/)
  if (label) return {type:'label', label:label[1], text:label[2]}
  return {type:'p', text:line}
}

export function formatPosting(text, inline) {
  const lines = text.replace(/\r\n?/g,'\n')
    .replace(inlineHeading,'$1\n$2:\n')
    .replace(/[ \t]+(?=[•▪●‣])/g,'\n')
    .split('\n').flatMap(splitNumbered).map(line=>line.trim()).filter(Boolean)
  const blocks = lines.map((line,i)=>classify(line,lines[i+1] || ''))
  const html = []
  let list = '', inferList = false
  for (const [i, block] of blocks.entries()) {
    let {type} = block
    if (type === 'h4') {
      // Unmarked lists are common after headings like "Qualifications".
      inferList = listHeading.test(block.text) && blocks[i+1]?.type === 'p' && blocks[i+2]?.type === 'p'
    } else if (type !== 'p') {
      inferList = false
    }
    if (inferList && type === 'p') type = 'ul'
    const nextList = type === 'ol' || type === 'ul' ? type : ''
    if (list !== nextList) {
      if (list) html.push('</'+list+'>')
      list = nextList
      if (list) html.push('<'+list+'>')
    }
    const content = inline(block.text)
    if (list) {
      const value = list === 'ol' ? ' value="'+block.number+'"' : ''
      html.push('<li'+value+'>'+content+'</li>')
    } else if (type === 'label') {
      html.push('<p><strong>'+inline(block.label)+'</strong> '+content+'</p>')
    } else {
      html.push('<'+type+'>'+content+'</'+type+'>')
    }
  }
  if (list) html.push('</'+list+'>')
  return html.join('')
}
