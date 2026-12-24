import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { createDemoMiddleware } from './server/demo.js'

function localAgentDemo():Plugin {
  return {
    name:'weavefe-local-agent-demo',
    configureServer(server){
      const demo=createDemoMiddleware()
      server.middlewares.use(demo.handler)
      server.httpServer?.once('close',demo.close)
    },
    configurePreviewServer(server){
      const demo=createDemoMiddleware()
      server.middlewares.use(demo.handler)
      server.httpServer.once('close',demo.close)
    },
  }
}
export default defineConfig({plugins:[vue(),localAgentDemo()],server:{host:'127.0.0.1'},preview:{host:'127.0.0.1'}})
