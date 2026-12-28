#!/usr/bin/env node
import { createInterface } from 'node:readline'
import { isBuiltin } from 'node:module'
import { parseArgs } from 'node:util'
import { install } from '../lib/install.mjs'
import { introduction, message } from '../lib/terminal.mjs'

const help = `Gilbert

  gilbert install grill-me             Install for this project
  gilbert install grill-me --global    Install for all your projects
  gilbert install grill-me --dry-run   Preview without writing
  gilbert install grill-me --alongside Keep the original and add $gilbert-grill-me

  For Codex in the CLI, IDE extension or desktop app.
  Saving interviews across sessions requires Node.js 22.13+ with SQLite.
  In a terminal, you can back up an existing copy and switch, or press Enter to cancel.
  Running gilbert without a command still selects grill-me.

  -g, --global               Use CODEX_HOME or ~/.codex
      --project              Use this project's root (default)
  -a, --agent codex          Optional. Codex is the only supported target.
      --skill grill-me       Shortcut for install grill-me
      --no-motion            Skip animation
      --no-color             Use plain text
  -h, --help                 Show this help`

function command({ global, project, alongside, agent, dryRun }) {
  return ['npx github:prince-sernine/Gilbert install grill-me',
    global ? '--global' : project && '--project', alongside && '--alongside',
    agent && '--agent codex', dryRun && '--dry-run'].filter(Boolean).join(' ')
}

function options() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      global: { type: 'boolean', short: 'g' },
      project: { type: 'boolean' },
      alongside: { type: 'boolean' },
      agent: { type: 'string', short: 'a', multiple: true },
      skill: { type: 'string', multiple: true },
      'dry-run': { type: 'boolean' },
      'no-motion': { type: 'boolean' },
      'no-color': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' }
    }
  })
  if (positionals.length) {
    const [verb, tool] = positionals
    const installHelp = values.help && positionals.length === 1
    if (verb !== 'install' || positionals.length > 2 || (!installHelp && tool !== 'grill-me')) {
      throw new Error('Usage: gilbert install grill-me [--global] [--alongside] [--dry-run]')
    }
  }
  if (values.global && values.project) {
    throw new Error('Choose one scope, --project or --global.')
  }
  const unsupported = values.agent?.find(name => name !== 'codex')
  if (unsupported !== undefined) {
    const retry = command({ ...values, agent: true, dryRun: values['dry-run'] })
    const error = new Error(`Can't install grill-me for ${unsupported || 'an empty client name'}. This version requires the OpenAI Codex question picker and wait tools. Nothing changed.`)
    error.retry = retry
    throw error
  }
  if (values.skill?.some(name => name !== 'grill-me')) {
    throw new Error('Available skill: grill-me. Try --skill grill-me.')
  }
  return values
}

async function chooseInstall({ destination, existing, conflicts, canSwitch, occupied, dryRun, global }) {
  console.log('\n  There is already a $grill-me command.')
  if (existing) message('Found', destination, false)
  for (const copy of conflicts) message('Found', copy.path, false)

  if (canSwitch) {
    console.log('  Switching saves your original folder outside the skills directory.')
  } else {
    console.log('  Gilbert will leave the existing copy in place.')
    if (!existing && conflicts.length === 1 && conflicts[0].direct) {
      console.log(global ? '  To switch in this project, run' : '  To switch for all projects, run')
      console.log('  ' + command({ global: !global, dryRun }))
    }
  }
  if (occupied) message('$gilbert-grill-me is taken at', occupied, false)
  const sideCommand = command({ global, alongside: true, dryRun })
  if (dryRun) {
    if (occupied) return
    console.log('  To preview keeping both commands, run')
    console.log('  ' + sideCommand)
    return
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY || process.env.CI) {
    const reason = canSwitch ? 'A different grill-me needs confirmation in a terminal.' :
      'Cannot switch here without risking duplicate commands.'
    const error = new Error(reason + ' Nothing changed.')
    if (!occupied) error.retry = sideCommand
    throw error
  }
  const actions = []
  if (canSwitch) actions.push('switch')
  if (!occupied) actions.push('alongside')
  if (canSwitch) console.log('  1. Back up and switch to Gilbert as $grill-me')
  if (!occupied) console.log('  ' + actions.length + '. Keep the original and add $gilbert-grill-me')
  console.log('  Enter to cancel.')
  const input = createInterface({ input: process.stdin, output: process.stdout })
  input.once('SIGINT', () => input.close())
  try {
    input.setPrompt('  Choose a number > ')
    input.prompt()
    for await (const line of input) {
      const choice = line.trim()
      if (!choice || /^(q|n|no|cancel)$/i.test(choice)) return
      const selected = actions.find((_, index) => String(index + 1) === choice)
      if (selected) return selected
      console.log('  Enter ' + (actions.length === 1 ? '1' : '1 or 2') + ', or press Enter to cancel.')
      input.prompt()
    }
  } finally {
    input.close()
  }
}

async function main() {
  const flags = options()
  if (flags.help) {
    console.log(help)
    return
  }

  const global = Boolean(flags.global)
  const dryRun = Boolean(flags['dry-run'])
  const motion = !flags['no-motion']
  const color = !flags['no-color']
  await introduction({ tool: 'grill-me', client: 'Codex', global, dryRun, motion, color })
  const result = await install({
    global, dryRun, alongside: flags.alongside, onConflict: chooseInstall,
    onTarget(destination, warning) {
      message('Target', destination, color)
      if (warning) message('Check', warning, color)
    }
  })
  if (result.status === 'Cancelled' || result.status === 'Preview only') {
    console.log('  ' + result.status + '. Nothing changed.')
    return
  }
  if (result.backup) {
    message('Original saved', result.backup, color)
    console.log('  To undo, move Gilbert out of the target and put the saved folder back there.')
  }
  message(result.status, result.name, color)
  if (!dryRun) {
    if (!isBuiltin('node:sqlite')) {
      console.log('  Interviews work in chat. To save your place across sessions, use Node.js 22.13+ with SQLite.')
    }
    console.log(`\n  Try this in Codex\n  $${result.name} Where could this design fail?\n`)
  }
}

main().catch(error => {
  const detail = error.message.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')
  console.error(`Gilbert: ${detail}`)
  if (error.retry) console.error(`\n  To install in Codex, run\n  ${error.retry}`)
  process.exitCode = 1
})
