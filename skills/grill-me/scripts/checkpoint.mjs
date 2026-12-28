// Keep the existing SQLite layout so an upgrade can resume a pending interview.
import { randomBytes } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, sep } from 'node:path'

const windows = process.platform === 'win32'

function text(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Missing ' + label)
  return value.trim()
}

function readInput() {
  const raw = readFileSync(0, 'utf8').replace(/^\uFEFF/, '')
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    // Parser errors may quote part of an answer.
    throw new Error('Invalid JSON input')
  }
  if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error('Expected one JSON object')
  return data
}

function question({ choices, mode, prompt }) {
  if (!Array.isArray(choices) || choices.length < 2) throw new Error('Provide the ordered picker choices')
  choices = choices.map(value => text(value, 'choice'))
  if (new Set(choices).size !== choices.length || !['one', 'many'].includes(mode)) {
    throw new Error('Use distinct choices and mode one or many')
  }
  return { prompt: text(prompt, 'prompt'), choices, mode }
}

function databasePath(workspace, start) {
  const temp = windows ? process.env.TEMP : tmpdir()
  if (!temp || !isAbsolute(temp)) throw new Error('No user temp directory')
  const root = realpathSync.native(temp)
  const folder = join(root, windows ? 'codex-grill-me' : 'codex-grill-me-' + process.getuid())
  const path = relative(workspace, folder)
  if (!isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)) {
    throw new Error('Temp folder is inside this workspace')
  }
  if (start) {
    try {
      mkdirSync(folder, { mode: 0o700 })
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
  }
  const info = lstatSync(folder, { throwIfNoEntry: false })
  if (!info) return
  if (!info.isDirectory() || relative(folder, realpathSync.native(folder)) ||
      (!windows && (info.uid !== process.getuid() || (info.mode & 0o077)))) {
    throw new Error('Expected a private checkpoint directory')
  }
  const file = join(folder, 'interviews.sqlite3')
  // SQLite can open sidecars even when recovering a previous transaction.
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    const stat = lstatSync(file + suffix, { throwIfNoEntry: false })
    if (stat && (!stat.isFile() || stat.nlink !== 1 || (!windows && stat.uid !== process.getuid()))) {
      throw new Error('Expected a private checkpoint file')
    }
    if (!suffix && !stat && !start) return
  }
  return file
}

function session(db, workspace, id) {
  return db.prepare('SELECT rev, snapshot FROM sessions WHERE workspace=? AND id=?').get(workspace, id)
}

function current(db, workspace, action, id, rev) {
  // Older databases have no reliable start order. Never infer it from edit times.
  const indexed = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='current_interviews'").get()
  const row = indexed && db.prepare(`SELECT s.id, s.rev, s.snapshot FROM current_interviews c
    JOIN sessions s USING (workspace, id) WHERE c.workspace=?`).get(workspace)
  if (action === 'resume' && (row?.id !== id || row.rev !== rev)) {
    throw new Error('This interview or revision is no longer current. Check latest again.')
  }
  if (!row) return null
  const { goal, summary, pending, history } = JSON.parse(row.snapshot)
  if (action === 'latest') return { id: row.id, rev: row.rev, goal, pending: Boolean(pending) }
  // Only the reply after the last summary matters. Never replay retired options.
  return { goal, summary, pending, reply: pending ? undefined : history.at(-1)?.reply }
}

function change(state, action, data) {
  if (action === 'revise') {
    state.summary = text(data.summary, 'summary')
    state.history.push({ correction: text(data.correction, 'correction'), retired: state.pending })
    delete state.pending
  } else if (action === 'answer') {
    if (!state.pending) throw new Error('No pending question')
    state.history.push({ ...state.pending, reply: text(data.reply, 'reply') })
    delete state.pending
  } else {
    if (state.pending) throw new Error('Resolve the pending question first')
    state.summary = text(data.summary, 'summary')
    state.pending = question(data)
  }
}

function update(db, workspace, action, id, rev, data) {
  let state
  if (action === 'start' || action === 'begin') {
    id = randomBytes(6).toString('hex')
    rev = 0
    state = { goal: text(data.goal, 'goal'), history: [] }
  } else {
    const row = session(db, workspace, id)
    if (row?.rev !== rev) throw new Error('Missing or newer session. Check latest before continuing.')
    if (action === 'close') {
      db.prepare('DELETE FROM sessions WHERE workspace=? AND id=?').run(workspace, id)
      return { closed: id }
    }
    state = JSON.parse(row.snapshot)
  }
  if (action !== 'begin') change(state, action, data)
  rev++
  const snapshot = JSON.stringify(state)
  if (action === 'start' || action === 'begin') {
    db.prepare('INSERT INTO sessions (workspace, id, rev, snapshot) VALUES (?, ?, ?, ?)')
      .run(workspace, id, rev, snapshot)
  } else {
    db.prepare('UPDATE sessions SET rev=?, snapshot=?, updated=CURRENT_TIMESTAMP WHERE workspace=? AND id=?')
      .run(rev, snapshot, workspace, id)
  }
  return { id, rev, pending: Boolean(state.pending) }
}

function main(args) {
  const [action, id, revision] = args
  const count = { list: 1, read: 2, begin: 1, start: 1, latest: 1, resume: 3,
    answer: 3, ask: 3, revise: 3, close: 3 }[action]
  const rev = Number(revision)
  if (args.length !== count || (count > 1 && !id) ||
      (count === 3 && (!/^\d+$/.test(revision) || !Number.isSafeInteger(rev) || rev < 1))) {
    throw new Error('Expected list, latest, begin, start, read ID, or resume/ask/answer/revise/close ID REV')
  }
  const sqlite = process.getBuiltinModule?.('node:sqlite')
  if (!sqlite) throw new Error('Use Node.js 22.13+ with built-in SQLite or continue in chat')
  const cwd = realpathSync.native(process.cwd())
  const workspace = windows ? cwd.toLowerCase() : cwd
  const readOnly = ['list', 'read', 'latest', 'resume'].includes(action)
  const data = readOnly || action === 'close' ? null : readInput()
  const creating = action === 'begin' || action === 'start'
  const file = databasePath(workspace, creating)
  if (!file && action === 'latest') return null
  if (!file && action === 'list') return []
  if (!file) throw new Error('No matching interview in this workspace')
  const db = new sqlite.DatabaseSync(file, { readOnly })
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF')
    if (action === 'latest' || action === 'resume') return current(db, workspace, action, id, rev)
    if (action === 'list') {
      return db.prepare(`SELECT id, rev, updated AS utc, json_extract(snapshot, '$.goal') AS goal
        FROM sessions WHERE workspace=? ORDER BY updated DESC`).all(workspace)
    }
    if (action === 'read') {
      const row = session(db, workspace, id)
      if (!row) throw new Error('No matching interview in this workspace')
      return { ...JSON.parse(row.snapshot), id, rev: row.rev }
    }
    // Take the write lock before checking the revision. Closing rolls back a failed change.
    db.exec('PRAGMA secure_delete=ON; BEGIN IMMEDIATE')
    if (creating) {
      // An insert starts an interview, even from an older helper. Edits never move
      // the pointer. Closing the current interview leaves no automatic fallback.
      db.exec(`CREATE TABLE IF NOT EXISTS sessions (
        workspace TEXT, id TEXT, rev INTEGER, snapshot TEXT,
        updated TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(workspace, id));
        CREATE TABLE IF NOT EXISTS current_interviews (workspace TEXT PRIMARY KEY, id TEXT NOT NULL);
        CREATE TRIGGER IF NOT EXISTS interview_started AFTER INSERT ON sessions BEGIN
          INSERT INTO current_interviews VALUES (NEW.workspace, NEW.id)
          ON CONFLICT(workspace) DO UPDATE SET id=excluded.id;
        END;
        CREATE TRIGGER IF NOT EXISTS interview_closed AFTER DELETE ON sessions BEGIN
          DELETE FROM current_interviews WHERE workspace=OLD.workspace AND id=OLD.id;
        END;`)
    }
    const result = update(db, workspace, action, id, rev, data)
    db.exec('COMMIT')
    return result
  } finally {
    db.close()
  }
}

try {
  console.log(JSON.stringify(main(process.argv.slice(2))))
} catch (error) {
  const message = error instanceof SyntaxError ? 'Unreadable checkpoint. Continue in chat.' : error.message
  console.error('Checkpoint unavailable: ' + message)
  process.exitCode = 1
}
