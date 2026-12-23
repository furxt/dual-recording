import { existsSync } from 'fs'
import { resolve } from 'path'
import { bytecodePlugin, defineConfig, externalizeDepsPlugin } from 'electron-vite'
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers'
import type { ComponentResolverObject } from 'unplugin-vue-components/types'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import AutoImport from 'unplugin-auto-import/vite'
import Components from 'unplugin-vue-components/vite'
import vueDevTools from 'vite-plugin-vue-devtools'
import htmlMinifier from 'vite-plugin-html-minifier'

const elementPlusDirectiveDirs: Record<string, string> = {
  ElLoadingDirective: 'loading',
  ElPopoverDirective: 'popover',
  ElInfiniteScroll: 'infinite-scroll'
}

// 部分子组件没有独立入口，实际定义在父组件目录下
const elementPlusComponentDirs: Record<string, string> = {
  ElFormItem: 'form',
  ElOption: 'select',
  ElOptionGroup: 'select'
}

const toKebabCase = (name: string): string =>
  name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()

const getElementPlusComponentDir = (name: string): string | undefined => {
  const dir = elementPlusComponentDirs[name] ?? toKebabCase(name.replace(/^El/, ''))
  const entry = resolve('node_modules/element-plus/es/components', dir, 'index.mjs')
  return existsSync(entry) ? dir : undefined
}

// ElementPlusResolver 默认从 element-plus/es 入口导入，打包时会把未使用的组件一起带进来
// 这里改成按组件真实路径导入，同时保留原有的按需样式注入
const elementPlusOnDemandResolver = (): ComponentResolverObject[] => {
  const resolvers = ElementPlusResolver({ importStyle: 'sass' }) as ComponentResolverObject[]
  return resolvers.map((resolver) => ({
    ...resolver,
    async resolve(name: string) {
      const result = await resolver.resolve(name)
      if (!result || typeof result === 'string' || result.from !== 'element-plus/es') {
        return result
      }
      const dir =
        resolver.type === 'directive'
          ? elementPlusDirectiveDirs[name]
          : getElementPlusComponentDir(name)
      if (!dir) return result
      return { ...result, from: `element-plus/es/components/${dir}/index` }
    }
  }))
}

export default defineConfig(({ mode }) => {
  console.log('mode', mode)
  return {
    main: {
      plugins: [externalizeDepsPlugin()],
      define: {
        __APP_ENV__: JSON.stringify(mode)
      },
      esbuild: {
        drop: mode !== 'development' ? ['console', 'debugger'] : [] // 在生产环境中移除 console debugger
      },
      build: {
        rollupOptions: {
          output: {
            exports: 'named' // 解决警告
          }
        }
      },
      resolve: {
        alias: {
          '@main': resolve('src/main'),
          '@common': resolve('src/common')
        }
      }
    },
    preload: {
      plugins: [externalizeDepsPlugin(), mode === 'development' ? undefined : bytecodePlugin()]
    },
    renderer: {
      resolve: {
        alias: {
          '@renderer': resolve('src/renderer/src'),
          '@common': resolve('src/common')
        }
      },
      define: {
        // 项目只使用 <script setup> / Composition API，关闭 Options API 等用不到的运行时特性以减小体积
        __VUE_OPTIONS_API__: false,
        __VUE_PROD_DEVTOOLS__: false,
        __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false
      },
      css: {
        preprocessorOptions: {
          scss: {
            additionalData: `@use "@renderer/styles/element/variables.scss" as *;`
          }
        }
      },
      plugins: [
        vue(),
        vueDevTools(),
        AutoImport({
          imports: ['vue', 'pinia'],
          resolvers: elementPlusOnDemandResolver()
        }),
        Components({
          resolvers: elementPlusOnDemandResolver()
        }),
        tailwindcss(),
        htmlMinifier({ minify: mode !== 'development' })
      ],
      esbuild: {
        drop: mode !== 'development' ? ['console', 'debugger'] : [] // 在生产环境中移除 console debugger
      },
      build: {
        rollupOptions: {
          output: {
            chunkFileNames: 'assets/js/[name]-[hash].js',
            // 自定义输出目录和文件名
            entryFileNames: 'assets/js/[name]-[hash].js',
            assetFileNames: 'assets/[ext]/[name]-[hash].[ext]',
            manualChunks(id) {
              // 框架层与 UI 库依赖分开，避免 Vue 运行时被并进 element-plus 分片
              if (
                id.includes('/node_modules/@vue/') ||
                id.includes('/node_modules/vue/') ||
                id.includes('/node_modules/pinia/') ||
                id.includes('/node_modules/@vueuse/')
              ) {
                return 'vendor-vue'
              }
              if (
                id.includes('/node_modules/element-plus/') ||
                id.includes('/node_modules/@element-plus/')
              ) {
                return 'vendor-element-plus'
              }
              if (id.includes('/node_modules/@icon-park/')) return 'icon-park'
              if (
                id.includes('/node_modules/@ctrl/tinycolor/') ||
                id.includes('/node_modules/lodash') ||
                id.includes('/node_modules/async-validator/') ||
                id.includes('/node_modules/@sxzz/popperjs-es/') ||
                id.includes('/node_modules/@floating-ui/')
              ) {
                return 'vendor-utils'
              }
              return null
            }
          }
        }
      }
    }
  }
})
