/**
 * Server entry point.
 * Initializes Next.js, HTTP server, WebSocket server, and graceful shutdown.
 */
import next from "next"
import { logger } from "../../lib/logger"
import { db, getOnlinePeers, getAllPeers } from "../../lib/database"
import { createHttpServer, initHealthChecks } from "./http"
import { setupWebSocket } from "./websocket/server"
import { setupGracefulShutdown } from "./graceful-shutdown"
import fs from "node:fs"
import path from "node:path"

const dev = process.env.NODE_ENV !== "production"
const hostname = process.env.HOST || "0.0.0.0"
const port = parseInt(process.env.PORT || "3000", 10)
const SIGNAL_PORT = parseInt(process.env.SIGNAL_PORT || "3001", 10)

const keyPath = "./certs/key.pem"
const certPath = "./certs/cert.pem"

async function start() {
  const nextApp = next({ dev, hostname, port })
  await nextApp.prepare()

  // 1. HTTP server with Next.js handler
  const { server, useHttps } = createHttpServer(nextApp, dev, hostname, port, keyPath, certPath)

  // 2. WebSocket server (separate in dev, shared in production)
  const { wss, wsServer } = setupWebSocket(server, dev, SIGNAL_PORT, hostname, useHttps, keyPath, certPath)

  // 3. Initialize health check dependencies
  const dataDir = path.join(process.cwd(), "data")
  initHealthChecks({
    wss,
    checkDb: () => {
      try {
        db.prepare("SELECT 1").get()
        return "ok" as const
      } catch {
        return "error" as const
      }
    },
    checkDisk: (dir: string) => {
      try {
        const stat = fs.statSync(dir)
        if (!stat.isDirectory()) return "error" as const
        fs.readdirSync(dir)
        return "ok" as const
      } catch {
        return "error" as const
      }
    },
    getOnlinePeers,
    getAllPeers,
  })

  // 4. Graceful shutdown
  setupGracefulShutdown({ httpServer: server, wsServer, wss })
}

start().catch((err) => {
  logger.error("server", "[server] Failed to start server:", err)
  process.exit(1)
})
