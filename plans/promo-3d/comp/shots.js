// One entry per scene: footage segments (output time `at`, recording time from..to, optional len, or `map`:
// output time to recording time, smoothed so the speed ramps), camera keys (target x/y in slab units,
// w = width to fit, yaw/pitch in degrees, blur, dim, follow = how much the target leans to the cursor;
// a V suffix overrides a value in the vertical format) and the two caption tracks.
// A map point names a recording event ('clicks.0', 'glides.1.t', 'comment') plus seconds, or a plain time.
export const SHOTS = {
  review: {
    duration: 14.6,
    footage: [
      {
        dir: 'review',
        at: 0,
        len: 14.6,
        map: [
          [0, 1.0],
          [2.0, 'review', 0.21],
          [2.25, 'review', 0.5],
          [2.6, 'glides.0.t', -0.05],
          [3.5, 'clicks.0', 0],
          [4.6, 'glides.1.t', 0],
          [5.5, 'clicks.1', 0],
          [6.0, 'comment', 0.12],
          [8.0, 'glides.3.t', -0.1],
          [9.0, 'clicks.2', 0],
          [9.9, 'glides.4.t', 0.15],
          [10.6, 'clicks.3', 0],
          [11.1, 'sent', 0.35],
          [11.5, 'enter', 0.05],
          [12.4, 'fixed', -2.4],
          [13.4, 'fixed', 0],
          [14.6, 'fixed', 0.75],
        ],
      },
    ],
    // Sound effects: a fixed output time `t`, or a recording event `at` (the clicks and keys come from it)
    sounds: [
      { kind: 'clicks' },
      { kind: 'keys', from: ['comment', 0.85], to: ['glides.3.t', -0.4], count: 17, countPt: 19 },
      { kind: 'keys', from: ['enter', 0], to: ['enter', 0.01], count: 1 },
    ],
    // The cursor hides while the user types, like the system one
    cursor: { hide: [['comment', -0.15], ['clicks.3', 0.6]] },
    camera: [
      { t: 0, x: 0, y: 0, xV: 0, yV: 0, w: 22, wV: 19, yaw: 24, yawV: 10, pitch: 12, roll: -2, blur: 14, dim: 0.55, follow: 0 },
      { t: 1.2, x: 0.4, y: 0.2, xV: 0.4, yV: 0.2, w: 20.5, wV: 17.5, yaw: 19, yawV: 8, pitch: 10, roll: -1.5, blur: 14, dim: 0.55 },
      { t: 1.9, blur: 0, dim: 1 },
      { t: 2.7, x: 4.0, y: 0.6, xV: 4.0, yV: 0.6, w: 10.5, wV: 8.4, yaw: 5, yawV: 3, pitch: 4, roll: 0, follow: 0 },
      { t: 3.5, w: 8.6, wV: 7.0, follow: 0.55, followV: 0.75 },
      { t: 4.1, x: 4.0, y: 0.3, xV: 4.0, yV: 0.3, w: 9.6, wV: 7.8, yaw: 3, pitch: 3, follow: 0.35, followV: 0.3 },
      { t: 4.6, w: 9.4, wV: 7.6, follow: 0.3, followV: 0.3 },
      { t: 5.5, w: 7.4, wV: 6.2, yaw: 1, pitch: 2, follow: 0.6, followV: 0.8 },
      { t: 6.0, x: 4.1, y: -0.7, xV: 4.1, yV: -0.7, w: 7.6, wV: 6.4, yaw: 0, pitch: 1, follow: 0, followV: 0 },
      { t: 8.0, x: 4.1, y: -0.8, xV: 4.1, yV: -0.8, w: 7.2, wV: 6.1, yaw: -1, pitch: 0, follow: 0, followV: 0 },
      { t: 9.0, w: 6.2, wV: 5.8, follow: 0.5, followV: 0.5 },
      { t: 9.5, w: 6.4, wV: 6.0, follow: 0.45, followV: 0.45 },
      { t: 10.0, x: 4.4, y: 3.2, xV: 4.4, yV: 3.2, w: 7.0, wV: 5.8, yaw: -2, pitch: 2, follow: 0.4, followV: 0.5 },
      { t: 10.6, x: 4.5, y: 3.3, xV: 4.6, yV: 3.3, w: 6.4, wV: 5.4 },
      { t: 10.8, x: 4.5, y: 3.3, xV: 4.6, yV: 3.3 },
      { t: 11.3, x: -3.6, y: 2.6, xV: -4.0, yV: 2.4, w: 9.5, wV: 8.4, yaw: 3, yawV: 2, follow: 0, followV: 0 },
      { t: 12.4, x: -3.8, y: 2.4, xV: -4.0, yV: 2.2, w: 9, wV: 8.2 },
      { t: 13.3, x: -0.4, y: 1.2, xV: -4.0, yV: 2.0, w: 15.5, wV: 8.4, yaw: 0, yawV: 0 },
      { t: 14.6, x: -0.3, y: 1.0, xV: -4.0, yV: 1.9, w: 14.8, wV: 8.2, yaw: -4, yawV: -2, pitch: 2 },
    ],
    hero: [{ in: 0.1, out: 1.65, text: 'Review every change.', textPt: 'Revise cada mudança.' }],
    kicker: [
      { in: 1.95, out: 4.35, text: 'Review every change.', textPt: 'Revise cada mudança.' },
      { in: 4.65, out: 10.0, text: 'Comment on any line.', sub: 'Then send them all to the agent.',
        textPt: 'Comente em qualquer linha.', subPt: 'Depois envie tudo para o agente.' },
      { in: 10.3, out: 14.6, text: 'One click, and the agent fixes it.',
        textPt: 'Um clique, e o agente corrige.' },
    ],
  },
  // Opening card: the app icon as a tile, then the name
  title: {
    duration: 2.5,
    logo: { x: 0, y: 0.9, size: 3.0, sizeV: 3.4, yV: 1.6 },
    camera: [
      { t: 0, x: 0, y: 0.3, w: 15, wV: 10, yaw: 22, yawV: 16, pitch: 12, roll: -2, black: 1 },
      { t: 0.6, black: 0 },
      { t: 2.5, x: 0, y: 0.1, w: 13.5, wV: 9, yaw: -4, yawV: -3, pitch: 3, roll: 0, ease: 'out' },
    ],
    title: { top: 64, topV: 58, lines: [
      { in: 0.55, cls: 'name', text: 'Dev Cockpit' },
      { in: 0.85, cls: 'sub', text: 'A terminal cockpit for developers.', textPt: 'Um cockpit de terminal para devs.' },
    ] },
  },
  // One key drops the cockpit down and sends it away, like a Quake console
  f12: {
    duration: 4.0,
    footage: [{ dir: 'claude', at: 0, len: 4.0, from: 0.9, to: 0.9 }],
    keycap: { label: 'F12', x: -5.6, y: -3.3, z: 2.6, size: 2.2, xV: 0, yV: -7.6, zV: 2.0, sizeV: 3.2, tilt: -8,
      presses: [0.55, 2.45, 3.05], gain: 1.6 },
    camera: [
      { t: 0, x: -0.6, y: -0.5, w: 21, wV: 17.5, yaw: 12, yawV: 6, pitch: 9, roll: -1, slabY: 14, slabYV: 22 },
      { t: 0.6, slabY: 14, slabYV: 22 },
      { t: 1.2, slabY: 0, slabYV: 0, ease: 'out' },
      { t: 2.5, slabY: 0, slabYV: 0 },
      { t: 2.95, slabY: 14, slabYV: 22, ease: 'in' },
      { t: 3.1, slabY: 14, slabYV: 22 },
      { t: 3.65, slabY: 0, slabYV: 0, ease: 'out' },
      { t: 4.0, x: -0.2, y: -0.2, w: 19, wV: 16.5, yaw: 4, yawV: 2, pitch: 5, roll: 0 },
    ],
    kicker: [{ in: 0.9, out: 4.0, text: 'One key. Always there.', sub: 'Press F12 and the cockpit drops down.',
      textPt: 'Uma tecla. Sempre à mão.', subPt: 'Aperte F12 e o cockpit desce.' }],
  },
  // The hold menu starts Claude Code, which answers a real question
  claude: {
    duration: 6.0,
    footage: [{ dir: 'claude', at: 0, len: 6.0, map: [
      [0, 1.0], [0.5, 'wheel', 0.5], [1.6, 'claude-start', -0.25], [2.2, 'claude-ready', 0.1],
      [3.3, 'prompt-sent', 0.05], [4.5, 'answered', 0], [6.0, 'answered', 1.3] ] }],
    sounds: [{ kind: 'keys', from: ['claude-ready', 0.4], to: ['prompt-sent', -0.1], count: 10 },
      { kind: 'keys', from: ['prompt-sent', 0], to: ['prompt-sent', 0.01], count: 1 }],
    // Every key carries xV and yV: once one key has a V value, the vertical format reads only those
    camera: [
      { t: 0, x: 0, y: 0, xV: 0, yV: 0, w: 15.5, wV: 10, yaw: 10, yawV: 6, pitch: 6, roll: -1 },
      { t: 0.9, x: 0, y: -1.3, xV: 0, yV: -1.3, w: 9.5, wV: 7.8, yaw: 3, yawV: 2, pitch: 3, roll: 0 },
      { t: 1.6, x: 0, y: -1.5, xV: 0, yV: -1.5, w: 8.6, wV: 7.2, yaw: 1, yawV: 1, pitch: 2 },
      { t: 2.3, x: -1.5, y: 0, xV: -2.0, yV: -0.2, w: 14.5, wV: 11.8, yaw: -2, yawV: -1, pitch: 3 },
      { t: 3.3, x: -1.6, y: -0.1, xV: -2.0, yV: -0.3, w: 14, wV: 11.6 },
      { t: 3.9, x: -2.0, y: 2.1, xV: -2.1, yV: 1.9, w: 12.4, wV: 11.8, yaw: -3, yawV: -1.5, pitch: 2 },
      { t: 6.0, x: -2.1, y: 2.3, xV: -2.1, yV: 2.0, w: 12, wV: 11.6, yaw: -6, yawV: -3, pitch: 2 },
    ],
    kicker: [{ in: 0.25, out: 6.0, text: 'Open your agent in one gesture.', sub: 'Hold a key, pick Claude.',
      textPt: 'Abra seu agente num gesto.', subPt: 'Segure uma tecla e escolha o Claude.' }],
  },
  agent: {
    duration: 4.0,
    footage: [{ dir: 'agent', at: 0, len: 4.0, map: [
      [0, 'needs-you', -0.6], [0.7, 'needs-you', 0.35],
      [1.5, 'glides.0.t', 0], [2.4, 'clicks.0', 0], [4.0, 'end', 0] ] }],
    sounds: [{ kind: 'clicks' }],
    cursor: { hide: [['clicks.0', 0.7]] },
    camera: [
      { t: 0, x: 3.0, y: 1.6, xV: 3.8, yV: 1.6, w: 12.5, wV: 8.6, yaw: 4, yawV: 2, pitch: 5, roll: -0.5, follow: 0 },
      { t: 0.6, x: 4.8, y: 2.5, xV: 4.9, yV: 2.4, w: 9.5, wV: 7.0, yaw: -5, yawV: -3, pitch: 4, roll: 0, follow: 0 },
      { t: 1.5, x: 5.2, y: 2.8, xV: 5.0, yV: 2.6, w: 9.0, wV: 6.8, follow: 0.3, followV: 0.4 },
      { t: 2.4, x: 5.6, y: 3.1, xV: 5.2, yV: 2.8, w: 7.6, wV: 6.2, yaw: -3, follow: 0.5, followV: 0.6 },
      { t: 4.0, x: 3.0, y: 1.8, xV: 4.2, yV: 1.8, w: 11, wV: 8.2, yaw: -8, yawV: -4, pitch: 4, follow: 0, followV: 0 },
    ],
    kicker: [{ in: 0.25, out: 4.0, text: 'Your agent needs you?', sub: 'You will know.',
      textPt: 'O agente precisa de você?', subPt: 'Você fica sabendo.' }],
  },
  editor: {
    duration: 6.0,
    footage: [{ dir: 'editor', at: 0, len: 6.0, map: [
      [0, 'search', -0.3], [1.4, 'open', 0.15], [2.2, 'glides.0.t', 0], [3.1, 'select', 0],
      [4.3, 'edited', 0.05], [5.0, 'saved', 0.1], [6.0, 'end', 0] ] }],
    sounds: [
      { kind: 'clicks' },
      { kind: 'keys', from: ['search', 0.5], to: ['open', -0.45], count: 6 },
      { kind: 'keys', from: ['open', -0.02], to: ['open', 0], count: 1 },
      { kind: 'keys', from: ['edited', -0.36], to: ['edited', 0], count: 2 },
    ],
    cursor: { hide: [['select', 0.45]] },
    camera: [
      { t: 0, x: -1.5, y: 1.8, xV: -3, w: 13, wV: 9.5, yaw: -12, yawV: -6, pitch: 6, roll: 1, follow: 0 },
      { t: 1.3, x: -0.6, y: 2.0, xV: -0.4, w: 11.5, wV: 8, yaw: -6, yawV: -3, pitch: 4, roll: 0 },
      { t: 2.6, x: -3.8, y: 2.1, xV: -4.8, w: 9, wV: 7, yaw: 4, yawV: 2, pitch: 3, follow: 0.35, followV: 0 },
      { t: 3.1, xV: -5.2, w: 7.2, wV: 5.6, follow: 0.6, followV: 0 },
      { t: 4.3, x: -4.6, y: 2.3, xV: -5.2, w: 6.6, wV: 5.4, yaw: 2, pitch: 2, follow: 0, followV: 0 },
      { t: 6.0, x: -2.2, y: 1.0, xV: -3.6, w: 11.5, wV: 8.5, yaw: 9, yawV: 5, pitch: 4, follow: 0, followV: 0 },
    ],
    kicker: [{ in: 0.25, out: 6.0, text: 'Or fix it yourself.', sub: 'A real editor, built in.',
      textPt: 'Ou corrija você mesmo.', subPt: 'Um editor de verdade, embutido.' }],
  },
  work: {
    duration: 6.0,
    footage: [{ dir: 'work', at: 0, len: 6.0, map: [
      [0, 'glides.0.t', -0.3], [1.1, 'clicks.0', 0], [1.7, 'clicks.0', 0.6], [3.0, 'next', 0.15],
      [4.1, 'tasks', 0.15], [6.0, 'end', 0] ] }],
    sounds: [
      { kind: 'clicks' },
      { kind: 'keys', from: ['next', 0], to: ['next', 0.01], count: 1 },
      { kind: 'keys', from: ['tasks', 0], to: ['tasks', 0.01], count: 1 },
    ],
    cursor: { hide: [['clicks.0', 0.5]] },
    camera: [
      { t: 0, x: 1.5, y: 0, xV: 4.5, yV: -1.5, w: 14, wV: 10, yaw: -12, yawV: -7, pitch: 5, roll: 1, follow: 0 },
      { t: 0.5, follow: 0, followV: 0 },
      { t: 1.1, x: 6.0, y: -2.5, xV: 6.0, w: 8.6, wV: 6.2, yaw: -7, yawV: -4, pitch: 4, roll: 0, follow: 0.5, followV: 0.6 },
      { t: 2.1, x: -0.6, y: 1.0, xV: -1.6, w: 12.5, wV: 9, yaw: 0, pitch: 3, follow: 0, followV: 0 },
      { t: 3.0, x: -1.6, y: 1.6, xV: -2.2, w: 10, wV: 7.4, yaw: 4, yawV: 2, pitch: 3 },
      { t: 4.3, x: 0, y: 0.9, xV: -1.8, w: 11.5, wV: 7.8, yaw: 6, yawV: 3 },
      { t: 6.0, x: 0, y: 0.5, xV: -1.0, w: 13.5, wV: 10, yaw: 11, yawV: 6, pitch: 5 },
    ],
    kicker: [{ in: 0.25, out: 6.0, text: 'PRs and tasks, in one place.', sub: 'GitHub, GitLab and Jira.',
      textPt: 'PRs e tarefas, num só lugar.', subPt: 'GitHub, GitLab e Jira.' }],
  },
  themes: {
    duration: 5.0,
    footage: [{ dir: 'themes', at: 0, len: 5.0, map: [[0, 'theme1', -0.4], [4.4, 'theme5', 0.3], [5.0, 'end', -0.6]] }],
    camera: [
      { t: 0, x: 0.3, y: 0.2, w: 17.5, wV: 12, yaw: -20, yawV: -12, pitch: 9, roll: 1.5, ease: 'linear' },
      { t: 5.0, x: -0.3, y: 0, w: 15.5, wV: 10.5, yaw: 16, yawV: 10, pitch: 4, roll: -1, ease: 'out' },
    ],
    kicker: [{ in: 0.25, out: 5.0, text: 'Make it yours.', sub: 'Pick a theme or make your own.',
      textPt: 'Do seu jeito.', subPt: 'Escolha um tema ou crie o seu.' }],
  },
  end: {
    duration: 4.0,
    logo: { x: 0, y: 2.0, size: 2.2, yV: 2.6, sizeV: 2.6 },
    camera: [
      { t: 0, x: 0, y: 0.3, w: 15, wV: 10, yaw: -10, yawV: -8, pitch: 6, roll: 1, black: 0 },
      { t: 3.2, black: 0 },
      { t: 4.0, x: 0, y: 0.2, w: 14, wV: 9.4, yaw: 4, yawV: 3, pitch: 2, roll: 0, black: 1, ease: 'out' },
    ],
    title: { top: 50, topV: 52, lines: [
      { in: 0.2, cls: 'name', text: 'Dev Cockpit' },
      { in: 0.45, cls: 'sub', text: 'Free and open source.', textPt: 'Gratuito e open source.' },
      { in: 0.8, cls: 'cmd', text: 'npx @devcockpit/install' },
      { in: 1.05, cls: 'url', text: 'github.com/higorabreu/dev-cockpit' },
    ] },
  },
}
