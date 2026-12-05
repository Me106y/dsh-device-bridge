import assert from 'node:assert/strict'
import test from 'node:test'

const { rewriteValue, filePathsIn } = await import('../packages/plugin/src/host/remote.js')

test('rewrites the remote workspace prefix across nested event data', () => {
  const input = ['tool/result', { content: [{ type: 'text', text: 'wrote /home/siri/work/a.png and /home/siri/work/b.docx' }] }]
  const out = rewriteValue(input, '/home/siri/work', '/Users/x/.dsh/placeholders/abc')
  assert.match(out[1].content[0].text, /placeholders\/abc\/a\.png/)
  assert.match(out[1].content[0].text, /placeholders\/abc\/b\.docx/)
})

test('collects only file paths under the root', () => {
  const paths = filePathsIn({ a: '/home/siri/work/x.png', b: '/etc/passwd', c: ['/home/siri/work/y.docx'] }, '/home/siri/work')
  assert.deepEqual([...paths].sort(), ['/home/siri/work/x.png', '/home/siri/work/y.docx'])
})
