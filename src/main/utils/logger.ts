import log from 'electron-log/main'
import { join } from 'path'
import { promises as fs } from 'fs'
import { app } from 'electron'
import { is } from '@electron-toolkit/utils'

const LOG_MAX_SIZE = 10 * 1024 * 1024 // 单个日志文件最大 10M
const LOG_RETENTION_DAYS = 30 // 日志保留天数

const pad = (value: number): string => String(value).padStart(2, '0')
const formatDate = (date: Date): string =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

// 关闭 electron-log 自带控制台输出，开发环境由下方 logger 包装器直接打印
log.transports.console.level = false
// 仅生产环境写文件，开发环境不写文件
log.transports.file.level = is.dev ? false : 'info'
log.transports.file.maxSize = LOG_MAX_SIZE
// 输出格式
log.transports.file.format = '[{y}-{m}-{d} {h}:{i}:{s}.{ms}] [{level}]{scope} {text}'
// 文件位置及命名方式：按日志产生时间动态生成，避免跨天后仍写入前一天的文件
log.transports.file.resolvePathFn = (_vars, message) => {
  return join(app.getPath('logs'), `${formatDate(message?.date ?? new Date())}.log`)
}

// initialize the logger for any renderer process
log.initialize()

// 清理超过保留天数的历史日志
export async function cleanOldLogs(): Promise<void> {
  if (is.dev) return
  logger.info('清理超过保留天数的历史日志')
  const logDir = app.getPath('logs')
  const expireAt = Date.now() - LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000
  const files = await fs.readdir(logDir).catch(() => [])
  await Promise.all(
    files.map(async (name: string) => {
      if (!name.endsWith('.log')) return
      const filePath = join(logDir, name)
      const stat = await fs.stat(filePath).catch(() => null)
      if (stat && stat.mtimeMs < expireAt) {
        await fs.unlink(filePath).catch(() => {})
      }
    })
  )
  logger.info('历史日志清理完成')
}

// 有六个日志级别error, warn, info, verbose, debug, silly。默认是silly
export const logger = {
  info(...params: unknown[]) {
    if (is.dev) {
      console.log('Main', ...params)
    } else {
      log.info('Main', ...params)
    }
  },
  warn(...params: unknown[]) {
    if (is.dev) {
      console.debug('Main⚠️', ...params)
    } else {
      log.warn('Main⚠️', ...params)
    }
  },

  error(...params: unknown[]) {
    if (is.dev) {
      console.error('Main❌', ...params)
    } else {
      log.error('Main❌', ...params)
    }
  },

  success(...params: unknown[]) {
    if (is.dev) {
      console.info('Main✅', ...params)
    } else {
      log.info('Main✅', ...params)
    }
  },

  debug(...params: unknown[]) {
    if (is.dev) {
      console.debug('Main🐞', ...params)
    } else {
      log.debug('Main🐞', ...params)
    }
  },

  verbose(...params: unknown[]) {
    log.verbose('Main', ...params)
  },

  silly(...params: unknown[]) {
    log.silly('Main', ...params)
  }
}

export default logger
