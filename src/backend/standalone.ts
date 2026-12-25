#!/usr/bin/env bun
// Standalone dev-team-dashboard server (bun src/backend/standalone.ts) — a
// neutral HTTP server not tied to any single `.dev-team-agent/` workspace.
// Binds 127.0.0.1 only; MVP does not expose to the network.

import http from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApiHandler } from './devTeamApi.js'
import { createMcpHttpHandler } from '../../mcp/http.js'
import { createRegistryContext, seedDefault, list } from './registry.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const distDir = path.resolve(__dirname, '..', '..', 'dist')

const HOST = process.env.DEV_TEAM_DASHBOARD_HOST || '127.0.0.1'
const PORT = Number(process.env.DEV_TEAM_DASHBOARD_PORT || process.env.PORT || 5174)

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
}

function contentType(filePath: string): string {
  return CONTENT_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream'
}

// Resolve a request pathname to a file inside distDir, blocking traversal.
function resolveStatic(pathname: string): string | null {
  const clean = decodeURIComponent(pathname.split('?')[0])
  const rel = clean === '/' ? 'index.html' : clean.replace(/^\/+/, '')
  const target = path.resolve(distDir, rel)
  if (target !== distDir && !target.startsWith(distDir + path.sep)) return null
  return target
}

async function serveStatic(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url || '/', 'http://localhost')
  let target = resolveStatic(url.pathname)

  // SPA fallback: unknown non-asset path → index.html (so client routing works).
  if (target) {
    try {
      const stat = await fsp.stat(target)
      if (stat.isDirectory()) target = path.join(target, 'index.html')
    } catch {
      target = path.join(distDir, 'index.html')
    }
  } else {
    target = path.join(distDir, 'index.html')
  }

  try {
    const data = await fsp.readFile(target)
    res.statusCode = 200
    res.setHeader('Content-Type', contentType(target))
    res.end(data)
  } catch {
    res.statusCode = 404
    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    res.end('Not found. Did you run `bun run build` to produce dist/?')
  }
}

function main(): void {
  // Seed default project from DEV_TEAM_ROOT when the registry is empty.
  if (process.env.DEV_TEAM_ROOT) {
    try {
      const seeded = seedDefault(path.resolve(process.env.DEV_TEAM_ROOT))
      if (seeded) {
        console.log(`[dev-team-dashboard] seeded default project from DEV_TEAM_ROOT → ${seeded.path}`)
      }
    } catch (err: any) {
      console.warn(`[dev-team-dashboard] could not seed DEV_TEAM_ROOT: ${err.message || err}`)
    }
  }

  const ctx = createRegistryContext({
    defaultRoot: process.env.DEV_TEAM_ROOT ? path.resolve(process.env.DEV_TEAM_ROOT) : null,
  })
  const apiHandler = createApiHandler(ctx)
  const mcpHandler = createMcpHttpHandler()

  const server = http.createServer(async (req, res) => {
    try {
      const handled = await apiHandler(req, res)
      if (handled) return
      if (await mcpHandler(req, res)) return
      await serveStatic(req, res)
    } catch (err: any) {
      res.statusCode = 500
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ error: String(err && err.message ? err.message : err) }))
    }
  })

  server.listen(PORT, HOST, () => {
    // Cho `SelfMcpServer` (`mcp/business/`) biết base URL gọi ngược vào chính server này
    // (route MCP orchestrator) — spawn con kế thừa qua `buildChildEnv` (spread
    // `process.env`) sẵn có, không cần plumbing thêm. Luôn `127.0.0.1`, KHÔNG
    // dùng `HOST` cấu hình được: child process gọi ngược luôn nằm trên cùng máy
    // bất kể server bind ra interface nào cho client bên ngoài (vd `0.0.0.0`
    // không phải một địa chỉ đích hợp lệ để tự kết nối) — cùng cách `devTeamApi.ts`
    // (transport Vite dev) đã xử lý cho cùng nhu cầu.
    process.env.DEV_TEAM_SELF_BASE_URL = `http://127.0.0.1:${PORT}`
    const { projects } = list()
    if (!fs.existsSync(distDir)) {
      console.warn(`[dev-team-dashboard] dist/ not found — run \`bun run build\` first (${distDir})`)
    }
    console.log(`\n  dev-team-dashboard (standalone) → http://${HOST}:${PORT}`)
    console.log(`  registry: ${projects.length} project(s)`)
    console.log('  add projects via the UI sidebar or the MCP `add_project` tool.\n')
  })
}

main()
