import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const cli = fileURLToPath(new URL('../bin/gilbert.mjs', import.meta.url))
const source = fileURLToPath(new URL('../skills/grill-me/', import.meta.url))
const license = readFileSync(new URL('../LICENSE', import.meta.url))

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'gilbert test-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }))
  const home = join(root, 'user')
  const repo = join(root, 'project')
  const cwd = join(repo, 'nested')
  const custom = join(home, 'custom')
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: custom }
  delete env.GIT_DIR
  delete env.GIT_WORK_TREE
  mkdirSync(home)
  mkdirSync(cwd, { recursive: true })
  execFileSync('git', ['init', '-q'], { cwd: repo, env })
  const invoke = (...args) => run(process.execPath, [cli, ...args], { cwd, env })
  // Exercise the actual readline prompt in a subprocess with disposable home and project roots.
  const interactive = (answer, args = [], setup = '') => {
    const script = `
      delete process.env.CI
      process.env.TERM = 'dumb'
      process.stdin.isTTY = process.stdout.isTTY = true
      ${setup}
    `
    const preload = 'data:text/javascript,' + encodeURIComponent(script)
    return execFileSync(process.execPath, ['--import', preload, cli, ...args],
      { cwd, env, input: answer + '\r', encoding: 'utf8', stdio: 'pipe', timeout: 10000 })
  }
  return {
    invoke, interactive, repo, home, env,
    project: join(repo, '.codex', 'skills', 'grill-me'),
    global: join(custom, 'skills', 'grill-me')
  }
}

test('named installs and shortcuts select the same tool in both scopes', async t => {
  const f = fixture(t)
  const preview = await f.invoke('install', 'grill-me', '--dry-run')
  assert.match(preview.stdout, /Previewing grill-me for Codex  \/  This project/)
  assert.doesNotMatch(preview.stdout, /Installing|Try this/)
  assert.equal(existsSync(join(f.repo, '.codex')), false)
  assert.match((await f.invoke('install', 'grill-me')).stdout, /Installed  grill-me[\s\S]*\$grill-me Where/)
  assert.match((await f.invoke()).stdout, /Already installed/)
  const global = await f.invoke('install', 'grill-me', '--global')
  assert.match(global.stdout, /Installing grill-me for Codex  \/  Every project/)
  assert.match((await f.invoke('-g', '--skill=grill-me')).stdout, /Already installed/)
})

test('nested shared skills block duplicate commands in both scopes', async t => {
  const f = fixture(t)
  const shared = join(f.repo, 'nested', '.agents')
  const file = originalSkill(join(shared, 'skills', 'grill-me'))
  for (const scope of ['--project', '--global']) {
    await assert.rejects(f.invoke(scope), /duplicate commands/)
    assert.match((await f.invoke(scope, '--dry-run')).stdout, /nested[\\/]\.agents/)
  }
  f.env.CODEX_HOME = shared
  await assert.rejects(f.invoke('--global', '--alongside'), /separate CODEX_HOME/)
  f.env.CODEX_HOME = join(shared, 'skills', 'grill-me', 'profile')
  await assert.rejects(f.invoke('--global'), /separate CODEX_HOME/)
  assert.equal(existsSync(f.env.CODEX_HOME), false)
  assert.match(readFileSync(file, 'utf8'), /Original/)
  assert.deepEqual(readdirSync(join(shared, 'skills')), ['grill-me'])
  assert.equal(existsSync(join(f.repo, '.codex')), false)
  assert.deepEqual(readdirSync(f.home), [])
})

test('a project install cannot silently write to a coincident global home', async t => {
  const f = fixture(t)
  f.env.CODEX_HOME = join(f.repo, '.codex')
  await assert.rejects(f.invoke('--project'), /Use --global/)
  assert.equal(existsSync(join(f.repo, '.codex')), false)
  assert.match((await f.invoke('--global')).stdout, /Installed/)
})

test('an incomplete or unknown command never falls back to installing grill-me', async t => {
  const f = fixture(t)
  assert.match((await f.invoke('install', '--help')).stdout, /gilbert install grill-me/)
  for (const args of [
    ['install'], ['grill-me'], ['remove', 'grill-me'], ['install', 'unknown', '--global'],
    ['install', 'grill-me', 'extra'], ['install', 'grill-me', '--skill=other'],
    ['install', 'grill-me', '--agent=other'], ['install', '--all']
  ]) {
    await assert.rejects(f.invoke(...args), /Gilbert:/)
  }
  assert.equal(existsSync(join(f.repo, '.codex')), false)
  assert.deepEqual(readdirSync(f.home), [])
})

test('nested invocation installs a complete skill once at the repo root', async t => {
  const f = fixture(t)
  const results = await Promise.all([f.invoke(), f.invoke('--agent', 'codex')])
  const output = results.map(result => result.stdout).join('\n')
  assert.match(output, /Installed/)
  assert.match(output, /Already installed/)
  assert.doesNotMatch(output, /\x1b/)
  for (const file of ['SKILL.md', 'agents/openai.yaml', 'references/recovery.md', 'scripts/checkpoint.mjs']) {
    assert.deepEqual(readFileSync(join(f.project, file)), readFileSync(join(source, file)))
  }
  assert.deepEqual(readFileSync(join(f.project, 'LICENSE')), license)
  assert.deepEqual(readdirSync(join(f.repo, '.codex')), ['skills'])
  assert.equal(existsSync(f.global), false)
})

test('global honors CODEX_HOME and its default, with no project writes', async t => {
  const f = fixture(t)
  await f.invoke('--global', '--skill', 'grill-me')
  assert.ok(existsSync(join(f.global, 'SKILL.md')))
  assert.deepEqual(readFileSync(join(f.global, 'LICENSE')), license)
  delete f.env.CODEX_HOME
  await f.invoke('-g')
  assert.ok(existsSync(join(f.home, '.codex', 'skills', 'grill-me', 'SKILL.md')))
  assert.equal(existsSync(join(f.repo, '.codex')), false)
})

test('preserve existing installs with missing or modified notices', async t => {
  const f = fixture(t)
  await f.invoke()
  const notice = join(f.project, 'LICENSE')
  rmSync(notice)
  await assert.rejects(f.invoke(), /different grill-me/)
  assert.equal(existsSync(notice), false)
  writeFileSync(notice, 'local notice')
  await assert.rejects(f.invoke(), /different grill-me/)
  assert.equal(readFileSync(notice, 'utf8'), 'local notice')
})

test('warn about a second command in either installation order', async t => {
  const f = fixture(t)
  await f.invoke('--project')
  assert.match((await f.invoke('-g')).stdout, /other scope/)
  assert.match((await f.invoke()).stdout, /other scope/)
})

test('dry runs, help and rejected requests leave both scopes alone', async t => {
  const f = fixture(t)
  assert.match((await f.invoke('--dry-run')).stdout, /Ready to install/)
  assert.match((await f.invoke('--help')).stdout, /--global/)
  await assert.rejects(f.invoke('--agent', 'claude-code'), /requires the OpenAI Codex/)
  await assert.rejects(f.invoke('-g', '-a', 'antigravity', '--agent=codex'), /requires the OpenAI Codex/)
  await assert.rejects(f.invoke('--skill', 'unknown'), /Available skill/)
  await assert.rejects(f.invoke('--globla'))
  await assert.rejects(f.invoke('--project', '--global'), /Choose one scope/)
  assert.equal(existsSync(join(f.repo, '.codex')), false)
  assert.deepEqual(readdirSync(f.home), [])
})

test('refuse to replace local changes or follow a linked skill directory', async t => {
  const f = fixture(t)
  await f.invoke()
  const file = join(f.project, 'SKILL.md')
  writeFileSync(file, 'my edits')
  await assert.rejects(f.invoke(), /different grill-me/)
  assert.equal(readFileSync(file, 'utf8'), 'my edits')
  symlinkSync(f.repo, f.env.CODEX_HOME, process.platform === 'win32' ? 'junction' : 'dir')
  await assert.rejects(f.invoke('-g'), /file or link/)
  assert.equal(existsSync(join(f.repo, 'skills')), false)
})

test('a shared skill with the same name stops installation before writing', async t => {
  const f = fixture(t)
  mkdirSync(join(f.repo, '.agents', 'skills', 'grill-me'), { recursive: true })
  await assert.rejects(f.invoke(), /duplicate commands/)
  assert.equal(existsSync(join(f.repo, '.codex')), false)
})

function originalSkill(directory) {
  mkdirSync(directory, { recursive: true })
  const file = join(directory, 'SKILL.md')
  writeFileSync(file, '---\nname: grill-me\n---\nOriginal')
  writeFileSync(join(directory, 'notes'), 'keep my edits')
  return file
}

test('switch needs explicit consent, preserves the entire folder and prints the backup', async t => {
  const f = fixture(t)
  const original = originalSkill(f.project)
  assert.match((await f.invoke('--dry-run')).stdout, /Preview only/)
  assert.match(f.interactive(''), /Cancelled/)
  assert.deepEqual(readdirSync(join(f.repo, '.codex')), ['skills'])
  const output = f.interactive('1', ['install', 'grill-me'])
  const backup = output.match(/Original saved  ([^\r\n]+)/)[1]
  assert.match(readFileSync(join(backup, 'SKILL.md'), 'utf8'), /Original/)
  assert.equal(readFileSync(join(backup, 'notes'), 'utf8'), 'keep my edits')
  execFileSync('git', ['check-ignore', '-q', '--', join(backup, 'notes')], { cwd: f.repo, env: f.env })
  assert.deepEqual(readFileSync(original), readFileSync(join(source, 'SKILL.md')))
  assert.match((await f.invoke()).stdout, /Already installed/)
})

test('a shared skill stays put and the alternate name works throughout the install', async t => {
  const f = fixture(t)
  const shared = originalSkill(join(f.repo, '.agents', 'skills', 'grill-me'))
  const output = f.interactive('1')
  assert.doesNotMatch(output, /Back up and switch/)
  assert.match(output, /\$gilbert-grill-me Where/)
  const alias = join(f.repo, '.codex', 'skills', 'gilbert-grill-me')
  assert.match(readFileSync(join(alias, 'SKILL.md'), 'utf8'), /^name: gilbert-grill-me$/m)
  assert.match(readFileSync(join(alias, 'agents/openai.yaml'), 'utf8'), /Gilbert Grill Me/)
  assert.equal(existsSync(f.project), false)
  assert.match(readFileSync(shared, 'utf8'), /Original/)
  assert.match((await f.invoke('--alongside')).stdout, /Already installed/)
  assert.match((await f.invoke()).stdout, /Already installed  gilbert-grill-me/)
  writeFileSync(join(alias, 'SKILL.md'), 'mine')
  await assert.rejects(f.invoke('--alongside'), /already taken/)
  await assert.rejects(f.invoke(), /Both commands are taken/)
  assert.equal(readFileSync(join(alias, 'SKILL.md'), 'utf8'), 'mine')
})

test('the second option preserves a direct skill and installs the alias', t => {
  const f = fixture(t)
  const file = originalSkill(f.project)
  assert.match(f.interactive('2'), /\$gilbert-grill-me Where/)
  assert.match(readFileSync(file, 'utf8'), /Original/)
  assert.deepEqual(readdirSync(join(f.repo, '.codex')), ['skills'])
})

test('an occupied alias hides only the side-by-side option', t => {
  const f = fixture(t)
  const original = originalSkill(f.project)
  const alias = originalSkill(join(f.repo, '.codex', 'skills', 'gilbert-grill-me'))
  const output = f.interactive('2\r')
  assert.match(output, /Back up and switch/)
  assert.doesNotMatch(output, /Keep the original and add/)
  assert.match(output, /Cancelled/)
  for (const file of [original, alias]) assert.match(readFileSync(file, 'utf8'), /Original/)
})

test('a project command cannot switch a global skill or follow a linked skill', async t => {
  const f = fixture(t)
  const original = originalSkill(f.global)
  const preview = await f.invoke('--dry-run')
  assert.match(preview.stdout, /install grill-me --global --dry-run/)
  assert.match(preview.stdout, /--alongside/)
  assert.equal(existsSync(join(f.repo, '.codex')), false)
  mkdirSync(join(f.repo, '.codex', 'skills'), { recursive: true })
  symlinkSync(f.global, f.project, process.platform === 'win32' ? 'junction' : 'dir')
  assert.doesNotMatch(f.interactive('1'), /Back up and switch/)
  assert.match(readFileSync(original, 'utf8'), /Original/)
  assert.ok(existsSync(join(f.repo, '.codex', 'skills', 'gilbert-grill-me', 'SKILL.md')))
})

test('unsupported clients get an actionable command without writes or a misleading banner', async t => {
  const f = fixture(t)
  await assert.rejects(f.invoke('install', 'grill-me', '--agent', 'abacus', '--global', '--dry-run'), e => {
    assert.match(e.stderr, /abacus/)
    assert.match(e.stderr, /npx github:prince-sernine\/Gilbert install grill-me --global --agent codex --dry-run/)
    assert.equal(e.stdout, '')
    return true
  })
  assert.deepEqual(readdirSync(f.home), [])
  assert.equal(existsSync(join(f.repo, '.codex')), false)
})

test('an edit while the switch prompt is open cancels the switch', t => {
  const f = fixture(t)
  const file = originalSkill(f.project)
  const editOnPrompt = `
    const fs = await import('node:fs')
    const log = console.log
    console.log = (...args) => {
      if (String(args[0]).includes('Back up and switch')) {
        fs.appendFileSync(${JSON.stringify(file)}, ' updated while waiting')
      }
      log(...args)
    }
  `
  assert.throws(() => f.interactive('1', [], editOnPrompt), /changed while you were deciding/)
  assert.match(readFileSync(file, 'utf8'), /updated while waiting/)
  assert.deepEqual(readdirSync(join(f.repo, '.codex')), ['skills'])
})

test('failed placement restores the previous copy without losing edits', t => {
  const f = fixture(t)
  const original = originalSkill(f.global)
  // Fail the second rename only, after the original is safely out of discovery.
  const failPlacement = `
    const fs = (await import('node:fs/promises')).default
    const rename = fs.rename
    let count = 0
    fs.rename = (...args) => {
      if (++count === 2) throw new Error('simulated failure')
      return rename(...args)
    }
    ;(await import('node:module')).syncBuiltinESMExports()
  `
  assert.throws(() => f.interactive('1', ['--global'], failPlacement), /Restored the original/)
  assert.match(readFileSync(original, 'utf8'), /Original/)
  assert.equal(readFileSync(join(f.global, 'notes'), 'utf8'), 'keep my edits')
})
