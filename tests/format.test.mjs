import test from 'node:test'
import assert from 'node:assert/strict'
import { formatPosting } from '../public/format.js'

const format = text => formatPosting(text, s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;'))

test('Employer headings, numbers without spaces, and unmarked lists',()=>{
  const duties = Array.from({length:10},(_,i)=> (i+1)+'.Task '+(i+1))
  const content = ['About our team.','Job Profile:',...duties,'Attributes:','Patient','Flexible',
    'Qualification/Certifications:', 'First Aid', 'CPR','Working Conditions:', 'Travel is required.']
  const html = format(content.join('\r\n'))
  assert.equal(html.match(/<li value=/g).length,10)
  assert.match(html,/<h4>Job Profile:<\/h4><ol><li value="1">Task 1<\/li>/)
  assert.match(html,/<li value="10">Task 10<\/li><\/ol><h4>Attributes:<\/h4><ul><li>Patient<\/li><li>Flexible<\/li><\/ul>/)
  assert.match(html,/<h4>Qualification\/Certifications:<\/h4><ul>/)
  assert.ok(html.endsWith('<h4>Working Conditions:</h4><p>Travel is required.</p>'))
})

test('Handles flattened numbered duties in a paragraph and broken numbering',()=>{
  const html = format('Join us. Job Profile: 1.Learn. 2. Help. 3) Teach. Benefits: Paid leave.')
  assert.equal(html,'<p>Join us.</p><h4>Job Profile:</h4><ol><li value="1">Learn.</li><li value="2">Help.</li><li value="3">Teach.</li></ol><h4>Benefits:</h4><p>Paid leave.</p>')
  assert.equal(format('2. 5 years required\n4. Lead'),'<ol><li value="2">5 years required</li><li value="4">Lead</li></ol>')
})

test('Job Bank subheadings and bullets remain separate',()=>{
  assert.equal(format('Languages\n- English\n- French\nBenefits\n• Dental\n• Medical'),
    '<h4>Languages</h4><ul><li>English</li><li>French</li></ul><h4>Benefits</h4><ul><li>Dental</li><li>Medical</li></ul>')
})

test('Amounts, abbreviations, times, links and ordinary prose survive formatting',()=>{
  const text='24.06 per hour. 7:30 am. Class 5. Visit https://example.org/1.2 for details (e.g. pay).'
  assert.equal(format(text),'<p>'+text+'</p>')
  assert.equal(format('FTE: 0.75\nSalary: $25.00 – $29.00'),'<p><strong>FTE:</strong> 0.75</p><p><strong>Salary:</strong> $25.00 – $29.00</p>')
  assert.equal(format('About Us:\n1.<script>alert(1)</script>'),'<h4>About Us:</h4><ol><li value="1">&lt;script>alert(1)&lt;/script></li></ol>')
})
