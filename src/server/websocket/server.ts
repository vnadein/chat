import http from "node:http"
import https from "node:https"
import fs from "node:fs"
import { WebSocketServer, WebSocket } from "ws"
import { logger } from "../../../lib/logger"
import { checkRateLimit, cleanupRateLimits } from "./rate-limiter"
import { startCleanupTasks, getPendingAuths } from "./peer-registry"
import { handleMessage } from "./handlers"

interface WsServerResult {
  wss: WebSocketServer
  wsServer?: http.Server | https.Server
}

/**
 * Set up WebSocket server.
 * In dev mode: separate server on SIGNAL_PORT.
 * In production: shared server with upgrade handling on the main HTTP server.
 */
export function setupWebSocket(
  mainServer: http.Server | https.Server,
  dev: boolean,
  signalPort: number,
  hostname: string,
  useHttps: boolean,
  keyPath?: string,
  certPath?: string,
): WsServerResult {
  let wsServer: http.Server | https.Server | undefined
  let wss: WebSocketServer

  if (dev) {
    wsServer = useHttps && keyPath && certPath
      ? https.createServer({ key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) })
      : http.createServer()
    wss = new WebSocketServer({ server: wsServer })

    wsServer.listen(signalPort, hostname, () => {
      const wsProtocol = useHttps ? "wss" : "ws"
      logger.info("server", `[signal] WebSocket signaling active at ${wsProtocol}://${hostname === "0.0.0.0" ? "localhost" : hostname}:${signalPort}/ws`)
    })
  } else {
    wsServer = mainServer
    wss = new WebSocketServer({ noServer: true })
    mainServer.on("upgrade", (req, socket, head) => {
      const url = new URL(req.url ?? "/", `http://${req.headers.host}`)
      if (url.pathname === "/ws") {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit("connection", ws, req)
        })
        return
      }
      socket.destroy()
    })
  }

  // Start periodic cleanup tasks (ping, stale eviction, DB cleanup)
  startCleanupTasks()

  // Connection handler
  wss.on("connection", (ws) => {
    // Use an object ref so handlers can mutate the current peerId
    const myIdRef: { current: string | null } = { current: null }

    ws.on("message", (raw) => {
      if (!checkRateLimit(ws, myIdRef.current ?? undefined)) {
        ws.close(1008, "Rate limit exceeded")
        return
      }
      handleMessage(ws, myIdRef, raw as Buffer)
    })

    ws.on("close", () => {
      cleanupRateLimits(ws)
      // Clean up pending auth if this ws was in the pending map
      getPendingAuths().delete(ws)
    })

    ws.on("error", (err) => {
      logger.warn("server", `[signal] WebSocket error: ${err.message}`)
      cleanupRateLimits(ws)
      getPendingAuths().delete(ws)
    })
  })

  return { wss, wsServer: dev ? wsServer : undefined }
}
