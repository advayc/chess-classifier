type Cue = 'move' | 'capture' | 'notify'

const sources: Record<Cue, string> = {
  move: '/sounds/move-self.mp3',
  capture: '/sounds/capture.mp3',
  notify: '/sounds/notify.mp3',
}
const players = new Map<Cue, HTMLAudioElement>()

function playerFor(cue: Cue) {
  let player = players.get(cue)
  if (!player) {
    player = new Audio(sources[cue])
    players.set(cue, player)
  }
  return player
}

export function prepareChessAudio() {
  try {
    for (const cue of Object.keys(sources) as Cue[]) playerFor(cue)
    return true
  } catch { return false }
}

export function playChessSound(san = '') {
  if (typeof window === 'undefined') return
  const cue: Cue = san === 'notify' ? 'notify' : san.includes('x') ? 'capture' : 'move'
  const player = playerFor(cue)
  player.currentTime = 0
  void player.play().catch(() => {})
}
