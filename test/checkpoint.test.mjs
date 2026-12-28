import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { linkSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const helper = fileURLToPath(new URL('../skills/grill-me/scripts/checkpoint.mjs', import.meta.url))

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'gilbert resume-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
  const workspace = join(root, 'workspace')
  const other = join(root, 'other')
  const cache = join(root, 'temp')
  for (const path of [workspace, other, cache]) mkdirSync(path)

  function call(args, data, cwd = workspace) {
    const result = spawnSync(process.execPath, [helper, ...args], {
      cwd, input: JSON.stringify(data), encoding: 'utf8',
      env: { ...process.env, TEMP: cache, TMP: cache, TMPDIR: cache }
    })
    if (result.error) throw result.error
    if (result.status !== 0) throw new Error(result.stderr)
    return JSON.parse(result.stdout)
  }

  const folder = join(cache, process.platform === 'win32' ? 'codex-grill-me' : 'codex-grill-me-' + process.getuid())
  return { call, folder, cache, workspace, other }
}

const first = {
  goal: 'Choose storage', summary: 'Location undecided', prompt: 'Where?',
  choices: ['Here (Recommended)', 'There'], mode: 'one'
}
const sqlite = isBuiltin('node:sqlite')

test('a second cutoff before the first picker cannot revive an older question', { skip: !sqlite }, t => {
  const { call, other, cache } = fixture(t)
  assert.equal(call(['latest']), null)
  assert.deepEqual(readdirSync(cache), [])
  const old = call(['start'], first)
  const next = call(['begin'], { goal: first.goal })
  assert.deepEqual(call(['latest']), { ...next, goal: first.goal })
  assert.equal(call(['latest'], undefined, other), null)
  assert.throws(() => call(['resume', old.id, old.rev]), /no longer current/)
  assert.throws(() => call(['ask', next.id, next.rev], { ...first, choices: [] }), /ordered/)
  const fresh = call(['resume', next.id, next.rev])
  assert.equal(fresh.pending, undefined)
  assert.equal(fresh.goal, first.goal)
  const current = call(['ask', next.id, next.rev], { ...first, prompt: 'How long?' })
  assert.throws(() => call(['resume', next.id, next.rev]), /no longer current/)
  const afterRestart = call(['resume', next.id, current.rev])
  assert.equal(afterRestart.pending.prompt, 'How long?')
  assert.deepEqual(afterRestart.pending.choices, first.choices)
  const answered = call(['answer', next.id, current.rev], { reply: 'Until Friday' })
  assert.throws(() => call(['resume', next.id, current.rev]), /no longer current/)
  const saved = call(['resume', next.id, answered.rev])
  assert.equal(saved.reply, 'Until Friday')
  assert.equal(saved.pending, undefined)
  const revised = call(['revise', next.id, answered.rev], { correction: 'New policy', summary: 'One day' })
  assert.deepEqual(call(['resume', next.id, revised.rev]), { goal: first.goal, summary: 'One day' })
  call(['close', next.id, revised.rev])
  assert.equal(call(['latest']), null)
  assert.throws(() => call(['resume', old.id, old.rev]), /no longer current/)
  assert.equal(call(['read', old.id]).pending.prompt, first.prompt)
})

test('editing or closing another interview cannot steal the current slot', { skip: !sqlite }, t => {
  const { call, other } = fixture(t)
  const a = call(['start'], first)
  const b = call(['start'], first)
  const c = call(['start'], first, other)
  const reply = call(['answer', a.id, a.rev], { reply: 'late' })
  assert.deepEqual(call(['latest']), { ...b, goal: first.goal })
  assert.throws(() => call(['resume', b.id, b.rev], undefined, other), /no longer current/)
  call(['close', a.id, reply.rev])
  assert.equal(call(['latest']).id, b.id)
  assert.equal(call(['latest'], undefined, other).id, c.id)
})

test('legacy data has no guessed current interview and stays readable by ID', { skip: !sqlite }, t => {
  const { call, folder } = fixture(t)
  const a = call(['start'], first)
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const db = new DatabaseSync(join(folder, 'interviews.sqlite3'))
  try {
    db.exec('DROP TABLE current_interviews')
  } finally {
    db.close()
  }
  assert.equal(call(['latest']), null)
  assert.throws(() => call(['resume', a.id, a.rev]), /no longer current/)
  assert.equal(call(['read', a.id]).pending.prompt, first.prompt)
  const b = call(['begin'], { goal: 'New' })
  assert.equal(call(['latest']).id, b.id)
})

test('without SQLite the helper fails clearly before writing', { skip: sqlite }, t => {
  const { call, cache } = fixture(t)
  assert.throws(() => call(['start'], first), /continue in chat/)
  assert.deepEqual(readdirSync(cache), [])
})

test('recover a pending question, preserve corrections and reject stale answers', { skip: !sqlite }, t => {
  const { call, workspace, other, cache } = fixture(t)
  assert.deepEqual(call(['list']), [])
  assert.deepEqual(readdirSync(cache), [])
  const { id, rev } = call(['start'], first)
  assert.equal(call(['list'])[0].goal, first.goal)
  assert.throws(() => call(['close', id, '0x1']), /Expected list/)
  assert.throws(() => call(['ask', id, rev], first), /pending question first/)
  assert.deepEqual(call(['list'], undefined, other), [])
  assert.throws(() => call(['read', id], undefined, other), /No matching interview/)
  assert.throws(() => call(['answer', id, rev], { reply: ' ' }), /Missing reply/)
  assert.deepEqual(call(['read', id]).pending.choices, first.choices)
  const reply = 'Local only, including caf\u00e9 records.'
  const answered = call(['answer', id, rev], { reply })
  assert.equal(call(['read', id]).history[0].reply, reply)
  assert.throws(() => call(['answer', id, rev], { reply: 'late' }), /newer session/)
  const next = call(['ask', id, answered.rev], { ...first, prompt: 'Which copies?', mode: 'many' })
  const changed = call(['revise', id, next.rev], { correction: 'Revisit Q1', summary: 'Offline' })
  assert.equal(changed.pending, false)
  assert.equal(call(['read', id]).history[1].retired.prompt, 'Which copies?')
  assert.throws(() => call(['close', id, next.rev]), /newer session/)
  call(['close', id, changed.rev])
  assert.deepEqual(call(['list']), [])
  assert.deepEqual(readdirSync(workspace), [])
})

test('checkpoints stay outside the workspace and refuse linked storage', { skip: !sqlite }, t => {
  const { call, folder, cache, other } = fixture(t)
  assert.throws(() => call(['start'], first, cache), /inside this workspace/)
  assert.deepEqual(readdirSync(cache), [])
  symlinkSync(other, folder, process.platform === 'win32' ? 'junction' : 'dir')
  assert.throws(() => call(['start'], first), /private checkpoint directory/)
  assert.deepEqual(readdirSync(other), [])
})

test('refuse hard-linked journals and keep simultaneous interviews independent', { skip: !sqlite }, t => {
  const { call, folder, other } = fixture(t)
  const a = call(['start'], first)
  const b = call(['start'], { ...first, goal: 'Another design' })
  const foreign = join(other, 'unrelated')
  const journal = join(folder, 'interviews.sqlite3-journal')
  writeFileSync(foreign, 'keep')
  linkSync(foreign, journal)
  assert.throws(() => call(['close', a.id, a.rev]), /private checkpoint file/)
  rmSync(journal)
  call(['close', a.id, a.rev])
  assert.equal(call(['read', b.id]).goal, 'Another design')
})
