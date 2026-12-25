import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { APP_VERSION } from '../../../../src/frontend/lib/appVersion'
import { APP_VERSION as BACKEND_APP_VERSION } from '@/backend/configs/appVersion'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))

describe('APP_VERSION', () => {
  it('matches package.json version (injected via vitest define)', () => {
    expect(APP_VERSION).toBe(pkg.version)
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+/)
  })

  // Hai đường lấy khác nhau: `__APP_VERSION__` do Vite bơm, backend import thẳng `package.json`.
  it('TC-G10: backend và giao diện cùng báo version của package.json', () => {
    expect(BACKEND_APP_VERSION).toBe(pkg.version)
    expect(BACKEND_APP_VERSION).toBe(APP_VERSION)
  })
})
