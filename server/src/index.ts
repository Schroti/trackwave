import './loadEnv.js'
import cors from 'cors'
import express from 'express'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import musicRoutes from './routes/music.js'
import musicbrainzRoutes from './routes/musicbrainz.js'
import settingsRoutes from './routes/settings.js'
import wantedRoutes from './routes/wanted.js'
import { startNightlyScheduler } from './sync/nightlyScheduler.js'
import { recoverInterruptedSyncs, startSyncRetryTimer } from './sync/syncQueue.js'

const app = express()
const port = Number(process.env.PORT ?? 8787)
const isProduction = process.env.NODE_ENV === 'production'

// Frontend and API share an origin in production, so CORS is only needed for local development.
if (!isProduction) {
  app.use(cors())
}
app.use(express.json())

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' })
})

app.use('/api', musicRoutes)
app.use('/api/musicbrainz', musicbrainzRoutes)
app.use('/api/wanted', wantedRoutes)
app.use('/api/settings', settingsRoutes)

if (isProduction) {
  const __filename = fileURLToPath(import.meta.url)
  const __dirname = path.dirname(__filename)
  const frontendDistPath = path.resolve(__dirname, '../../frontend/dist')

  app.use(express.static(frontendDistPath))
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(frontendDistPath, 'index.html'))
  })
}

recoverInterruptedSyncs()

app.listen(port, () => {
  startNightlyScheduler()
  startSyncRetryTimer()

  // eslint-disable-next-line no-console
  console.log(`Trackwave server listening on port ${port}`)
})
