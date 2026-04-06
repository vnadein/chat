type LogLevel = "debug" | "info" | "warn" | "error";

interface LogEntry {
  level: LogLevel;
  module: string;
  message: string;
  data?: unknown;
  timestamp: number;
}

const LOG_LEVELS: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };
const MAX_LOG_ENTRIES = 500;
const logHistory: LogEntry[] = [];

let currentLevel: LogLevel = process.env.NODE_ENV === "production" ? "warn" : "debug";

export function setLogLevel(level: LogLevel) {
  currentLevel = level;
}

function log(level: LogLevel, module: string, message: string, data?: unknown) {
  if (LOG_LEVELS[level] < LOG_LEVELS[currentLevel]) return;

  const entry: LogEntry = { level, module, message, data, timestamp: Date.now() };
  logHistory.push(entry);
  if (logHistory.length > MAX_LOG_ENTRIES) logHistory.shift();

  const prefix = `[${level.toUpperCase()}] [${module}]`;
  switch (level) {
    case "debug":
      console.debug(prefix, message, data ?? "");
      break;
    case "info":
      console.info(prefix, message, data ?? "");
      break;
    case "warn":
      console.warn(prefix, message, data ?? "");
      break;
    case "error":
      console.error(prefix, message, data ?? "");
      break;
  }
}

export const logger = {
  debug: (module: string, message: string, data?: unknown) => log("debug", module, message, data),
  info: (module: string, message: string, data?: unknown) => log("info", module, message, data),
  warn: (module: string, message: string, data?: unknown) => log("warn", module, message, data),
  error: (module: string, message: string, data?: unknown) => log("error", module, message, data),
  getHistory: () => [...logHistory],
  clearHistory: () => { logHistory.length = 0; },
};
