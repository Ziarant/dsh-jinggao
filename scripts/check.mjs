import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const runtime = ['index.js', 'client.js', ...readdirSync(join(root, 'lib')).filter((name) => name.endsWith('.js')).map((name) => `lib/${name}`)]

for (const relative of runtime) {
  execFileSync(process.execPath, ['--check', join(root, relative)], { stdio: 'inherit' })
}

for (const relative of ['package.json', 'locale/zh.json', 'locale/en.json']) {
  JSON.parse(readFileSync(join(root, relative), 'utf8').replace(/^\uFEFF/, ''))
}

const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
for (const required of ['index.js', 'client.js', 'cordis.patch.yml', 'icon.svg', 'locale/zh.json', 'locale/en.json']) {
  if (!existsSync(join(root, required))) throw new Error(`missing required file: ${required}`)
}
if (statSync(join(root, 'icon.svg')).size > 256 * 1024) throw new Error('icon exceeds 256 KiB')
if (!manifest.dsh?.bundle?.patch || !manifest.dsh?.client) throw new Error('missing dsh bundle/client declarations')
if (!manifest.exports?.['./icon'] || !manifest.exports?.['./locale/*.json']) throw new Error('missing display exports')

const icon = readFileSync(join(root, 'icon.svg'), 'utf8')
if (!/<svg\b[^>]*viewBox="0 0 36 36"/.test(icon) || /<script\b|<style\b|<foreignObject\b/.test(icon)) {
  throw new Error('icon.svg must be a self-contained 36x36 SVG without scripts/styles/foreignObject')
}

console.log(`check ok: ${runtime.length} runtime files, manifest + locales + icon valid`)
