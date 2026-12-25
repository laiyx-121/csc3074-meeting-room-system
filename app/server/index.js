import { createServer } from 'node:https'
import { createApp } from './app.js'
import { pool, port, production, tls, behindNginx } from './config.js'

const app = createApp()
const host = production && !behindNginx ? '0.0.0.0' : '127.0.0.1'
const server = (tls ? createServer(tls, app) : app).listen(port, host, () => {
  console.log(
    'Roomly listening on ' + (tls ? 'https' : 'http') + '://' + host + ':' + server.address().port,
  )
})
function shutdown() {
  server.close(async () => {
    await pool.end()
    process.exit(0)
  })
  setTimeout(() => process.exit(1), 15000).unref()
}
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
