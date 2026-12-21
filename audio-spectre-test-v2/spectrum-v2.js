// Audio spectrum test V2 (/audio-spectre-test-v2/): the extracts as one player
// over a mirrored frequency analyser of light points, with a ripple that runs
// through it from right to left. Self-contained: it only
// reads a `.spectrum-v2` root, so script.js and the first test page (V1, kept
// as it was) are not touched.
//
// How it reads the sound. Each extract is decoded once on load (an
// OfflineAudioContext needs no gesture) and cut into a spectrogram: a 2048-point
// FFT every 1/60 s. So, as in V1, the spectrum runs whether the sound is on or
// off, in silence by default; with the sound off a clock stands in for the
// audio. Every frame the spectrogram is grouped into P.bands columns spaced on a
// log scale from 50 Hz (left) to 16 kHz (right), the way a real analyser lays
// out octaves. A tilt (dB per octave around 1 kHz, 4.5 as in most studio
// analysers) lifts the treble so a voice reads across the whole width rather
// than only in its low mids.
//
// How it draws. Each column is a stack of points mirrored up and down from the
// centre line, like an LED meter: the louder the band, the more points light
// above and below. The top point of a column fades in with the remainder, so
// the stack grows smoothly rather than in jumps. Columns rise at once and fall
// back over P.release ms. The centre line stays lit, dimly, so in the pauses
// the spectrum lies as a quiet row of points.
//
// The ripple. The columns react live, but not all at once: the rightmost column
// reads the sound first and each column to its left reads it a little later, up
// to P.ripple ms for the leftmost. So every word sets off a wave that runs
// through the spectrum from right to left while the columns bounce.
//
// The points use V1's point sprite (core plus short glow), added with
// 'lighter'. P.glow adds a soft halo per column, which adds up into a haze
// along the spectrum. Settings live in one object, P (window.stfSpectrum), which
// the page's settings panel changes live.
(() => {
  const player = document.querySelector('.spectrum-v2');
  if (!player) return;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const items = [...player.querySelectorAll('.extract')];
  const extracts = items.map((li) => ({
    src: li.querySelector('audio').getAttribute('src'),
    title: li.querySelector('.extract-title').innerHTML,
  }));
  if (!extracts.length) return;
  items.forEach((li) => li.querySelector('audio').removeAttribute('src'));

  const audio = new Audio();
  audio.preload = 'metadata';
  let index = 0;
  audio.src = extracts[0].src;

  const ui = document.createElement('div');
  ui.className = 'extract-ui';
  ui.innerHTML = `
    <div class="extract-controls">
      <button class="extract-sound" type="button" aria-label="Sound" aria-pressed="false">
        <svg class="icon-off" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 8.5h4L12 4v16l-5.5-4.5h-4z"/><path d="M15.5 9l5.5 6M21 9l-5.5 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
        <svg class="icon-on" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 8.5h4L12 4v16l-5.5-4.5h-4z"/><path d="M15.5 8.8a4.6 4.6 0 0 1 0 6.4M18.6 5.8a8.8 8.8 0 0 1 0 12.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
      </button>
      <button class="extract-next" type="button" aria-label="Next extract">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4v16l12-8zM17 4h3v16h-3z"/></svg>
      </button>
    </div>
    <canvas class="extract-spectrum" aria-hidden="true"></canvas>`;
  const now = document.createElement('p');
  now.className = 'extract-now';
  now.setAttribute('aria-live', 'polite');
  player.append(ui, now);
  player.classList.add('is-ready');

  const soundBtn = ui.querySelector('.extract-sound');
  const nextBtn = ui.querySelector('.extract-next');
  const canvas = ui.querySelector('canvas');
  const ctx2d = canvas.getContext('2d');
  const showTitle = () => { now.innerHTML = extracts[index].title; };
  showTitle();

  const REF_W = 1080; // distances below are in pixels of a 1080 x 600 frame
  const RATE = 60; // spectrogram frames per second
  const FFT = 2048;
  const F_LO = 50, F_HI = 16000; // the analyser's span, Hz
  const MAX_H = 240; // a column's half-height at full level, frame px
  const PITCH = 15; // frame px between the points of a column
  const SPAN = 0.92; // share of the width the columns cover
  const P = window.stfSpectrum = Object.assign({
    height: 1, // scales the columns' height
    sensitivity: 0, // dB added to every band
    floor: -72, // band level, dB, at which a column starts to rise
    range: 50, // dB from there to full height
    tilt: 4.5, // dB per octave around 1 kHz (lifts the treble)
    bands: 32, // number of columns
    release: 200, // ms for a column to fall back to a tenth
    ripple: 220, // ms for a reaction to travel from the right edge to the left
    lead: 0.02, // seconds the spectrum reads ahead of the clock
    glow: 0.35, // soft halo around each column (0 = the points' own glow only)
  }, window.stfSpectrum);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  // ---- FFT (radix-2, in place) ----
  const fftSetup = (n) => {
    const rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      rev[i] = r;
    }
    const cos = new Float32Array(n / 2), sin = new Float32Array(n / 2);
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(-2 * Math.PI * i / n); sin[i] = Math.sin(-2 * Math.PI * i / n); }
    return { rev, cos, sin };
  };
  const fft = (re, im, { rev, cos, sin }) => {
    const n = re.length;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2, step = n / size;
      for (let s = 0; s < n; s += size) {
        for (let k = 0; k < half; k++) {
          const c = cos[k * step], d = sin[k * step];
          const a = s + k, b = a + half;
          const tr = re[b] * c - im[b] * d, ti = re[b] * d + im[b] * c;
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
        }
      }
    }
  };

  // ---- Spectrogram, decoded once per file ----
  const spectra = new Map(); // src -> { frames: Float32Array[] (power per bin), sr, duration }
  const analyse = async (src) => {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) return;
    const data = await (await fetch(src)).arrayBuffer();
    const decoded = await new Promise((res, rej) => {
      const p = new OAC(1, 1, 44100).decodeAudioData(data, res, rej);
      if (p && p.then) p.then(res, rej);
    });
    const sr = decoded.sampleRate;
    const chans = [...Array(decoded.numberOfChannels)].map((_, c) => decoded.getChannelData(c));
    const pcm = new Float32Array(decoded.length);
    chans.forEach((ch) => { for (let n = 0; n < pcm.length; n++) pcm[n] += ch[n] / chans.length; });
    const setup = fftSetup(FFT);
    const win = new Float32Array(FFT);
    let wsum = 0;
    for (let n = 0; n < FFT; n++) { win[n] = 0.5 - 0.5 * Math.cos(2 * Math.PI * n / (FFT - 1)); wsum += win[n]; }
    const norm = 2 / (wsum * wsum); // a full-scale sine reads 0 dB
    const hop = sr / RATE;
    const count = Math.ceil(pcm.length / hop);
    const frames = [];
    const re = new Float32Array(FFT), im = new Float32Array(FFT);
    for (let f = 0; f < count; f++) {
      // Each frame is centred on its moment, so the spectrum is not late.
      const start = Math.round(f * hop) - FFT / 2;
      for (let n = 0; n < FFT; n++) {
        const s = pcm[start + n];
        re[n] = s === undefined ? 0 : s * win[n];
        im[n] = 0;
      }
      fft(re, im, setup);
      const pow = new Float32Array(FFT / 2);
      for (let b = 0; b < FFT / 2; b++) pow[b] = (re[b] * re[b] + im[b] * im[b]) * norm;
      frames.push(pow);
      if (f % 120 === 119) await new Promise((r) => setTimeout(r)); // keep the page responsive
    }
    spectra.set(src, { frames, sr, duration: decoded.duration });
  };
  [...new Set(extracts.map((x) => x.src))].forEach((src) => analyse(src).catch(() => {}));

  // ---- Bands: log-spaced columns, rebuilt when P.bands changes ----
  let B = 0, fc, binLo, binHi, levels, baseX;
  const setBands = (sr) => {
    B = Math.round(P.bands);
    const hz = sr / FFT;
    const edges = Array.from({ length: B + 1 }, (_, i) => F_LO * (F_HI / F_LO) ** (i / B));
    fc = new Float32Array(B); binLo = new Int32Array(B); binHi = new Int32Array(B);
    for (let b = 0; b < B; b++) {
      fc[b] = Math.sqrt(edges[b] * edges[b + 1]);
      binLo[b] = Math.ceil(edges[b] / hz);
      binHi[b] = Math.min(FFT / 2 - 1, Math.ceil(edges[b + 1] / hz) - 1);
    }
    levels = new Float32Array(B);
    baseX = Array.from({ length: B }, (_, i) => ((i + 0.5) / B - 0.5) * REF_W * SPAN);
  };
  setBands(44100);
  let bandSr = 44100;

  // The level of each band, 0 to 1, at the clock less its share of the ripple
  // (none on the right, P.ripple on the left). A band narrower than one FFT
  // bin (the lowest ones) reads the spectrum between the two nearest bins.
  const target = new Float32Array(256);
  const readBands = () => {
    const s = spectra.get(extracts[index].src);
    target.fill(0);
    if (!s || (slide && slide.phase === 'out')) return;
    if (s.sr !== bandSr) { bandSr = s.sr; setBands(s.sr); }
    const hz = s.sr / FFT;
    for (let b = 0; b < B; b++) {
      const late = (P.ripple / 1000) * (B - 1 - b) / Math.max(1, B - 1);
      const pow = s.frames[Math.round((clock + P.lead - late) * RATE)];
      if (!pow) continue;
      let p;
      if (binHi[b] >= binLo[b]) {
        p = 0;
        for (let k = binLo[b]; k <= binHi[b]; k++) p += pow[k];
        p /= binHi[b] - binLo[b] + 1;
      } else {
        const x = fc[b] / hz, k = Math.floor(x), t = x - k;
        p = pow[k] * (1 - t) + pow[k + 1] * t;
      }
      const db = 10 * Math.log10(p + 1e-12) + P.tilt * Math.log2(fc[b] / 1000) + P.sensitivity;
      target[b] = clamp((db - P.floor) / P.range, 0, 1);
    }
  };

  // ---- Sound ----
  // Web Audio, set up on the first press: browsers only start it after a
  // gesture. The gain fades the sound in and out on Next.
  let audioCtx, gain;
  const setUpAudio = () => {
    if (audioCtx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = new AC();
    gain = audioCtx.createGain();
    audioCtx.createMediaElementSource(audio).connect(gain);
    gain.connect(audioCtx.destination);
  };
  const rampGain = (to, seconds) => {
    if (!gain) return;
    const t = audioCtx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(gain.gain.value, t);
    gain.gain.linearRampToValueAtTime(to, t + seconds);
  };

  let soundOn = false;
  let clock = 0; // seconds into the current extract
  const setSound = (on) => {
    soundOn = on;
    soundBtn.classList.toggle('is-on', on);
    soundBtn.setAttribute('aria-pressed', String(on));
  };
  const playFrom = async (t) => {
    try {
      if (audioCtx) await audioCtx.resume();
      if (audio.readyState < 1) {
        await new Promise((res) => audio.addEventListener('loadedmetadata', res, { once: true }));
      }
      audio.currentTime = t;
      if (gain) gain.gain.setValueAtTime(0, audioCtx.currentTime);
      await audio.play();
      rampGain(1, 0.15);
    } catch {
      setSound(false);
    }
  };

  soundBtn.addEventListener('click', () => {
    setUpAudio();
    setSound(!soundOn);
    if (slide && slide.phase === 'out') {
      if (!soundOn) audio.pause();
      return;
    }
    if (soundOn) playFrom(clock);
    else { clock = audio.currentTime; audio.pause(); }
  });

  // Next, as in V1: the spectrum slides left and fades with the sound and the
  // title (0.3s), then the next extract's spectrum glides in from the right
  // (0.7s) and its title rises in.
  let slide = null, visible = true;
  const swap = () => {
    clock = 0;
    audio.src = extracts[index].src;
    showTitle();
    now.classList.remove('is-leaving', 'is-entering');
    void now.offsetWidth;
    now.classList.add('is-entering');
    if (soundOn) playFrom(0);
  };
  const advance = () => {
    index = (index + 1) % extracts.length;
    if (calm.matches || !visible) { swap(); return; }
    if (!slide || slide.phase === 'in') {
      slide = { phase: 'out', t0: performance.now(), x0: slideX, a0: slideA };
      if (soundOn) rampGain(0, OUT / 1000);
      now.classList.remove('is-entering');
      now.classList.add('is-leaving');
    }
  };
  nextBtn.addEventListener('click', advance);
  audio.addEventListener('ended', () => { if (soundOn) advance(); });

  const smoothstep = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const bezier = (x1, y1, x2, y2) => (t) => {
    const at = (s, a, b) => 3 * (1 - s) * (1 - s) * s * a + 3 * (1 - s) * s * s * b + s * s * s;
    let lo = 0, hi = 1, s = t;
    for (let n = 0; n < 24; n++) {
      s = (lo + hi) / 2;
      if (at(s, x1, x2) < t) lo = s; else hi = s;
    }
    return at(s, y1, y2);
  };
  const easeFade = bezier(0.42, 0, 0.58, 1);
  const easeDrift = bezier(0.25, 0.46, 0.45, 0.94);
  const easeAway = bezier(0.55, 0.085, 0.68, 0.53);
  const OUT = 300, IN = 700, SLIDE = 140;
  let slideX = 0, slideA = 1;
  const updateSlide = (t) => {
    const p = Math.min(1, (t - slide.t0) / (slide.phase === 'out' ? OUT : IN));
    if (slide.phase === 'out') {
      slideX = slide.x0 + (-SLIDE - slide.x0) * easeAway(p);
      slideA = slide.a0 * (1 - easeFade(p));
      if (p === 1) { swap(); slide = { phase: 'in', t0: t }; }
    } else {
      slideX = SLIDE * (1 - easeDrift(p));
      slideA = easeFade(p);
      if (p === 1) slide = null;
    }
  };
  // Columns fade out past the canvas's edges (as they slide off).
  const edgeFade = (u) => smoothstep(Math.min(u, 1 - u), 0, 0.03) ** 2;

  // ---- Motion: rise at once, fall over P.release ----
  const step = (dt, t) => {
    if (Math.round(P.bands) !== B) setBands(bandSr);
    readBands();
    const keep = Math.pow(0.1, (dt * 1000) / P.release);
    for (let b = 0; b < B; b++) {
      const x = target[b];
      levels[b] = x > levels[b] ? x : x + (levels[b] - x) * keep;
    }
  };

  // ---- Drawing ----
  // The point: V1's sprite without its wide halo (core plus short glow). The
  // halo is one soft sprite per column, stretched over the column's height.
  let dot, dotR, halo, haloR, dpr = 1, k = 1;
  const makeSprites = () => {
    const coreR = Math.max(1.1 * dpr, 2.1 * k);
    dotR = Math.ceil(coreR * 5);
    dot = document.createElement('canvas');
    dot.width = dot.height = dotR * 2;
    let g = dot.getContext('2d');
    const c = coreR / dotR;
    let grad = g.createRadialGradient(dotR, dotR, 0, dotR, dotR, dotR);
    grad.addColorStop(0, 'rgb(244 244 242 / 1)');
    grad.addColorStop(c * 0.85, 'rgb(244 244 242 / 1)');
    grad.addColorStop(c * 1.15, 'rgb(244 244 242 / 0.28)');
    grad.addColorStop(c * 2.2, 'rgb(244 244 242 / 0.07)');
    grad.addColorStop(1, 'rgb(244 244 242 / 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, dotR * 2, dotR * 2);
    haloR = 64;
    halo = document.createElement('canvas');
    halo.width = halo.height = haloR * 2;
    g = halo.getContext('2d');
    grad = g.createRadialGradient(haloR, haloR, 0, haloR, haloR, haloR);
    for (let j = 0; j <= 8; j++) {
      const d = j / 8;
      grad.addColorStop(d, `rgb(244 244 242 / ${Math.exp(-((d * 3) ** 2) / 2)})`);
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, haloR * 2, haloR * 2);
  };

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    k = canvas.width / REF_W;
    makeSprites();
    draw();
  };

  const draw = () => {
    if (!dot) return;
    const W = canvas.width, H = canvas.height, cy = H / 2;
    const steps = Math.floor(MAX_H / PITCH); // points above (and below) the centre at full height
    const pitch = PITCH * k;
    ctx2d.globalCompositeOperation = 'source-over';
    ctx2d.globalAlpha = 1;
    ctx2d.clearRect(0, 0, W, H);
    ctx2d.globalCompositeOperation = 'lighter';
    const colW = (REF_W * SPAN / B) * k;
    for (let b = 0; b < B; b++) {
      const x = W / 2 + (baseX[b] + slideX) * k;
      const fade = edgeFade(clamp(x / W, 0, 1)) * slideA;
      if (fade <= 0.002) continue;
      const n = levels[b] * P.height * steps; // lit points each side, fractional
      // The halo: a soft glow over the column's lit height.
      if (P.glow > 0 && n > 0.2) {
        const hh = n * pitch + colW * 0.9;
        ctx2d.globalAlpha = 0.3 * P.glow * fade * Math.min(1, n / 3);
        ctx2d.drawImage(halo, x - colW * 0.9, cy - hh, colW * 1.8, hh * 2);
      }
      // The centre point, dim at rest, full once the band sounds.
      ctx2d.globalAlpha = fade * (0.45 + 0.55 * Math.min(1, n));
      ctx2d.drawImage(dot, x - dotR, cy - dotR);
      const full = Math.floor(n);
      for (let j = 1; j <= Math.min(steps, Math.ceil(n)); j++) {
        // The top point fades in with the remainder, so the stack grows smoothly.
        const a = (j <= full ? 1 : n - full) * fade;
        if (a <= 0.002) continue;
        ctx2d.globalAlpha = a;
        ctx2d.drawImage(dot, x - dotR, cy - j * pitch - dotR);
        ctx2d.drawImage(dot, x - dotR, cy + j * pitch - dotR);
      }
    }
  };

  let raf = 0, prev = 0;
  const loop = (t) => {
    const dt = prev ? Math.min(t - prev, 100) / 1000 : 0;
    prev = t;
    if (soundOn && !audio.paused) {
      const late = audioCtx && audioCtx.outputLatency > 0 ? Math.min(audioCtx.outputLatency, 0.5) : 0;
      clock = Math.max(0, audio.currentTime - late);
    } else if (!slide || slide.phase === 'in') clock += dt;
    const s = spectra.get(extracts[index].src);
    if (!soundOn && !slide && s && clock >= s.duration) advance();
    if (slide) updateSlide(t);
    step(dt, t);
    draw();
    raf = visible ? requestAnimationFrame(loop) : 0;
  };
  const start = () => { if (!raf) { prev = 0; raf = requestAnimationFrame(loop); } };

  new ResizeObserver(resize).observe(canvas);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) start();
    }).observe(canvas);
  }
  start();
})();
