(function (window) {
  let ctx = null;
  function getCtx() {
    try {
      if (typeof Sound !== 'undefined' && Sound.muted) return null;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!ctx) ctx = new AC();
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    } catch (_) { return null; }
  }

  function playTone(c, freq, type, dur, delay, vol, slideTo) {
    const t0 = c.currentTime + (delay || 0);
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
    g.gain.setValueAtTime(Math.max(0.001, vol || 0.1), t0);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    o.connect(g); g.connect(c.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }

  function playNoise(c, dur, cutoff, filterType, vol, delay) {
    const t0 = c.currentTime + (delay || 0);
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = filterType || 'bandpass';
    f.frequency.setValueAtTime(cutoff || 900, t0);
    const g = c.createGain();
    g.gain.setValueAtTime(vol || 0.09, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(c.destination);
    src.start(t0);
  }

  const PROFILES = {
    monopoly: {
      tap: c => playTone(c, 520, 'triangle', 0.05, 0, 0.08, 660),
      step: c => { playNoise(c, 0.04, 520, 'lowpass', 0.11, 0); playTone(c, 210, 'triangle', 0.05, 0, 0.09, 120); },
      dice: c => { for (let i = 0; i < 4; i++) playNoise(c, 0.04, 900 + i * 240, 'bandpass', 0.09, i * 0.045); },
      coin: c => { playTone(c, 988, 'sine', 0.09, 0, 0.11); playTone(c, 1319, 'sine', 0.18, 0.07, 0.12); },
      jail: c => { playTone(c, 160, 'square', 0.16, 0, 0.1, 75); playNoise(c, 0.18, 600, 'bandpass', 0.12, 0.04); },
      win: c => { [523, 659, 784, 1047].forEach((f, i) => playTone(c, f, 'triangle', 0.16, i * 0.08, 0.11)); }
    },
    battleship: {
      tap: c => playTone(c, 1180, 'sine', 0.12, 0, 0.06, 980), // sonar ping
      hit: c => { playNoise(c, 0.28, 360, 'lowpass', 0.18, 0); playTone(c, 120, 'sawtooth', 0.22, 0, 0.12, 42); },
      miss: c => playNoise(c, 0.2, 880, 'bandpass', 0.12, 0),
      win: c => { [392, 523, 659, 784].forEach((f, i) => playTone(c, f, 'sine', 0.2, i * 0.09, 0.1)); }
    },
    penalty: {
      kick: c => { playTone(c, 140, 'sine', 0.12, 0, 0.18, 45); playNoise(c, 0.05, 500, 'lowpass', 0.12, 0); },
      whistle: c => { playTone(c, 2650, 'sine', 0.18, 0, 0.06, 2820); playTone(c, 2690, 'sine', 0.14, 0.02, 0.04, 2500); },
      goal: c => { playNoise(c, 0.55, 1100, 'bandpass', 0.14, 0); [523, 659, 784, 1047].forEach((f, i) => playTone(c, f, 'triangle', 0.18, i * 0.07, 0.11)); },
      save: c => { playNoise(c, 0.1, 420, 'lowpass', 0.15, 0); playTone(c, 260, 'sawtooth', 0.16, 0.04, 0.09, 150); }
    },
    feud: {
      tap: c => playTone(c, 740, 'triangle', 0.06, 0, 0.09, 880),
      win: c => { playTone(c, 880, 'sine', 0.14, 0, 0.12); playTone(c, 1319, 'sine', 0.22, 0.08, 0.12); },
      lose: c => { playTone(c, 165, 'sawtooth', 0.22, 0, 0.12, 130); playTone(c, 150, 'sawtooth', 0.22, 0, 0.1, 115); }
    },
    truthdare: {
      tap: c => { playTone(c, 587, 'sine', 0.07, 0, 0.08, 880); playTone(c, 1046, 'triangle', 0.1, 0.04, 0.06); },
      win: c => { [523, 659, 784, 988, 1175].forEach((f, i) => playTone(c, f, 'sine', 0.14, i * 0.055, 0.09)); }
    },
    spy: {
      tap: c => playTone(c, 330, 'triangle', 0.09, 0, 0.08, 294),
      win: c => { [294, 349, 440, 587].forEach((f, i) => playTone(c, f, 'triangle', 0.16, i * 0.08, 0.09)); }
    },
    quizwar: {
      tap: c => playTone(c, 698, 'sine', 0.06, 0, 0.09, 932),
      win: c => { [587, 740, 880, 1175].forEach((f, i) => playTone(c, f, 'sine', 0.15, i * 0.07, 0.1)); },
      lose: c => { playTone(c, 280, 'sawtooth', 0.14, 0, 0.09, 170); }
    },
    taboo: {
      tap: c => playTone(c, 620, 'triangle', 0.05, 0, 0.08, 780),
      win: c => { playTone(c, 784, 'triangle', 0.1, 0, 0.1); playTone(c, 1047, 'triangle', 0.15, 0.06, 0.1); },
      lose: c => { playTone(c, 220, 'square', 0.16, 0, 0.09, 140); }
    },
    emojiquiz: {
      tap: c => playTone(c, 660, 'sine', 0.05, 0, 0.08, 880),
      win: c => { [523, 659, 880, 1047].forEach((f, i) => playTone(c, f, 'sine', 0.12, i * 0.055, 0.1)); },
      lose: c => { playTone(c, 240, 'triangle', 0.18, 0, 0.1, 150); }
    },
    minigolf: {
      tap: c => playTone(c, 340, 'triangle', 0.05, 0, 0.1, 200),
      win: c => { playTone(c, 420, 'sine', 0.06, 0, 0.1); playTone(c, 280, 'sine', 0.08, 0.06, 0.1); playTone(c, 660, 'triangle', 0.18, 0.14, 0.11); }
    },
    airhockey: { tap: c => playTone(c, 460, 'square', 0.04, 0, 0.07, 260) },
    carrom: { tap: c => { playNoise(c, 0.03, 1200, 'bandpass', 0.1, 0); playTone(c, 620, 'triangle', 0.04, 0, 0.08, 420); } },
    pool: { tap: c => { playNoise(c, 0.03, 1600, 'bandpass', 0.1, 0); playTone(c, 740, 'sine', 0.04, 0, 0.08, 380); } },
    chess: { tap: c => { playNoise(c, 0.035, 700, 'lowpass', 0.11, 0); playTone(c, 280, 'triangle', 0.045, 0, 0.09, 150); } },
    checkers: { tap: c => playTone(c, 360, 'triangle', 0.045, 0, 0.09, 220) },
    backgammon: { tap: c => { playNoise(c, 0.03, 950, 'bandpass', 0.09, 0); playTone(c, 400, 'triangle', 0.04, 0, 0.08, 250); } },
    domino: { tap: c => { playNoise(c, 0.025, 1900, 'bandpass', 0.1, 0); playTone(c, 820, 'triangle', 0.03, 0, 0.08, 520); } },
    ludo: { tap: c => playTone(c, 520, 'sine', 0.06, 0, 0.09, 760) },
    snakes: { tap: c => playTone(c, 440, 'sine', 0.06, 0, 0.08, 660) },
    cards: { tap: c => playNoise(c, 0.04, 1500, 'highpass', 0.09, 0) },
    uno: { tap: c => { playNoise(c, 0.04, 1700, 'highpass', 0.09, 0); playTone(c, 540, 'sine', 0.05, 0, 0.06, 700); } },
    trix: { tap: c => playNoise(c, 0.04, 1400, 'highpass', 0.09, 0) },
    skru: { tap: c => playNoise(c, 0.04, 1600, 'highpass', 0.09, 0) },
    tarneeb: { tap: c => playNoise(c, 0.04, 1300, 'highpass', 0.09, 0) },
    estimation: { tap: c => playNoise(c, 0.04, 1350, 'highpass', 0.09, 0) },
    oldmaid: { tap: c => playNoise(c, 0.04, 1450, 'highpass', 0.09, 0) },
    connect4: { tap: c => playTone(c, 300, 'sine', 0.07, 0, 0.1, 140) },
    xo: { tap: c => playTone(c, 580, 'triangle', 0.05, 0, 0.08, 420) },
    autobees: { tap: c => playTone(c, 490, 'triangle', 0.06, 0, 0.09, 640) }
  };

  window.GameSFX = {
    activeGame: 'default',
    setGame(id) { this.activeGame = id || 'default'; },
    play(gameId, kind) {
      const c = getCtx();
      if (!c) return;
      const g = gameId || this.activeGame;
      const p = PROFILES[g];
      if (p && typeof p[kind] === 'function') {
        try { p[kind](c); } catch (_) {}
        return;
      }
      if (kind === 'win') { [523, 659, 784, 1046].forEach((f, i) => playTone(c, f, 'triangle', 0.16, i * 0.08, 0.11)); }
      else if (kind === 'lose') { playTone(c, 260, 'sawtooth', 0.18, 0, 0.1, 160); }
      else { playTone(c, 560, 'sine', 0.05, 0, 0.08, 700); }
    }
  };

  // Colorful screen confetti with zero white flash (works BOTH online & offline!)
  let lastConfettiAt = 0;
  window.launchWinConfetti = function (opts) {
    const now = Date.now();
    if (now - lastConfettiAt < 700) return;
    lastConfettiAt = now;
    const colors = ['#f59e0b', '#10b981', '#38bdf8', '#f43f5e', '#a855f7', '#facc15', '#22d3ee'];
    // Pure lightweight CSS DOM confetti (NO full-screen canvas overlay — zero white flash or WebView lag!)
    try {
      let style = document.getElementById('eldConfettiStyle');
      if (!style) {
        style = document.createElement('style');
        style.id = 'eldConfettiStyle';
        style.textContent = '@keyframes eldConfFall{0%{transform:translate3d(0,-10vh,0) rotate(0deg);opacity:1}82%{opacity:1}100%{transform:translate3d(var(--dx,20px),102vh,0) rotate(var(--rot,540deg));opacity:0}}';
        document.head.appendChild(style);
      }
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:9998;overflow:hidden;';
      const frag = document.createDocumentFragment();
      const total = Math.min(34, (opts && opts.particleCount) ? Math.round(opts.particleCount * 0.35) : 30);
      for (let i = 0; i < total; i++) {
        const el = document.createElement('span');
        const col = colors[i % colors.length];
        const left = 4 + Math.random() * 92;
        const size = 7 + Math.random() * 6;
        const dur = 1.15 + Math.random() * 0.95;
        const delay = Math.random() * 0.25;
        const dx = (Math.random() - 0.5) * 160;
        const rot = (Math.random() > 0.5 ? 1 : -1) * (320 + Math.random() * 320);
        el.style.cssText = `position:absolute;top:-12px;left:${left.toFixed(1)}%;width:${size.toFixed(0)}px;height:${(i%3===0?size:size*0.55).toFixed(0)}px;background:${col};border-radius:${i%4===0?'50%':'2px'};--dx:${dx.toFixed(0)}px;--rot:${rot.toFixed(0)}deg;animation:eldConfFall ${dur.toFixed(2)}s ${delay.toFixed(2)}s cubic-bezier(.22,.61,.36,1) forwards;`;
        frag.appendChild(el);
      }
      box.appendChild(frag);
      document.body.appendChild(box);
      setTimeout(() => box.remove(), 2300);
    } catch (_) {}
  };
})(window);
