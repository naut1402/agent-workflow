import { afterAll, describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dir, '..', '..')
const SCRIPT = path.join(ROOT, '.github/scripts/sync-line.sh')

/**
 * Test chạy trên repo git thật trong tmp: logic ở đây là logic git, mock lại thì
 * không còn kiểm được gì.
 */

const tmpDirs: string[] = []

afterAll(() => {
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true })
})

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} → ${r.status}\n${r.stderr}`)
  return r.stdout.trim()
}

function commit(cwd: string, file: string, body: string, msg: string): void {
  fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true })
  fs.writeFileSync(path.join(cwd, file), body, 'utf8')
  git(cwd, 'add', file)
  git(cwd, 'commit', '-m', msg)
}

/**
 * Dựng bare origin + một clone làm việc: `main` và hai dòng version
 * `dev/1.1.3/main`, `dev/1.1.4/main`. `main` có một commit mà hai dòng version chưa có ⇒ có việc để sync.
 */
function setupLines(): { work: string; origin: string } {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dtd-sync-line-'))
  tmpDirs.push(base)
  const origin = path.join(base, 'origin.git')
  const work = path.join(base, 'work')

  git(base, 'init', '--bare', '--initial-branch=main', origin)
  git(base, 'clone', origin, work)
  git(work, 'config', 'user.email', 'ci@example.com')
  git(work, 'config', 'user.name', 'CI')

  commit(work, 'tests/a.test.ts', '// a\n', 'test: thêm a')
  git(work, 'push', 'origin', 'HEAD:refs/heads/main')

  for (const v of ['1.1.3', '1.1.4']) {
    git(work, 'push', 'origin', 'HEAD:refs/heads/dev/' + v + '/main')
  }

  // Commit mới CHỈ ở main → hai dòng version cần sync.
  git(work, 'checkout', '-B', 'main', 'origin/main')
  commit(work, 'tests/b.test.ts', '// b\n', 'test: thêm b')
  git(work, 'push', 'origin', 'HEAD:refs/heads/main')
  git(work, 'fetch', 'origin')

  return { work, origin }
}

function runSync(work: string, env: Record<string, string>): { code: number; summary: string; out: string } {
  const summaryFile = path.join(work, '..', `summary-${Math.random().toString(36).slice(2)}.md`)
  const r = spawnSync('bash', [SCRIPT], {
    cwd: work,
    encoding: 'utf8',
    env: {
      ...process.env,
      GITHUB_REPOSITORY: 'owner/repo',
      GITHUB_STEP_SUMMARY: summaryFile,
      ...env,
    },
  })
  return {
    code: r.status ?? 1,
    summary: fs.existsSync(summaryFile) ? fs.readFileSync(summaryFile, 'utf8') : '',
    out: `${r.stdout}\n${r.stderr}`,
  }
}

describe('sync-line.sh', () => {
  test('SRC_REF không nằm trong danh sách target (không tự merge vào chính nó)', () => {
    const { work } = setupLines()
    const r = runSync(work, { SRC_REF: 'main', TARGET_NS: 'dev', EXTRA_FILE: '' })

    expect(r.code).toBe(0)
    // Bảng summary có một dòng cho mỗi target. `main` là SRC_REF nên không
    // được xuất hiện như một target.
    const targetRows = r.summary.split('\n').filter((l) => /^\| `dev\//.test(l))
    expect(targetRows.length).toBe(2)
    expect(targetRows.some((l) => l.startsWith('| `main`'))).toBe(false)
    expect(r.out).toContain('dev/1.1.3/main')
    expect(r.out).toContain('dev/1.1.4/main')
  })

  test('merge sạch thì push — hai dòng version nhận được commit của main', () => {
    const { work, origin } = setupLines()
    expect(runSync(work, { SRC_REF: 'main', TARGET_NS: 'dev', EXTRA_FILE: '' }).code).toBe(0)

    for (const v of ['1.1.3', '1.1.4']) {
      const files = git(origin, 'ls-tree', '-r', '--name-only', `refs/heads/dev/${v}/main`)
      expect(files).toContain('tests/b.test.ts')
    }
  })

  test('target đã chứa SRC_REF → skipped, không tạo merge commit rỗng', () => {
    const { work, origin } = setupLines()
    runSync(work, { SRC_REF: 'main', TARGET_NS: 'dev', EXTRA_FILE: '' })
    const before = git(origin, 'rev-parse', 'refs/heads/dev/1.1.3/main')

    git(work, 'fetch', 'origin')
    const second = runSync(work, { SRC_REF: 'main', TARGET_NS: 'dev', EXTRA_FILE: '' })

    expect(second.code).toBe(0)
    expect(second.summary).toContain('skipped')
    expect(git(origin, 'rev-parse', 'refs/heads/dev/1.1.3/main')).toBe(before)
  })

  test('TARGET_NS không có branch nào → thoát 0, ghi rõ không có target', () => {
    const { work } = setupLines()
    const r = runSync(work, { SRC_REF: 'main', TARGET_NS: 'khong-ton-tai', EXTRA_FILE: '' })

    expect(r.code).toBe(0)
    expect(r.summary).toContain('_(none)_')
  })

  test('EXTRA_FILE rỗng → không đọc auto-merge-targets.yml', () => {
    const { work } = setupLines()
    fs.mkdirSync(path.join(work, '.github'), { recursive: true })
    fs.writeFileSync(
      path.join(work, '.github/auto-merge-targets.yml'),
      'extra_targets:\n  - dev/9.9.9/main\n',
      'utf8',
    )

    const r = runSync(work, { SRC_REF: 'main', TARGET_NS: 'dev', EXTRA_FILE: '' })
    expect(r.out).not.toContain('dev/9.9.9/main')
    expect(r.summary).not.toContain('dev/9.9.9/main')
  })

  test('header summary nêu đúng cặp dòng đang sync', () => {
    const { work } = setupLines()
    const r = runSync(work, { SRC_REF: 'main', TARGET_NS: 'dev', EXTRA_FILE: '' })
    expect(r.summary).toContain('Sync main → dev/**/main')
  })
})
