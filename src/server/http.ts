import http from "node:http"
import https from "node:https"
import fs from "node:fs"
import path from "node:path"
import { WebSocketServer } from "ws"
import { logger } from "../../lib/logger"

interface HttpServerResult {
  server: http.Server | https.Server
  useHttps: boolean
}

/**
 * Health check dependencies state — updated after all services start.
 */
let healthCheckDeps: {
  wss?: WebSocketServer
  checkDb: () => "ok" | "error"
  checkDisk: (dir: string) => "ok" | "warning" | "error"
  getOnlinePeers: () => unknown[]
  getAllPeers: () => unknown[]
} | null = null

/**
 * Initialize health check dependencies after services are ready.
 */
export function initHealthChecks(deps: typeof healthCheckDeps) {
  healthCheckDeps = deps
}

/**
 * Create HTTP/HTTPS server with security headers and Next.js handler.
 * Returns the server instance + whether HTTPS is enabled.
 */
export function createHttpServer(
  nextApp: ReturnType<typeof import("next").default>,
  dev: boolean,
  hostname: string,
  port: number,
  keyPath?: string,
  certPath?: string,
): HttpServerResult {
  const handle = nextApp.getRequestHandler()

  const requestHandler = (req: http.IncomingMessage, res: http.ServerResponse) => {
    // Security headers
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("X-Frame-Options", "DENY")
    res.setHeader("X-XSS-Protection", "1; mode=block")
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin")
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=self, geolocation=()",
    )
    res.setHeader(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "connect-src 'self' ws: wss:",
        "media-src 'self' blob:",
        "object-src 'none'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join("; "),
    )
    if (!dev) {
      res.setHeader(
        "Strict-Transport-Security",
        "max-age=63072000; includeSubDomains; preload",
      )
    }

    // CORS
    const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(",") || []
    const origin = req.headers.origin
    if (origin && (allowedOrigins.length === 0 || allowedOrigins.includes(origin))) {
      res.setHeader("Access-Control-Allow-Origin", origin)
    } else if (dev) {
      res.setHeader("Access-Control-Allow-Origin", "*")
    }
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
    res.setHeader("Access-Control-Allow-Headers", "Content-Type")
    res.setHeader("Access-Control-Max-Age", "86400")

    if (req.method === "OPTIONS") {
      res.writeHead(204)
      res.end()
      return
    }

    // Health check endpoint with dependency checks
    if (req.url === "/health" || req.url === "/api/health") {
      const deps = healthCheckDeps
      const dbStatus = deps ? deps.checkDb() : "error"
      const diskStatus = deps ? deps.checkDisk(path.join(process.cwd(), "data")) : "error"
      const wsStatus = deps?.wss ? ("ok" as const) : ("error" as const)
      const wsClients = deps?.wss ? deps.wss.clients.size : 0
      const onlineCount = deps ? deps.getOnlinePeers().length : 0
      const allCount = deps ? deps.getAllPeers().length : 0

      // Determine overall status
      const hasError = dbStatus === "error" || diskStatus === "error" || wsStatus === "error"
      const hasWarning = dbStatus !== "error" && diskStatus === "warning"

      const overallStatus = hasError ? "unhealthy" : hasWarning ? "degraded" : "ok"
      const statusCode = hasError ? 503 : 200

      res.writeHead(statusCode, { "Content-Type": "application/json" })
      res.end(
        JSON.stringify({
          status: overallStatus,
          uptime: process.uptime(),
          timestamp: Date.now(),
          details: {
            database: dbStatus,
            websocket: {
              status: wsStatus,
              clients: wsClients,
            },
            disk: diskStatus,
            peers: {
              online: onlineCount,
              total: allCount,
            },
          },
        }),
      )
      return
    }

    handle(req, res)
  }

  const useHttps = !!(keyPath && certPath && fs.existsSync(keyPath) && fs.existsSync(certPath))

  const server = useHttps
    ? https.createServer(
        { key: fs.readFileSync(keyPath!), cert: fs.readFileSync(certPath!) },
        requestHandler,
      )
    : http.createServer(requestHandler)

  server.listen(port, hostname, () => {
    const protocol = useHttps ? "https" : "http"
    logger.info(
      "server",
      `[server] Ready on ${protocol}://${hostname === "0.0.0.0" ? "localhost" : hostname}:${port} (${dev ? "dev" : "production"})`,
    )
    if (useHttps) {
      logger.info("server", "[server] SSL certificates loaded (HTTPS enabled)")
    }
    if (hostname === "0.0.0.0") {
      logger.info("server", `[server] Accessible from external network on port ${port}`)
    }
  })

  return { server, useHttps }
}
