import { setTimeout as delay } from 'node:timers/promises'

const letters = [
  '  ____   ___   _      ____    _____   ____    _____ ',
  ' / ___| |_ _| | |    | __ )  | ____| |  _ \\  |_   _|',
  '| |  _   | |  | |    |  _ \\  |  _|   | |_) |   | |  ',
  '| |_| |  | |  | |___ | |_) | | |___  |  _ <    | |  ',
  ' \\____| |___| |_____||____/  |_____| |_| \\_\\   |_|  '
]

const spins = ['|', '/', '-', '\\']
const tones = { gold: '1;33', ivory: '1;97', rose: '1;91', mint: '1;96' }
const cards = [
  ['.-----.', '|?    |', '|  *  |', '|    ?|', "'-----'"],
  [' .---. ', ' |?  | ', ' | * | ', ' |  ?| ', " '---' "],
  ['   .   ', '   |   ', '   |   ', '   |   ', "   '   "],
  [' .---. ', ' | / | ', ' | X | ', ' | / | ', " '---' "],
  ['.-----.', '| / \\ |', '|< * >|', '| \\ / |', "'-----'"],
  [' .---. ', ' | / | ', ' | X | ', ' | / | ', " '---' "],
  ['   .   ', '   |   ', '   |   ', '   |   ', "   '   "],
  [' .---. ', ' |?  | ', ' | * | ', ' |  ?| ', " '---' "]
]

function paint(text, tone, enabled) {
  if (!enabled) return text
  return `\x1b[${tones[tone]}m${text}\x1b[0m`
}

function interactive() {
  return process.stdout.isTTY && process.env.TERM !== 'dumb' && !process.env.CI
}

function frame(tick, width, { action, target, scope, color }, done) {
  const spin = done ? '*' : spins[tick % spins.length]
  const status = paint(spin, 'rose', color) + '  ' + action + ' ' + target
  const caption = status + '  /  ' + scope
  if (width < 42) return [paint('Gilbert', 'gold', color), action, target, scope]
  if (width < 60) return ['  ' + paint('GILBERT', 'gold', color), '  ' + status, '     ' + scope]

  const portrait = [
    '    _______    ',
    '   |       |   ',
    '   |_______|   ',
    '  _|===*===|_  ',
    " '-----------' ",
    tick % 12 === 7 ? '   < -   o >   ' : '   < o   o >   ',
    "    '._^_.'    "
  ]
  const card = cards[done ? 0 : tick % cards.length]
  const gap = width >= 86 ? '   ' : ' '
  const lines = []
  for (let row = 0; row < 7; row++) {
    let line = '  '
    if (width >= 76) {
      const tone = row === 3 ? 'rose' : row === 5 ? 'mint' : 'gold'
      line += paint(portrait[row], tone, color) + gap
    }
    if (row < 5) {
      const tone = done || row < tick % 8 ? 'gold' : 'ivory'
      line += paint(letters[row], tone, color)
      if (width >= 80) line += gap + paint(card[row], 'rose', color)
    } else if (row === 6) {
      line += '  ' + caption
    }
    lines.push(line)
  }
  return lines
}

export async function introduction({ tool, client, global, dryRun, motion, color }) {
  const out = process.stdout
  const scope = global ? 'Every project' : 'This project'
  const action = dryRun ? 'Previewing' : 'Installing'
  const target = `${tool} for ${client}`
  if (!interactive()) {
    console.log(`Gilbert  /  ${action} ${target}  /  ${scope}`)
    return
  }

  const width = out.columns
  const banner = { action, target, scope, color: color && !('NO_COLOR' in process.env) }
  const animate = motion && width >= 42 && out.rows >= 14
    && !('NO_MOTION' in process.env)
  out.write('\n')
  if (animate) {
    for (let tick = 0; tick < 16; tick++) {
      if (width !== out.columns || out.rows < 14) return
      const lines = frame(tick, width, banner, false)
      out.write(lines.join('\n') + '\n')
      await delay(75)
      if (width !== out.columns || out.rows < 14) return
      out.write(`\x1b[${lines.length}F`)
    }
  }
  out.write(frame(0, out.columns, banner, true).join('\n') + '\n\n')
}

export function message(result, destination, color) {
  const enabled = color && interactive() && !('NO_COLOR' in process.env)
  const safeText = destination.replace(/[\x00-\x1f\x7f-\x9f]/g, '?')
  console.log('  ' + paint(result, 'mint', enabled) + '  ' + safeText)
}
