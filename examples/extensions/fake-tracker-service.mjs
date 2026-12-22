// A fake Acme Tracker on this computer, to try the acme-tracker example without a real service:
//   node examples/extensions/fake-tracker-service.mjs [port]
// It accepts the token `example-token` and prints the address to type in the cockpit. Port 0 picks a
// free one. Never expose it beyond this computer: it only listens on 127.0.0.1.
import { createServer } from 'node:http'

const TOKEN = 'example-token'
const port = Number(process.argv[2] ?? 4317)

const issues = [
  {
    id: 101,
    key: 'ACME-12',
    title: 'Add the login page',
    project: 'ACME',
    type: 'Task',
    status: 'In progress',
    started: true,
    updatedAt: '2026-12-21T14:30:00.000Z',
  },
  {
    id: 102,
    key: 'ACME-15',
    title: 'Show the build number in the footer',
    project: 'ACME',
    type: 'Task',
    status: 'To do',
    started: false,
    updatedAt: '2026-12-20T09:10:00.000Z',
  },
  {
    id: 103,
    key: 'ACME-18',
    title: 'Fix the date in the export',
    project: 'ACME',
    type: 'Bug',
    status: 'To do',
    started: false,
    updatedAt: '2026-12-19T17:45:00.000Z',
  },
]

const json = (response, status, body) => {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(body))
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1')
  if (url.pathname.startsWith('/issues/')) {
    response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
    response.end(`Issue ${decodeURIComponent(url.pathname.slice('/issues/'.length))}\n`)
    return
  }
  if (request.headers.authorization !== `Bearer ${TOKEN}`) {
    json(response, 401, { message: 'unauthorized' })
    return
  }
  if (url.pathname === '/api/me') json(response, 200, { username: 'ana', name: 'Ana Souza' })
  else if (url.pathname === '/api/issues') json(response, 200, issues)
  else json(response, 404, { message: 'not found' })
})

server.listen(port, '127.0.0.1', () => {
  const address = server.address()
  process.stdout.write(`http://127.0.0.1:${address.port}\n`)
})
