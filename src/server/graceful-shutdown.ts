import type http from "node:http"
import type https from "node:https"
import type { WebSocketServer } from "ws"
import { cleanup } from "../../lib/database"
import { logger } from "../../lib/logger"

interface GracefulShutdownDeps {
  httpServer: http.Server | https.Server
  wsServer?: http.Server | https.Server
  wss: WebSocketServer
}

export function setupGracefulShutdown(deps: GracefulShutdownDeps): void {
  const { httpServer, wsServer, wss } = deps

  function shutdown(signal: string, callback: () => void) {
    process.on(signal, () => {
      logger.info("server", `[signal] ${signal} received, shutting down gracefully`)
      callback()
    })
  }

  shutdown("SIGTERM", () => {
    httpServer.close(() => {
      logger.info("server", "[signal] HTTP server closed")
      wss.close(() => {
        logger.info("server", "[signal] WebSocket server closed")
        if (wsServer && wsServer !== httpServer) {
          wsServer.close(() => {
            logger.info("server", "[signal] WS server closed")
            finalizeShutdown()
          })
        } else {
          finalizeShutdown()
        }
      })
    })
  })

  shutdown("SIGINT", () => {
    httpServer.close(() => {
      finalizeShutdown()
    })
  })

  process.on("uncaughtException", (err) => {
    logger.error("server", "[signal] Uncaught Exception:", err)
    finalizeShutdown()
  })

  function finalizeShutdown() {
    cleanup()
    logger.info("server", "[signal] Database connections cleaned up")
    process.exit(0)
  }
}
