import { spawnSync } from 'node:child_process'
import { lstat, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const source = fileURLToPath(new URL('../skills/grill-me/', import.meta.url))
const files = ['SKILL.md', 'agents/openai.yaml', 'references/recovery.md', 'scripts/checkpoint.mjs']

function projectRoot() {
  const git = spawnSync('git', ['rev-parse', '--show-toplevel'], {
    encoding: 'utf8', windowsHide: true
  })
  const root = git.status === 0 ? resolve(git.stdout.trimEnd()) : process.cwd()
  const nested = relative(root, process.cwd())
  if (nested === '..' || nested.startsWith('..' + sep) || isAbsolute(nested)) {
    throw new Error('Git selected a different working tree. Run from the intended project.')
  }
  return root
}

async function inspect(path) {
  try {
    return await lstat(path)
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

async function requireDirectory(path) {
  const entry = await inspect(path)
  if (entry && !entry.isDirectory()) {
    throw new Error(`Expected a directory, found a file or link at ${path}.`)
  }
}

async function matches(directory, entries) {
  for (const [file, content] of entries) {
    const path = join(directory, file)
    const parent = await inspect(dirname(path))
    if (!parent?.isDirectory() || !(await inspect(path))?.isFile()) return false
    if (!(await readFile(path)).equals(content)) return false
  }
  return true
}

const original = 'grill-me'
const alias = 'gilbert-grill-me'

async function payload(name) {
  const entries = await Promise.all(files.map(async file => {
    let content = await readFile(join(source, file))
    if (name === alias && file === 'SKILL.md') {
      // Codex reads the command from front matter, not just the directory.
      const text = content.toString().replace(/^name: grill-me$/m, 'name: ' + alias)
      if (!text.startsWith('---') || !text.split(/\r?\n/).includes('name: ' + alias)) {
        throw new Error('Could not prepare the alternate command.')
      }
      content = Buffer.from(text)
    }
    if (name === alias && file === 'agents/openai.yaml') {
      content = Buffer.from(content.toString().replace('"Grill Me"', '"Gilbert Grill Me"'))
    }
    return [file, content]
  }))
  entries.push(['LICENSE', await readFile(new URL('../LICENSE', import.meta.url))])
  return entries
}

async function checkRoots(base) {
  await requireDirectory(base)
  await requireDirectory(join(base, 'skills'))
}

// Record file identities and edit times without reading user files or following links.
async function snapshot(path) {
  const stat = await lstat(path, { bigint: true })
  const identity = [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':')
  if (!stat.isDirectory()) return identity
  const tree = [identity]
  for (const name of (await readdir(path)).sort()) {
    tree.push([name, await snapshot(join(path, name))])
  }
  return tree
}

async function backupSkill(base, destination, previous) {
  // A prompt may have been open for minutes. Only move the directory shown above.
  await checkRoots(base)
  if (JSON.stringify(await snapshot(destination)) !== previous) {
    throw new Error('The existing skill changed while you were deciding. Run the installer again.')
  }
  // Same volume for rename, outside skill discovery. Keep project backups out of Git.
  const folder = await mkdtemp(join(base, '.gilbert-backup-'))
  const backup = join(folder, original)
  try {
    await writeFile(join(folder, '.gitignore'), '*\n', { flag: 'wx' })
    await rename(destination, backup)
    return backup
  } catch (error) {
    await rm(folder, { recursive: true, force: true })
    throw error
  }
}

async function placeSkill(base, destination, entries, previous) {
  const parent = dirname(destination)
  await checkRoots(base)
  await mkdir(parent, { recursive: true })
  const stage = await mkdtemp(join(base, '.gilbert-'))
  try {
    for (const [file, content] of entries) {
      const path = join(stage, file)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, content, { flag: 'wx' })
    }
    if (!(await matches(stage, entries))) throw new Error('Could not verify the staged skill.')
    const backup = previous && await backupSkill(base, destination, previous)
    try {
      if (await inspect(destination)) throw new Error('The destination is now occupied.')
      await rename(stage, destination)
      return { status: 'Installed', backup }
    } catch (error) {
      if (backup) {
        try {
          if (await inspect(destination)) throw new Error('Destination occupied')
          await rename(backup, destination)
        } catch {
          throw new Error(`Switch interrupted. Your original is safe at ${backup}. Check ${destination} before restoring it.`)
        }
        throw new Error(`Switch failed. Restored the original at ${destination}. ${error.message}`)
      }
      if ((await inspect(destination))?.isDirectory() && await matches(destination, entries)) {
        return { status: 'Already installed' }
      }
      throw error
    }
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}

function locations(global) {
  const userHome = process.env.CODEX_HOME || join(homedir(), '.codex')
  if (global && !isAbsolute(userHome)) throw new Error('CODEX_HOME must be an absolute path.')
  const project = projectRoot()
  if (!global && (project === parse(project).root || relative(project, homedir()) === '')) {
    throw new Error('Run inside a project directory or choose --global.')
  }
  const local = join(project, '.codex')
  const base = global ? resolve(userHome) : local
  if (!global && !relative(base, userHome)) {
    throw new Error('CODEX_HOME points at the project .codex directory. Use --global to change that installation.')
  }
  // Codex also discovers shared skills between the invocation directory and Git root.
  const shared = new Set([join(homedir(), '.agents'), join(project, '.agents')])
  for (let dir = process.cwd(); relative(project, dir); dir = dirname(dir)) {
    shared.add(join(dir, '.agents'))
  }
  if (global && base.split(sep).some(part => part.toLowerCase() === '.agents')) {
    throw new Error('Use a separate CODEX_HOME outside the shared .agents directory.')
  }
  return { base, shared, other: global ? local : userHome }
}

async function findCopies({ base, shared, other }, name, entries) {
  const destination = join(base, 'skills', name)
  const existing = await inspect(destination)
  const installed = existing?.isDirectory() && await matches(destination, entries)
  const conflicts = []
  for (const home of new Set([...shared, other])) {
    if (!isAbsolute(home) || !relative(home, base)) continue
    const path = join(home, 'skills', name)
    const stat = await inspect(path)
    if (!stat) continue
    const direct = home === other && !shared.has(home) && stat.isDirectory() &&
      (await inspect(join(path, 'SKILL.md')))?.isFile()
    const same = direct && await matches(path, entries)
    conflicts.push({ path, same, direct })
  }
  return { destination, existing, installed, conflicts }
}

export async function install({ global, dryRun, alongside, onConflict, onTarget }) {
  const roots = locations(global)
  const { base } = roots
  await checkRoots(base)
  const name = alongside ? alias : original
  const entries = await payload(name)
  const { destination, existing, installed, conflicts } = await findCopies(roots, name, entries)
  const external = conflicts.find(copy => !copy.same)
  const different = existing && !installed
  const warning = conflicts.length ? 'Another copy in a shared directory or the other scope at ' +
    conflicts.map(copy => copy.path).join(', ') + '. Check /skills in Codex.' : undefined
  let previous
  if (!installed && (different || external)) {
    if (alongside) {
      throw new Error(`The alternate command is already taken at ${existing ? destination : external.path}. Check /skills in Codex. Nothing changed.`)
    }
    const canSwitch = !external && existing?.isDirectory() &&
      (await inspect(join(destination, 'SKILL.md')))?.isFile()
    // Check the alternate command before offering it.
    const alternate = await findCopies(roots, alias, await payload(alias))
    const occupied = !alternate.installed && (alternate.existing ? alternate.destination :
      alternate.conflicts.find(copy => !copy.same)?.path)
    if (!canSwitch && occupied) {
      throw new Error(`Both commands are taken. Check ${existing ? destination : external.path} and ${occupied} in /skills. Nothing changed.`)
    }
    if (!canSwitch && alternate.installed) {
      onTarget(alternate.destination)
      return { status: 'Already installed', name: alias }
    }
    if (canSwitch && !dryRun) previous = JSON.stringify(await snapshot(destination))
    const decision = await onConflict({ destination, existing, conflicts, canSwitch, occupied, dryRun, global })
    if (dryRun || !decision) return { status: dryRun ? 'Preview only' : 'Cancelled', name }
    if (decision === 'alongside') {
      return install({ global, dryRun, alongside: true, onConflict, onTarget })
    }
    if (decision !== 'switch' || !canSwitch) throw new Error('Cannot switch this copy in place.')
    const refreshed = await findCopies(roots, name, entries)
    if (refreshed.conflicts.some(copy => !copy.same)) {
      throw new Error('Another grill-me appeared while you were deciding. Nothing changed. Run again to review it.')
    }
  }
  onTarget(destination, warning)
  if (installed) return { status: 'Already installed', name }
  if (dryRun) return { status: 'Ready to install', name }
  return { ...await placeSkill(base, destination, entries, previous), name }
}
