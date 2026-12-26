// Stands in for Supabase with made-up data, so the backup script can be tried without touching the live app.
// node fake-server.mjs   then run the script with -Url http://localhost:55000 and the key sb_secret_test
import http from 'node:http'

const tables = {
  bids: Array.from({ length: 1203 }, (_, i) => ({ id: i, name: `Made-up bid ${i} \u00e9`, at: '2026-01-01T00:00:00.123456+00:00', value: 1.10 })),
  settings: [{ id: 1, key: 'shop_rate', nested: { a: [1, { b: null }] } }],
  empty_table: [],
}
const files = { plans: { 'job a/plan #1 & \u00e9.pdf': 'plan one', 'job a/deep/empty.pdf': '' }, receipts: {}, field: {} }
for (let i = 0; i < 130; i++) files.receipts[`job/${i}_receipt.pdf`] = `receipt ${i}`
const updated = '2026-02-01T10:00:00.123Z'

http.createServer((req, res) => {
  let body = ''
  req.on('data', chunk => { body += chunk }).on('end', () => {
    const url = new URL(req.url, 'http://localhost')
    const send = (value, status = 200, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(value)) }
    // Like Supabase, secret keys are refused from anything that looks like a browser.
    if (req.headers.apikey !== 'sb_secret_test' || /Mozilla/.test(req.headers['user-agent'] ?? '')) return send({}, 401)
    if (url.pathname === '/rest/v1/') {
      return send({ definitions: Object.fromEntries(Object.keys(tables).map(name => [name, { properties: { id: { description: 'Note:\nThis is a Primary Key.<pk/>' } } }])) })
    }
    const table = tables[url.pathname.replace('/rest/v1/', '')]
    if (table) {
      const offset = Number(url.searchParams.get('offset'))
      const page = table.slice(offset, offset + Number(url.searchParams.get('limit')))
      return send(page, 200, { 'content-range': `${page.length ? `${offset}-${offset + page.length - 1}` : '*'}/${table.length}` })
    }
    if (url.pathname === '/auth/v1/admin/users') return send({ users: url.searchParams.get('page') === '1' ? [{ id: 1, email: 'someone@example.com' }] : [] })
    if (url.pathname === '/storage/v1/bucket') return send(Object.keys(files).map(id => ({ id })))
    const list = url.pathname.match(/object\/list\/(.+)/)
    if (list && req.method === 'POST') {
      const { prefix, limit, offset } = JSON.parse(body)
      const start = prefix ? `${prefix}/` : ''
      const found = new Map()
      for (const [path, text] of Object.entries(files[list[1]])) {
        if (!path.startsWith(start)) continue
        const [name, ...rest] = path.slice(start.length).split('/')
        found.set(name, rest.length ? { name, id: null, updated_at: null, metadata: null } : { name, id: 'x', updated_at: updated, metadata: { size: Buffer.byteLength(text) } })
      }
      return send([...found.values()].slice(offset, offset + limit))
    }
    const file = url.pathname.match(/object\/authenticated\/([^/]+)\/(.+)/)
    const text = file && files[file[1]]?.[decodeURIComponent(file[2])]
    if (text !== undefined && text !== null) { res.writeHead(200, { 'content-type': 'application/pdf' }); return res.end(text) }
    send({}, 404)
  })
}).listen(55000, () => console.log('Made-up data on http://localhost:55000'))
