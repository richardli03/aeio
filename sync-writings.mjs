#!/usr/bin/env node
// Copy writings from the vault into src/content/writings and check that each
// one will render on the site. Any error means nothing is copied.
//
// Usage:  sync-writings
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))
const VAULT = join(homedir(), 'xin/50-aeio/writings')
const DEST = join(ROOT, 'src/content/writings')

// Must match parseFrontmatter in src/lib/content.js, which node cannot import
// because it depends on vite's import.meta.glob.
function parseFrontmatter(raw) {
  const match = raw.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/)
  if (!match) return null
  const meta = {}
  for (const line of match[1].split('\n')) {
    const m = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/)
    if (m) meta[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
  }
  return { meta, body: match[2] }
}

function slugify(name) {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function isRealDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s)
}

function mediaExists(url) {
  const path = join(ROOT, 'public', url)
  if (existsSync(path)) return true
  try {
    return existsSync(decodeURIComponent(path))
  } catch {
    return false
  }
}

function validate({ meta, body }) {
  const errors = []
  const warnings = []
  if (!meta.title) errors.push('missing title')
  if (!meta.date) errors.push('missing date')
  else if (!isRealDate(meta.date)) errors.push(`bad date "${meta.date}", need YYYY-MM-DD`)
  if (!body.trim()) warnings.push('empty body')

  const prose = body.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '')
  if (/!\[\[/.test(prose)) errors.push('obsidian embed ![[...]] will not render, use ![caption](/media/name)')
  if (/(^|[^!])\[\[/.test(prose)) warnings.push('obsidian link [[...]] will show as plain text')

  const urls = [
    ...[...prose.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)/g)].map((m) => m[1]),
    ...[...prose.matchAll(/(?:\]\(\s*<?|(?:src|href)=["'])(\/media\/[^)\s>"']+)/g)].map((m) => m[1]),
    ...(meta.audio ? [meta.audio] : []),
  ]
  for (const url of new Set(urls)) {
    if (/^(https?:|data:)/.test(url)) continue
    if (!url.startsWith('/media/')) errors.push(`"${url}" must be /media/<name>`)
    else if (!mediaExists(url)) errors.push(`"${url}" not found in public/media`)
  }
  return { errors, warnings }
}

const markdownIn = (dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.md') && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort()

if (!existsSync(VAULT)) {
  console.error(`✗ no such folder: ${VAULT}`)
  process.exit(1)
}
const sources = markdownIn(VAULT)
if (sources.length === 0) {
  console.error(`✗ no .md files in ${VAULT}`)
  process.exit(1)
}

const published = markdownIn(DEST)
const publishedByTitle = new Map(
  published.map((name) => [parseFrontmatter(readFileSync(join(DEST, name), 'utf8'))?.meta.title, name]),
)

const plan = new Map() // destination filename -> { source, raw }
let failed = false

for (const source of sources) {
  const raw = readFileSync(join(VAULT, source), 'utf8')
  const parsed = parseFrontmatter(raw)
  const { errors, warnings } = parsed
    ? validate(parsed)
    : { errors: ['no frontmatter, file must start with a --- block'], warnings: [] }

  const slug = slugify(source.replace(/\.md$/, ''))
  let target = `${slug}.md`
  // A piece already published under another filename keeps it, so its URL survives.
  if (!published.includes(target)) target = publishedByTitle.get(parsed?.meta.title || null) ?? target

  if (!slug) errors.push('filename has no letters or numbers to make a url from')
  else if (plan.has(target)) errors.push(`same url as "${plan.get(target).source}"`)
  else plan.set(target, { source, raw })

  for (const w of warnings) console.warn(`! ${source}: ${w}`)
  for (const e of errors) console.error(`✗ ${source}: ${e}`)
  if (errors.length) failed = true
}

if (failed) {
  console.error('\n✗ nothing copied. fix the errors above and run again.')
  process.exit(1)
}

for (const [target, { source, raw }] of plan) {
  const path = join(DEST, target)
  const isNew = !existsSync(path)
  const changed = isNew || readFileSync(path, 'utf8') !== raw
  if (changed) writeFileSync(path, raw)
  const state = isNew ? 'new' : changed ? 'updated' : 'unchanged'
  console.log(`• ${state.padEnd(9)} ${source}  ->  /writings/${target.replace(/\.md$/, '')}`)
}
for (const name of published) {
  if (!plan.has(name)) console.warn(`! ${name} is on the site but not in the vault (left alone)`)
}

const build = spawnSync('npm', ['run', 'build'], { cwd: ROOT, encoding: 'utf8' })
if (build.status !== 0) {
  console.error(build.error?.message ?? build.stdout + build.stderr)
  console.error('✗ files copied, but the site build failed. do not deploy yet.')
  process.exit(1)
}
console.log('\n✓ synced, site builds. publish with: depaeio')
