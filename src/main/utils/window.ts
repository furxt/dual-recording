import { BrowserWindow, shell, NativeImage } from 'electron'
import { is, platform } from '@electron-toolkit/utils'
import { localConf } from './globalConf'
import { CONF_WINDOW_SIZE, CLOSE_WINDOW } from '@common/constants'
import { checkFfmpegHomePath } from './ffmpeg'
import { sendApp } from './send'
import { windowSizeArray } from './common'
import { logger } from './logger'
import { join } from 'path'

export const createMainWindow = async (icon: NativeImage | string): Promise<BrowserWindow> => {
  // 如果之前存在 mainWindow，则先关闭它

  let mainWindow: BrowserWindow | null = new BrowserWindow({
    show: false,
    // alwaysOnTop: true, // 窗口置顶
    autoHideMenuBar: true,
    // frame: false, // 这将隐藏默认的标题栏
    titleBarStyle: 'hidden',
    // titleBarOverlay: {
    //   color: 'rgba(0,0,0,0)',
    //   height: 35,
    //   symbolColor: 'white'
    // },
    resizable: false, // 禁止调整大小
    // skipTaskbar: true, // 禁止在任务栏中显示
    ...(platform.isWindows || platform.isLinux ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      webSecurity: false,
      allowRunningInsecureContent: false
    }
  })
  // 设置默认窗口大小
  if (!localConf.get(CONF_WINDOW_SIZE)) {
    localConf.set(CONF_WINDOW_SIZE, windowSizeArray[0])
  }
  const { windowHeight, windowWidth } = localConf.get(CONF_WINDOW_SIZE) as WindowSizeInfo
  mainWindow.setContentSize(windowWidth, windowHeight)
  mainWindow.center()

  // 检查 ffmpegHomePath
  await checkFfmpegHomePath()

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // 仅打包后启用白屏排查日志，开发环境完全不介入
  if (!is.dev) {
    const webContents = mainWindow.webContents
    const preloadPath = join(__dirname, '../preload/index.js')
    const rendererPath = join(__dirname, '../renderer/index.html')
    logger.info('主窗口初始化', { preloadPath, rendererPath })

    webContents.on(
      'did-fail-load',
      (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
        logger.error(
          `[页面加载失败] errorCode=${errorCode} errorDescription=${errorDescription} url=${validatedURL} isMainFrame=${isMainFrame}`
        )
      }
    )

    webContents.on('preload-error', (_event, failedPath, error) => {
      logger.error(`[preload 加载失败] ${failedPath}`, error)
    })

    webContents.on('render-process-gone', (_event, details) => {
      logger.error(`[渲染进程异常退出] reason=${details.reason} exitCode=${details.exitCode}`)
    })

    webContents.on('console-message', (_event, level, message, line, sourceId) => {
      if (level < 2) return
      // electron-vite bytecodePlugin 生成的 preload loader 使用 vm 模块触发的已知弃用警告，忽略即可
      if (message.includes('The vm module of Node.js is deprecated in the renderer process')) return
      const levelName = level === 3 ? 'error' : 'warning'
      const text = `[渲染进程控制台 ${levelName}] ${message} (${sourceId}:${line})`
      if (level === 3) {
        logger.error(text)
      } else {
        logger.warn(text)
      }
    })

    webContents.on('did-finish-load', () => {
      logger.info(`[页面加载完成] ${webContents.getURL()}`)
      setTimeout(async () => {
        if (!mainWindow || mainWindow.isDestroyed()) return
        try {
          const state = await webContents.executeJavaScript(`({
            title: document.title,
            appChildren: document.getElementById('app')?.childElementCount ?? -1,
            bodyTextLength: (document.body?.innerText ?? '').length
          })`)
          logger.info('[渲染页面状态]', state)
        } catch (error) {
          logger.error('[检查渲染页面状态失败]', error)
        }
      }, 1500)
    })
  }

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  // 等待页面加载完成后发送请求
  mainWindow.webContents.on('did-finish-load', async () => {})

  // 监听窗口关闭事件
  mainWindow.on('close', (event) => {
    event.preventDefault()
    showWindow(mainWindow!)
    sendApp(mainWindow!, CLOSE_WINDOW)
  })

  // 窗口关闭后释放引用
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  return mainWindow
}

export const showWindow = (window?: BrowserWindow): void => {
  if (window) {
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
  }
}

export default { createMainWindow, showWindow }
