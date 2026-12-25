import { defineConfig } from 'vite'
// Keep server runtime settings and credentials entirely outside the client build.
export default defineConfig({ envDir: false })
