import { describe, expect, test } from 'bun:test'
import fs from 'node:fs'
import path from 'node:path'
import yaml from 'js-yaml'

const ROOT = path.resolve(import.meta.dir, '..', '..', '..', '..', '..')
const PROFILE = path.join(ROOT, 'docs/template/pipeline/daily-web-digest.yaml')
const AGENTS = path.join(ROOT, 'docs/template/custom-agents')

interface Step {
  id: string
  export_key: string
  agent: string
  produces?: string[]
  hitl?: { mode?: string }
}

/**
 * Profile này chạy không người trông (automation theo lịch / webhook): một cổng
 * duyệt hay một agent không cài được sẽ làm lượt chạy treo mà không ai thấy.
 */
describe('profile daily-web-digest.yaml', () => {
  const doc = yaml.load(fs.readFileSync(PROFILE, 'utf8')) as { version: number; steps: Step[] }

  test('thu thập trước, dựng trang sau', () => {
    expect(doc.version).toBe(1)
    expect(doc.steps.map((s) => s.id)).toEqual(['web-collector', 'page-drafter'])
  })

  test('không bước nào có cổng duyệt', () => {
    for (const step of doc.steps) expect(step.hitl?.mode).toBe('none')
  })

  test('mỗi bước khai file đầu ra làm mốc hoàn thành, export_key không trùng', () => {
    expect(doc.steps.map((s) => s.produces?.[0])).toEqual(['digest.md', 'page.md'])
    const keys = doc.steps.map((s) => s.export_key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  test('mọi agent dashboard:<tên> có file mẫu trùng tên trong frontmatter', () => {
    for (const step of doc.steps) {
      const name = step.agent.replace(/^dashboard:/, '')
      const file = path.join(AGENTS, `${name}.md`)
      expect(fs.existsSync(file)).toBe(true)
      const front = fs.readFileSync(file, 'utf8').split('---')[1]
      expect((yaml.load(front) as { name: string }).name).toBe(name)
    }
  })

  test('agent mẫu nói rõ file đầu ra mà profile khai', () => {
    for (const step of doc.steps) {
      const name = step.agent.replace(/^dashboard:/, '')
      const body = fs.readFileSync(path.join(AGENTS, `${name}.md`), 'utf8')
      expect(body).toContain(step.produces![0])
    }
  })
})
