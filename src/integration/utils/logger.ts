export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3
}

function parseLogLevel(level: string): LogLevel {
  switch (level.toUpperCase()) {
    case 'DEBUG':
      return LogLevel.DEBUG
    case 'INFO':
      return LogLevel.INFO
    case 'WARN':
      return LogLevel.WARN
    case 'ERROR':
      return LogLevel.ERROR
    default:
      return LogLevel.ERROR
  }
}

function resolveDefaultLogLevel(): LogLevel {
  const configured = process.env.CLAUDE_MEM_OPENCODE_LOG_LEVEL
  if (configured) {
    return parseLogLevel(configured)
  }

  const debug = process.env.CLAUDE_MEM_OPENCODE_DEBUG
  if (debug === '1' || debug === 'true') {
    return LogLevel.DEBUG
  }

  return LogLevel.ERROR
}

export class Logger {
  private context: string
  private minLevel: LogLevel

  constructor(context: string, minLevel?: LogLevel) {
    this.context = context
    this.minLevel = minLevel ?? resolveDefaultLogLevel()
  }

  private shouldLog(level: LogLevel): boolean {
    return level >= this.minLevel
  }

  debug(message: string, ...args: any[]) {
    if (this.shouldLog(LogLevel.DEBUG)) {
      console.log(`[${this.context}] [DEBUG] ${message}`, ...args)
    }
  }

  info(message: string, ...args: any[]) {
    if (this.shouldLog(LogLevel.INFO)) {
      console.log(`[${this.context}] [INFO] ${message}`, ...args)
    }
  }

  warn(message: string, ...args: any[]) {
    if (this.shouldLog(LogLevel.WARN)) {
      console.warn(`[${this.context}] [WARN] ${message}`, ...args)
    }
  }

  error(message: string, ...args: any[]) {
    if (this.shouldLog(LogLevel.ERROR)) {
      console.error(`[${this.context}] [ERROR] ${message}`, ...args)
    }
  }
}
