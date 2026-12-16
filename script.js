// Enhancement only: the site is complete with this file absent. The homepage's
// covers sit in a row that scrolls sideways, the quotes stack, and the contact
// overlay simply opens.

// No right-click "Save image" on any image (styles.css also turns off dragging
// and the iOS long-press menu).
document.addEventListener('contextmenu', (event) => {
  if (event.target instanceof HTMLImageElement) event.preventDefault();
});

// Phones (styles.css, below 46rem) and reduced motion.
const phone = window.matchMedia('(max-width: 46rem)');
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

// The homepage's carousel of episode covers. One float, `pos`, is the
// carousel's whole state: the cover nearest to it is centred. Every cover is
// drawn from its signed distance `d` to `pos`, so dragging, gliding and
// snapping are all just `pos` changing. It loops: distances wrap, so the last
// cover sits beside the first.
//
// Motion is a damped spring rather than a timed curve. A spring starts from
// whatever speed the covers already have, so a flick hands its momentum
// straight to the glide and an interrupted glide never jerks; and, slightly
// under-damped, it passes the cover by a hair and settles back onto it.
(() => {
  const root = document.querySelector('.carousel');
  if (!root) return;
  const stage = root.querySelector('.carousel-stage');
  const slides = [...stage.children];
  const captionBox = root.querySelector('.carousel-captions');
  const n = slides.length;
  const reduce = calm.matches;

  // Caption per slide, moved out of the slide into the shared block.
  const captions = slides.map((slide) => {
    const c = slide.querySelector('.caption');
    captionBox.appendChild(c);
    return c;
  });

  // Shape of the fan. A cover shrinks by SCALE per step away from the centre,
  // and its centre sits at S * REACH * (1 - EASE^a), so outer covers tuck behind
  // the inner ones and only a sliver of each shows.
  const SCALE = 0.8, REACH = 2.4, EASE = 0.8, FADE_FROM = 3.6, FADE_TO = 5;

  // HOLD: how long a cover rests, once settled, before autoplay moves on.
  const HOLD = 6000;

  // Springs. OMEGA sets the speed (higher is quicker); DAMPING below 1 lets the
  // covers overshoot, measured from rest: 0.863 passes the cover by 0.4% of a
  // step, 0.81 by 1.2%. Autoplay is the slower, calmer of the two; a gesture
  // answers the hand more briskly and lands with a touch more give.
  const SPRING_AUTO = { omega: 7.5, damping: 0.863 };
  const SPRING_HAND = { omega: 10, damping: 0.81 };
  // A slow gesture settles with no bounce at all: the same speed, critically
  // damped. Only a fast one (past FAST, below) earns SPRING_HAND's 1.2%.
  const SPRING_SOFT = { omega: 10, damping: 1 };
  // While a trackpad swipe is under way the covers follow it continuously on
  // a stiff spring that only smooths the events, never steering to a cover.
  const SPRING_FOLLOW = { omega: 30, damping: 1, follow: true };

  // A gesture can travel as many covers as it likes, but always lands on one.
  // Leaving the cover you are on is easy: STEP (a fraction of a cover) or a
  // quick flick is enough, and short of that the covers spring back. Every
  // cover after that has to be earned: the gesture must pass the halfway
  // point to it, so a swipe meant for one cover does not slip into a second.
  // THROW is how far a release's speed carries, in seconds of that speed.
  // Going past more than one cover takes speed: below FAST (covers per
  // second) a release does not throw and a trackpad swipe moves one cover at
  // most, however long its inertia runs. A slow drag still lands wherever the
  // hand took it.
  const STEP = 0.15, FLICK = 0.6, THROW = 0.1, FAST = 3;

  // Whole covers travelled for a gesture that has gone `i` covers (signed).
  const stepsFor = (i) => {
    const a = Math.abs(i);
    return a < STEP ? 0 : Math.sign(i) * Math.max(1, Math.round(a));
  };

  let S = stage.clientHeight;
  let pos = 0, vel = 0, target = 0, spring = null, running = false;
  let active = -1, timer = 0, dragging = false;

  // Entrance. Every cover waits, stacked and invisible behind the centre one,
  // until the homepage's own entrance reaches the carousel (ENTRANCE_AT, the
  // beat styles.css gives the tagline's next block: 1.85s on arrival, after the
  // wordmark, and 0.4s back on the page later in the visit) and a quarter of it
  // is in view. Then they fan out to their places, the centre first and each
  // step outward INTRO_STAGGER behind, on a long ease-out; the caption follows
  // as they land. Gestures and autoplay wait for the fan to open (`ready`).
  const INTRO_DUR = 1100, INTRO_STAGGER = 60, INTRO_FADE = 500, CAPTION_AT = 550;
  const ENTRANCE_AT = reduce ? 0 : document.documentElement.classList.contains('is-return') ? 400 : 1850;
  let introT0 = -1, introOn = !reduce, ready = false, captionsOn = false;
  const easeOutQuint = (t) => 1 - Math.pow(1 - t, 5);
  const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  const mod = (v) => ((v % n) + n) % n;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const dist = (i) => mod(i - pos + n / 2) - n / 2; // signed, -n/2 .. n/2

  function draw() {
    const now = performance.now();
    slides.forEach((slide, i) => {
      const d = dist(i);
      const a = Math.abs(d);
      let x = Math.sign(d) * S * REACH * (1 - Math.pow(EASE, a));
      let op = 1 - clamp((a - FADE_FROM) / (FADE_TO - FADE_FROM), 0, 1);
      let y = 0;
      if (introOn) {
        // Before the entrance starts introT0 is -1 and everything sits at 0.
        const t = introT0 < 0 ? 0 : now - introT0 - Math.round(a) * INTRO_STAGGER;
        const p = easeOutQuint(clamp(t / INTRO_DUR, 0, 1));
        x *= p;
        y = (1 - p) * 6; // the site's 0.375rem drift
        op *= easeInOut(clamp(t / INTRO_FADE, 0, 1));
      }
      slide.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) scale(${Math.pow(SCALE, a).toFixed(4)})`;
      slide.style.opacity = op.toFixed(3);
      slide.style.zIndex = String(1000 - Math.round(a * 20));
      slide.style.visibility = op === 0 ? 'hidden' : 'visible';
    });
    // The caption follows where the covers are going, not where they are, so
    // it changes the moment a glide starts and the overshoot cannot flick it.
    setCaption(mod(Math.round(spring ? target : pos)));
  }

  function setCaption(i) {
    if (!captionsOn || i === active) return;
    active = i;
    captions.forEach((c, j) => c.classList.toggle('is-active', j === active));
    slides.forEach((sl, j) => sl.classList.toggle('is-active', j === active));
  }

  function introFrame() {
    draw();
    const total = INTRO_DUR + Math.ceil(FADE_TO) * INTRO_STAGGER;
    if (performance.now() - introT0 < total) { requestAnimationFrame(introFrame); return; }
    introOn = false; ready = true;
    draw();
    schedule();
  }

  function start() {
    if (introT0 >= 0) return;
    introT0 = performance.now();
    if (reduce) {
      // Under reduced motion the fan is simply there, faded in.
      root.style.opacity = '';
      root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, easing: 'ease-in-out' });
      ready = captionsOn = true;
      draw();
      return;
    }
    requestAnimationFrame(introFrame);
    setTimeout(() => { captionsOn = true; draw(); }, CAPTION_AT);
  }

  // One frame loop, stepping the spring in small fixed slices so it behaves
  // the same at 60Hz and 120Hz and survives a dropped frame.
  let last = 0;
  function frame(now) {
    if (!spring) { running = false; return; }
    const dt = Math.min(0.05, (now - last) / 1000 || 1 / 60);
    last = now;
    const { omega, damping } = spring;
    const h = 1 / 480;
    for (let t = 0; t < dt; t += h) {
      const acc = -omega * omega * (pos - target) - 2 * damping * omega * vel;
      vel += acc * h;
      pos += vel * h;
    }
    // Settled once within a fraction of a pixel and all but still, so the
    // 6s hold starts when the eye sees the cover stop, not after the tail.
    if (Math.abs(pos - target) < 0.001 && Math.abs(vel) < 0.01) {
      pos = target; vel = 0; spring = null;
      draw();
      running = false;
      schedule();
      return;
    }
    draw();
    requestAnimationFrame(frame);
  }

  function go(to, preset = SPRING_HAND, v = vel, instant = false) {
    clearTimeout(timer);
    if (reduce) { jump(to, instant); return; }
    target = to;
    vel = clamp(v, -6, 6);
    // A critically damped spring can still pass its target if it starts
    // towards it with more speed than omega times the distance left; cap it
    // so "no bounce" holds for every release. Speed away from the target is
    // kept: the covers ease to a halt and come back, without a jolt.
    if (preset.damping >= 1 && !preset.follow && Math.sign(vel) === Math.sign(to - pos)) {
      const cap = preset.omega * Math.abs(to - pos) * 0.9;
      vel = clamp(vel, -cap, cap);
    }
    spring = preset;
    draw();
    if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); }
  }

  // Reduced motion: no sliding. The covers and caption dip out, the carousel
  // jumps, and they come back up: a crossfade, run with the Web Animations API
  // because the site's global reduced-motion rule cuts CSS transitions. Only
  // whole covers: the lean of a short swipe is skipped. Presses that land
  // mid-fade just move the destination.
  let fading = null;
  function jump(to, instant) {
    if (to !== Math.round(to)) return;
    target = to;
    if (fading) return;
    if (instant || mod(to) === mod(Math.round(pos))) { pos = to; vel = 0; draw(); return; }
    const els = [stage, captionBox];
    fading = els.map((el) => el.animate([{ opacity: 1 }, { opacity: 0 }],
      { duration: 180, easing: 'ease-in', fill: 'forwards' }));
    fading[0].finished.then(() => {
      pos = target; vel = 0;
      draw();
      els.forEach((el, k) => {
        fading[k].cancel();
        el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 360, easing: 'ease-out' });
      });
      fading = null;
    });
  }

  // End of a gesture: spring to cover `to`, carrying speed `v`. The spring is
  // softened to match that speed, so the handover neither brakes nor kicks:
  // the covers coast on into the cover and settle, with no stop and restart.
  function land(to, preset, v, instant = false) {
    const d = Math.abs(to - pos);
    const omega = d > 0.01 && Math.sign(v) === Math.sign(to - pos)
      ? clamp(2 * preset.damping * Math.abs(v) / d, 6, preset.omega) : preset.omega;
    go(to, { ...preset, omega }, v, instant);
  }

  // Stop the spring where it is, for the hand to take over.
  function hold() { spring = null; vel = 0; clearTimeout(timer); }

  // Autoplay: rest, then move one cover. Paused under the pointer, during a
  // drag, while the tab is hidden and while the covers are not in view;
  // never runs under reduced motion. The fan can open with only its top
  // peeking above the fold, so autoplay waits until most of the covers
  // (IN_VIEW of the stage) are on screen: the reader meets the first
  // episode, not whichever one the carousel had cycled to while they read
  // the tagline. Each return into view starts a fresh HOLD.
  const IN_VIEW = 0.6;
  let inView = !('IntersectionObserver' in window);
  if (!inView) {
    new IntersectionObserver(([en]) => {
      const was = inView;
      inView = en.intersectionRatio >= IN_VIEW;
      if (inView !== was) schedule();
    }, { threshold: [0, IN_VIEW] }).observe(stage);
  }
  function schedule() {
    clearTimeout(timer);
    if (reduce || !ready || dragging || spring || document.hidden || !inView) return;
    timer = setTimeout(() => go(Math.round(pos) + 1, SPRING_AUTO, 0), HOLD);
  }

  // Drag: the covers track the pointer one to one (the centre cover moves
  // under the finger), as far as it goes. On release the pointer's speed is
  // projected a short way ahead and the covers spring to the cover that
  // lands on, carrying that speed.
  let startX = 0, startPos = 0, lastX = 0, lastT = 0, dragVel = 0, moved = 0;
  const pxPerCover = () => S * REACH * (1 - EASE);

  stage.addEventListener('pointerdown', (e) => {
    if (!ready || (e.pointerType === 'mouse' && e.button !== 0)) return;
    hold();
    // Press: the fan gives slightly under the hand (CSS, .is-pressed).
    if (!reduce) stage.classList.add('is-pressed');
    dragging = true; moved = 0; dragVel = 0;
    startX = lastX = e.clientX; startPos = pos; lastT = performance.now();
    stage.classList.add('is-dragging');
  });
  stage.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const now = performance.now();
    const dx = e.clientX - startX;
    moved = Math.max(moved, Math.abs(dx));
    // Capture only once it is a drag: a captured pointer's click lands on the
    // stage, not on the cover's link, and a plain click must reach the link.
    if (moved > 5 && !stage.hasPointerCapture(e.pointerId)) stage.setPointerCapture(e.pointerId);
    pos = startPos - dx / pxPerCover();
    const dt = Math.max(1, now - lastT);
    dragVel = 0.75 * dragVel + 0.25 * (-(e.clientX - lastX) / pxPerCover() / dt * 1000); // covers per second
    lastX = e.clientX; lastT = now;
    draw();
  });
  const release = () => {
    if (!dragging) return;
    dragging = false;
    stage.classList.remove('is-dragging', 'is-pressed');
    // A pointer that stopped before letting go has no speed left to hand on.
    if (performance.now() - lastT > 80) dragVel = 0;
    const base = Math.round(startPos);
    const thrown = Math.abs(dragVel) > FAST ? clamp(dragVel, -6, 6) * THROW : 0;
    let steps = stepsFor(pos + thrown - base);
    if (!steps && Math.abs(dragVel) > FLICK) steps = Math.sign(dragVel);
    const to = base + steps;
    // Speed pointing away from the cover chosen (a flick back) is dropped, so
    // the covers never lurch the wrong way first.
    land(to, Math.abs(dragVel) > FAST ? SPRING_HAND : SPRING_SOFT,
      Math.sign(dragVel) === Math.sign(to - pos) ? dragVel : 0, true);
  };
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);

  // A click on the centre cover follows its link to the episode page. A click
  // on a side cover brings it to the centre instead, and a drag never clicks.
  stage.addEventListener('click', (e) => {
    const li = e.target.closest('.slide');
    if (!li) return;
    if (!ready || moved > 5) { e.preventDefault(); return; }
    const d = dist(slides.indexOf(li));
    if (Math.abs(d) > 0.5) { e.preventDefault(); go(Math.round(pos + d), SPRING_AUTO); }
  });

  // Trackpad swipes. While the swipe runs, the covers follow it smoothly and
  // freely, through as many covers as it carries, never steering to one on
  // the way (steering to each cover in turn made a long swipe brake at every
  // cover and set off again). The landing is chosen once: when a fast swipe's
  // inertia has died down, or when a slow one ends. The covers then spring to
  // that cover with the speed they already have, and the rest of the inertia
  // is ignored. Short of STEP they spring back. Below FAST a swipe moves one
  // cover at most.
  let wheelIdle = 0, wheelActive = false, wheelBase = 0, wheelAcc = 0;
  let wheelT = 0, wheelSpeed = 0, wheelFast = false, wheelDone = false;
  const LAND = 1.5; // covers per second: a fast swipe lands once it slows to this
  function wheelLand(dir) {
    wheelDone = true;
    let steps = stepsFor(wheelAcc + (wheelFast ? dir * wheelSpeed * THROW : 0));
    if (!wheelFast) steps = clamp(steps, -1, 1);
    const to = wheelBase + steps;
    land(to, wheelFast ? SPRING_HAND : SPRING_SOFT, vel);
  }
  stage.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault();
    if (!ready) return;
    clearTimeout(wheelIdle);
    wheelIdle = setTimeout(() => {
      wheelActive = false;
      if (!wheelDone) wheelLand(0);
    }, 160);
    const now = performance.now();
    const delta = e.deltaX / (S * 1.5);
    const fresh = !wheelActive;
    if (fresh) { wheelT = now - 16; wheelSpeed = 0; }
    // Smoothed speed, so a single large event does not count as fast.
    wheelSpeed = 0.7 * wheelSpeed + 0.3 * Math.abs(delta) / Math.max(8, now - wheelT) * 1000;
    wheelT = now;
    // A new swipe: a first event, or fingers speeding up again after landing.
    if (fresh || (wheelDone && wheelSpeed > FAST)) {
      wheelActive = true; wheelDone = false; wheelAcc = 0;
      wheelFast = wheelSpeed > FAST;
      wheelBase = Math.round(spring ? target : pos);
      clearTimeout(timer);
    }
    if (wheelDone) return; // the tail of inertia after landing
    if (wheelSpeed > FAST) wheelFast = true;
    wheelAcc += delta;
    // A slow swipe's surplus is not banked, so turning back answers at once.
    if (!wheelFast) wheelAcc = clamp(wheelAcc, -1.4, 1.4);
    if (wheelFast && wheelSpeed < LAND) { wheelLand(Math.sign(delta)); return; }
    go(wheelBase + wheelAcc, SPRING_FOLLOW);
  }, { passive: false });

  root.addEventListener('keydown', (e) => {
    if (!ready) return;
    const from = Math.round(spring || fading ? target : pos);
    if (e.key === 'ArrowRight') { e.preventDefault(); go(from + 1, SPRING_SOFT); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(from - 1, SPRING_SOFT); }
    // Enter on the carousel itself opens the centre cover's episode.
    if (e.key === 'Enter' && e.target === root) location.href = slides[mod(from)].querySelector('a').href;
  });

  document.addEventListener('visibilitychange', schedule);
  addEventListener('resize', () => { S = stage.clientHeight; draw(); });
  stage.addEventListener('dragstart', (e) => e.preventDefault());

  draw();
  if (reduce) root.style.opacity = '0';
  const begin = () => setTimeout(start, Math.max(0, ENTRANCE_AT - performance.now()));
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      if (entries.some((en) => en.isIntersecting)) { io.disconnect(); begin(); }
    }, { threshold: 0.25 });
    io.observe(root);
  } else {
    begin();
  }
})();

// Quotes at the end of every episode page. Without this they stack; with it they share one
// spot and rotate. Each bar's fill animation (styles.css) is the timer: when the
// active one finishes, the next quote comes up, so hover, focus and reduced motion
// pause or stop the rotation from CSS alone.
const quoteBlock = document.querySelector('.quotes');
const quotes = quoteBlock ? quoteBlock.querySelectorAll('.quote') : [];

if (quotes.length > 1) {
  // The quotes go in a track. On desktop it stacks them in one grid cell; on a
  // phone (styles.css) it is a row that scrolls sideways and snaps to each one.
  const track = document.createElement('div');
  track.className = 'quotes-track';
  quotes[0].before(track);
  track.append(...quotes);

  const nav = document.createElement('div');
  nav.className = 'quotes-nav';

  const dots = [...quotes].map((quote, i) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'quote-dot';
    dot.setAttribute('aria-label', `Quote ${i + 1} of ${quotes.length}`);
    dot.addEventListener('click', () => showQuote(i));
    dot.addEventListener('animationend', () => showQuote((i + 1) % quotes.length));
    nav.append(dot);
    return dot;
  });

  let current = 0;

  const markQuote = (index) => {
    current = index;
    quotes.forEach((quote, i) => quote.classList.toggle('is-active', i === index));
    dots.forEach((dot, i) => {
      dot.classList.toggle('is-active', i === index);
      dot.setAttribute('aria-current', i === index);
    });
  };

  // Where the track scrolls (phones), bring the quote into view too. On desktop
  // the track does not scroll, so this does nothing.
  const showQuote = (index) => {
    markQuote(index);
    track.scrollTo({ left: index * track.clientWidth, behavior: calm.matches ? 'auto' : 'smooth' });
  };

  // A swipe moves the bars: once the scroll settles, the quote in view becomes
  // the active one and its bar starts over.
  let settle;
  track.addEventListener('scroll', () => {
    clearTimeout(settle);
    settle = setTimeout(() => {
      const index = Math.round(track.scrollLeft / track.clientWidth);
      if (index !== current) markQuote(index);
    }, 120);
  }, { passive: true });

  // .is-starting holds the transitions off for the first frame, so the quotes
  // that were stacked a moment ago drop out instantly instead of fading away.
  quoteBlock.classList.add('is-rotating', 'is-starting');
  quoteBlock.append(nav);
  showQuote(0);
  requestAnimationFrame(() => requestAnimationFrame(() => quoteBlock.classList.remove('is-starting')));

  // The block rises in the first time it comes into view, and the rotation
  // waits for that (.is-waiting holds the bar's fill in styles.css). Under
  // reduced motion it is simply there.
  if (!calm.matches && 'IntersectionObserver' in window) {
    quoteBlock.classList.add('is-waiting');
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      quoteBlock.classList.replace('is-waiting', 'is-entering');
      observer.disconnect();
    }, { threshold: 0.25 });
    observer.observe(quoteBlock);
  }
}

// Audience figures on the homepage. Each number counts up from 0 the first time
// the block comes into view, 150ms after the one before (matching the fade in
// styles.css), and eases out so it slows into its final value like an odometer
// settling. The page already holds the final values, so with JS off or reduced
// motion they are simply there.
const audience = document.querySelector('.audience');

if (audience && !calm.matches && 'IntersectionObserver' in window) {
  const COUNT_DURATION = 1800;
  const COUNT_STAGGER = 150;
  const countEase = (t) => 1 - (1 - t) ** 4;
  const counters = [...audience.querySelectorAll('.stat-count')];

  // The digits go in .stat-num, thousands split by a no-break space (10 000)
  // so the number never wraps, and the unit in .stat-unit, which styles.css
  // sets smaller.
  const show = (el, n) => {
    el.querySelector('.stat-num').textContent = String(n).replace(/\B(?=(\d{3})+$)/g, '\u00A0');
    el.querySelector('.stat-unit').textContent = el.dataset.suffix || '';
  };

  const runCounter = (el) => {
    const to = Number(el.dataset.count);
    let t0 = null;
    const step = (now) => {
      if (t0 === null) t0 = now;
      const t = Math.min(1, (now - t0) / COUNT_DURATION);
      show(el, t < 1 ? Math.round(to * countEase(t)) : to);
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  audience.classList.add('is-waiting');
  counters.forEach((el) => show(el, 0));

  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    audience.classList.replace('is-waiting', 'is-entering');
    counters.forEach((el, i) => setTimeout(() => runCounter(el), i * COUNT_STAGGER));
  }, { threshold: 0.4 });
  observer.observe(audience);
}

// Institution logos on the homepage. They wait hidden and come in one after
// another (styles.css) the first time the row comes into view. A row scrolled
// past too fast to be seen comes in anyway, so it is never left hidden above
// the reader. With JS off or reduced motion they are simply there.
const logoRow = document.querySelector('.institutions-logos');

if (logoRow && !calm.matches && 'IntersectionObserver' in window) {
  // Each logo gets a blurred copy laid over it (.logo-ghost in styles.css),
  // which fades out as the logo fades in, so the logo comes into focus. The
  // copies are decorative and go once they have faded.
  for (const img of logoRow.querySelectorAll('li > a > img')) {
    const ghost = img.cloneNode();
    ghost.className = 'logo-ghost';
    ghost.alt = '';
    ghost.setAttribute('aria-hidden', 'true');
    img.parentElement.after(ghost);
  }
  logoRow.addEventListener('animationend', (event) => {
    if (event.target.classList.contains('logo-ghost')) event.target.remove();
  });
  logoRow.classList.add('is-waiting');
  const observer = new IntersectionObserver((entries) => {
    const entry = entries[0];
    if (!entry.isIntersecting && entry.boundingClientRect.top > 0) return;
    observer.disconnect();
    logoRow.classList.replace('is-waiting', 'is-entering');
  }, { threshold: 0.3 });
  observer.observe(logoRow);
}

// About statement. Below the fold at load (styles.css runs it on its own
// otherwise) it waits hidden and rises in as it scrolls into view. One scrolled
// past too fast to be seen comes in anyway, so none is left hidden above the
// reader. Under reduced motion it is simply there.
const aboutBlocks = document.querySelectorAll('.about-statement');

if (aboutBlocks.length && !calm.matches && 'IntersectionObserver' in window) {
  const observer = new IntersectionObserver((entries) => {
    let beat = 0;
    for (const entry of entries) {
      if (!entry.isIntersecting && entry.boundingClientRect.top > 0) continue;
      observer.unobserve(entry.target);
      setTimeout(() => entry.target.classList.replace('is-waiting', 'is-entering'), beat++ * 250);
    }
  }, { rootMargin: '0px 0px -10% 0px' });

  for (const block of aboutBlocks) {
    if (block.getBoundingClientRect().top < window.innerHeight) continue;
    block.classList.add('is-waiting');
    observer.observe(block);
  }
}

// Credit portraits on phones. There is no hover there, so the colour that hover
// brings back on desktop would never be seen: instead each portrait turns to
// colour while it crosses the middle of the screen and back to black and white
// as it leaves. The class only has an effect below 46rem (styles.css).
const portraits = document.querySelectorAll('.credit-portrait');

if (portraits.length && 'IntersectionObserver' in window) {
  const observer = new IntersectionObserver((entries) => {
    for (const en of entries) en.target.classList.toggle('is-lit', en.isIntersecting);
  }, { rootMargin: '-30% 0px -30% 0px' });

  for (const img of portraits) observer.observe(img);
}

// Contact overlay. The links are plain anchors to #contact, so with JS off the
// :target rules open it and the "close" links take it away again. With JS the
// hash never changes: the class does the same job, the page keeps its scroll
// position, and the overlay can put focus in the first field, hold Escape, and
// hand focus back to the link it came from. The scroll behind is locked while
// it is open, so the page under the scrim does not drift.
//
// The form lives on the credits page, opened by the closing line's own link. An
// opener pointing at another page is still left to navigate, and a page arrived
// at with #contact already set (an old link, or a
// shared one) turns that into the class state and drops the hash, so it behaves
// exactly like opening it here. Without JS :target handles both by itself.
const contactOverlay = document.querySelector('.contact-overlay');
const contactOpeners = document.querySelectorAll('.contact-open');

if (contactOverlay && contactOpeners.length) {
  const closers = contactOverlay.querySelectorAll('.contact-scrim, .contact-close');
  const firstField = contactOverlay.querySelector('.contact-input');
  const contactForm = contactOverlay.querySelector('.contact-form');
  let lastOpener = contactOpeners[0];

  // Drops #contact or #sent from the address. history.replaceState alone
  // changes the URL but not :target: Firefox and Safari pick the target while
  // the page loads, so the overlay stayed matched by :target and the cross
  // took the class off to no effect. A replace to a bare # is a real fragment
  // navigation, which clears :target in every browser without adding a history
  // entry; the empty # is then trimmed, and the scroll it resets is restored.
  const dropHash = () => {
    const { scrollX, scrollY } = window;
    window.location.replace('#');
    history.replaceState(null, '', window.location.pathname + window.location.search);
    window.scrollTo(scrollX, scrollY);
  };
  const targeted = () =>
    contactOverlay.matches(':target') || !!contactOverlay.querySelector('.contact-sent:target');

  const setContact = (open) => {
    contactOverlay.classList.toggle('is-open', open);
    document.body.classList.toggle('is-locked', open);
    // A panel closed on the confirmation goes back to an empty form, so the
    // next message is written on a clean one.
    if (!open) {
      // Whatever opened it, :target must not hold it open once it is closed.
      if (targeted()) dropHash();
      contactOverlay.classList.remove('is-sent');
      contactForm?.reset();
    }
    // Not on a phone: focusing a field there opens the keyboard at once, which
    // covers the form the reader has not yet read. They tap the field they want.
    // The first field, unless the panel is showing the confirmation, where
    // there is no form to write in and the close cross takes the focus.
    const opening = contactOverlay.classList.contains('is-sent')
      ? contactOverlay.querySelector('.contact-close')
      : firstField;
    if (open && !phone.matches) opening?.focus({ preventScroll: true });
    else lastOpener.focus({ preventScroll: true });
  };

  for (const opener of contactOpeners) {
    opener.addEventListener('click', (event) => {
      // Only the openers on this page open it in place; one pointing at another
      // page is left to navigate.
      if (opener.getAttribute('href') !== '#contact' &&
          opener.pathname !== window.location.pathname) return;
      event.preventDefault();
      lastOpener = opener;
      setContact(true);
    });
  }

  if (window.location.hash === '#contact') {
    dropHash();
    setContact(true);
  }

  // Arriving at #sent means the form was posted without JS, or the background
  // send failed and the form went the ordinary way. Same treatment: the hash is
  // turned into the class state and dropped, so the confirmation shows here.
  if (window.location.hash === '#sent') {
    dropHash();
    contactOverlay.classList.add('is-sent');
    setContact(true);
  }

  for (const closer of closers) {
    closer.addEventListener('click', (event) => {
      event.preventDefault();
      setContact(false);
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!contactOverlay.classList.contains('is-open') && !targeted()) return;
    event.preventDefault();
    setContact(false);
  });

  // Validation, in the page's own type rather than the browser's bubble: a
  // light popup over the dark panel, positioned by the browser, is the one
  // thing here we cannot style. So with JS the form is set novalidate and a
  // blocked send marks every empty field itself (.is-invalid, which styles.css
  // pairs with :user-invalid), then puts the cursor in the first one. The
  // required attributes stay on the fields, so with JS off the browser still
  // does the checking its own way and nothing is submitted empty.
  if (contactForm) {
    contactForm.noValidate = true;

    contactForm.addEventListener('submit', (event) => {
      const invalid = contactForm.querySelectorAll('.contact-input:invalid');
      for (const field of contactForm.querySelectorAll('.contact-input')) {
        field.classList.toggle('is-invalid', !field.checkValidity());
      }
      event.preventDefault();
      if (invalid.length) {
        invalid[0].focus();
        return;
      }

      // The send itself, in the background, so the reader is never taken off
      // the page: the panel turns into the confirmation where it stands. If the
      // request does not go through, the form is left to post the ordinary way
      // and its hidden redirect brings the reader back here at #sent, so a
      // message is never lost to a failed fetch.
      const submit = contactForm.querySelector('.contact-submit');
      submit.disabled = true;
      submit.textContent = 'Sending';

      fetch(contactForm.action, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: new FormData(contactForm)
      })
        .then((response) => {
          if (!response.ok) throw new Error(response.status);
          contactOverlay.classList.add('is-sent');
          contactOverlay.querySelector('.contact-close').focus({ preventScroll: true });
        })
        .catch(() => contactForm.submit())
        .finally(() => {
          submit.disabled = false;
          submit.textContent = 'Send';
        });
    });

    // A field that has been corrected stops being marked as soon as it is
    // valid again, rather than waiting for the next send.
    contactForm.addEventListener('input', (event) => {
      if (!event.target.classList.contains('is-invalid')) return;
      if (event.target.checkValidity()) event.target.classList.remove('is-invalid');
    });
  }
}

// Audio extracts, as one player with a spectrum of light points (test page:
// /audio-spectre-test/). Without this each extract keeps its native controls.
//
// The spectrum never stops: it runs through the extracts one after the other,
// in silence by default, and the sound button only decides whether you hear
// them. Each extract is decoded once on load (an OfflineAudioContext needs no
// gesture) into the loudness of its voice band, 80 to 4000 Hz, every 40ms, so
// the line follows the voice whether the sound is on or off. While the sound is
// off a clock stands in for the audio; turning it on starts the audio where
// that clock is. P.rest, a resting amplitude, can keep the points moving
// between sentences (0 in the reference: the line lies still in the pauses).
//
// The look follows the reference animation (spectre-autonome.html, Three.js and
// a bloom pass): the line lies almost flat in the pauses and opens on the words,
// so it reads as a voice at a glance. Its settings are in one object, P, which
// the test page's preview controls change live (window.stfSpectrum).
//
// The line is 100 points that split into two mirrored strands as the voice
// gets louder. Every 40ms (25 fps) the loudness drives an envelope (instant
// attack, quick release), and each point gets a new height from smoothed noise
// scaled by it. To stay on the voice the line reads the loudness 40ms ahead:
// each new height is held for a 40ms step and the screen shows it a frame or
// two later, so reading the moment itself left the line trailing the words.
// With the sound on, the clock is the audio's own, less the device's output
// delay where the browser reports it (Bluetooth headphones can add 0.2s). Drawn on a plain 2D canvas: one pre-rendered glow sprite per
// point, added with 'lighter'. It pauses while the canvas is off screen.
(() => {
  const player = document.querySelector('.extract-player');
  if (!player) return;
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

  const N = 100;
  const REF_W = 1080; // every distance below is in pixels of a 1080-wide frame
  const FPS = 25;
  const AMP = 113; // strand height at full loudness, frame px (the original amplitude)
  // The settings. Defaults match the reference animation, apart from the timing
  // (lead and release), which keeps the line on the voice.
  const P = window.stfSpectrum = Object.assign({
    height: 1, // swing; 1 is the reference's (the site drew 0.675, 0.75 on phones)
    sensitivity: 0, // dB added to the loudness (+6 opens the line on quieter words)
    floor: -37.5, // band loudness, dB, at which the line starts to open
    range: 25, // dB from there to full swing (the reference's -68 and 25 per analyser bin)
    rest: 0, // envelope kept in silence (0.07 kept the line moving in the pauses)
    release: 0.5, // share of the envelope kept per 40ms step as the voice drops
    lead: 0.04, // seconds the line reads ahead of the clock (one step)
    glow: 0.35, // wide soft halo, for the reference's bloom (0 = the short glow only)
    depth: 1, // the reference's fixed depth: strands cross near 18%, the line recedes near 64%
  }, window.stfSpectrum);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  // ---- Loudness, decoded once per file ----
  const loudness = new Map(); // src -> { frames, duration } once ready
  const analyse = async (src) => {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) return;
    const data = await (await fetch(src)).arrayBuffer();
    const decoded = await new Promise((res, rej) => {
      const p = new OAC(1, 1, 44100).decodeAudioData(data, res, rej);
      if (p && p.then) p.then(res, rej);
    });
    const sr = decoded.sampleRate;
    const off = new OAC(1, decoded.length, sr);
    const source = off.createBufferSource();
    source.buffer = decoded;
    const hp = off.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 80;
    const lp = off.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 4000;
    source.connect(hp);
    hp.connect(lp);
    lp.connect(off.destination);
    source.start();
    const rendered = await new Promise((res) => {
      off.oncomplete = (e) => res(e.renderedBuffer);
      const p = off.startRendering();
      if (p && p.then) p.then(res);
    });
    const pcm = rendered.getChannelData(0);
    const hop = Math.round(sr / FPS);
    const frames = new Float32Array(Math.ceil(pcm.length / hop));
    for (let f = 0; f < frames.length; f++) {
      const end = Math.min(pcm.length, (f + 1) * hop);
      let ss = 0;
      for (let n = f * hop; n < end; n++) ss += pcm[n] * pcm[n];
      const db = 10 * Math.log10(ss / Math.max(1, end - f * hop) + 1e-12);
      // About -48 dB is a pause, -12 dB a loud word. Kept in dB, mapped in level().
      frames[f] = db;
    }
    loudness.set(src, { frames, duration: decoded.duration });
  };
  [...new Set(extracts.map((x) => x.src))].forEach((src) => analyse(src).catch(() => {}));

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
    // While the old extract slides out, the next one starts (or not) on arrival.
    if (slide && slide.phase === 'out') {
      if (!soundOn) audio.pause();
      return;
    }
    if (soundOn) playFrom(clock);
    else { clock = audio.currentTime; audio.pause(); }
  });

  // Next, by hand or at the end of an extract: the line slides left and fades
  // while the sound and the title fade out (0.3s), then the next extract's line
  // glides in from the right on the site's drift curve and its title rises in
  // with the caption entrance (0.7s). A press mid-slide skips on from wherever
  // the line is.
  let slide = null, visible = true;
  const swap = () => {
    clock = 0;
    audio.src = extracts[index].src;
    showTitle();
    now.classList.remove('is-leaving', 'is-entering');
    void now.offsetWidth; // restart the entrance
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

  // ---- The spectrum ----
  const baseX = Array.from({ length: N }, (_, i) => ((i + 0.5) / N - 0.5) * REF_W);
  const xs = new Float32Array(N);
  const ys = new Float32Array(N);
  const zs = new Float32Array(N);
  const bright = new Float32Array(N);
  let env = 0;
  let frame = 0;

  const gauss = () => {
    let u = 0, v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  const smoothstep = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  // The reference's fixed depth along the line, frame px away from the eye: the
  // two strands cross near 18% of the width, and the line recedes a little near
  // 64%, where it is dimmer. P.depth scales it (0 = flat).
  const fixedDepth = baseX.map((x, i) => {
    const u = x + REF_W / 2;
    const h = Math.exp(-(((u - 200) / 80) ** 2));
    const s = smoothstep(u, 130, 270);
    return 200 * h * (i % 2 === 0 ? s : 1 - s) + 45 * Math.exp(-(((u - 690) / 70) ** 2));
  });
  // Points fade in over the canvas's first and last 10% (4% on desktop, so the
  // line starts close to the buttons), on a squared
  // smoothstep that keeps the tips dim for longer. The same on both sides; it
  // follows where a point is drawn, so the line also fades as it slides off.
  const edgeFade = (u) => smoothstep(Math.min(u, 1 - u), 0, phone.matches ? 0.1 : 0.04) ** 2;

  // CSS-style cubic Bézier easing, for the slide on Next.
  const bezier = (x1, y1, x2, y2) => (t) => {
    const at = (s, a, b) => 3 * (1 - s) * (1 - s) * s * a + 3 * (1 - s) * s * s * b + s * s * s;
    let lo = 0, hi = 1, s = t;
    for (let n = 0; n < 24; n++) {
      s = (lo + hi) / 2;
      if (at(s, x1, x2) < t) lo = s; else hi = s;
    }
    return at(s, y1, y2);
  };
  const easeFade = bezier(0.42, 0, 0.58, 1); // --ease-fade (ease-in-out)
  const easeDrift = bezier(0.25, 0.46, 0.45, 0.94); // --ease-drift
  const easeAway = bezier(0.55, 0.085, 0.68, 0.53); // speeds up as it leaves

  // The slide: out 0.3s to the left, in 0.7s from the right, 140 frame px each.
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

  // Gaussian-smoothed noise along the line, normalised to unit RMS.
  const smoothNoise = (sigma) => {
    const pad = Math.ceil(sigma * 3);
    const w = Array.from({ length: N + 2 * pad }, gauss);
    const out = new Float32Array(N);
    let ss = 0;
    for (let i = 0; i < N; i++) {
      let v = 0;
      for (let k = -pad; k <= pad; k++) v += w[i + pad + k] * Math.exp(-(k * k) / (2 * sigma * sigma));
      out[i] = v;
      ss += v * v;
    }
    const rms = Math.sqrt(ss / N) || 1;
    for (let i = 0; i < N; i++) out[i] /= rms;
    return out;
  };

  const level = () => {
    const l = loudness.get(extracts[index].src);
    if (!l || (slide && slide.phase === 'out')) return 0;
    const db = l.frames[Math.floor((clock + P.lead) * FPS)];
    if (db === undefined) return 0;
    return clamp((db - P.floor + P.sensitivity) / P.range, 0, 1.3) ** 2;
  };

  const step = () => {
    const x = level();
    env = x > env ? x : P.release * env + (1 - P.release) * x;
    const A = AMP * P.height * (P.rest + env);
    const E = smoothNoise(10), S = smoothNoise(1.5), Z = smoothNoise(5);
    const e = new Float32Array(N);
    let ss = 0;
    for (let i = 0; i < N; i++) {
      e[i] = (0.55 + 0.6 * Math.abs(E[i])) * Math.abs(0.8 * gauss() + 0.4 * S[i]);
      ss += e[i] * e[i];
    }
    const rms = Math.sqrt(ss / N) || 1;
    const parity = frame & 1;
    for (let i = 0; i < N; i++) {
      // Odd and even points move as two mirrored strands, swapping each step.
      const sgn = (i + parity) & 1 ? -1 : 1;
      ys[i] = clamp(sgn * (A * e[i] / rms + 0.8 * Math.abs(gauss())), -240, 240);
      zs[i] = P.depth * fixedDepth[i] + A * 1.6 * Z[i];
      xs[i] = baseX[i] + A * 0.06 * gauss();
      bright[i] = clamp(Math.exp(-Math.max(0, zs[i]) / 110), 0.12, 1);
    }
    frame++;
  };

  // One white point and its glow, drawn once per size and stamped N times.
  // P.glow adds a wide, soft halo in place of the reference's bloom pass: the
  // halos of neighbouring points add up into a haze along the line.
  let sprite, spriteR, coreR, spriteGlow = -1;
  const makeSprite = (dpr, k) => {
    spriteGlow = P.glow;
    coreR = Math.max(1.1 * dpr, 2.1 * k);
    spriteR = Math.ceil(coreR * (P.glow > 0 ? 18 : 5));
    sprite = document.createElement('canvas');
    sprite.width = sprite.height = spriteR * 2;
    const g = sprite.getContext('2d');
    const c = coreR / spriteR;
    const grad = g.createRadialGradient(spriteR, spriteR, 0, spriteR, spriteR, spriteR);
    grad.addColorStop(0, 'rgb(244 244 242 / 1)');
    grad.addColorStop(c * 0.85, 'rgb(244 244 242 / 1)');
    grad.addColorStop(c * 1.15, 'rgb(244 244 242 / 0.28)');
    grad.addColorStop(c * 2.2, 'rgb(244 244 242 / 0.07)');
    grad.addColorStop(Math.min(1, c * 5), 'rgb(244 244 242 / 0)');
    grad.addColorStop(1, 'rgb(244 244 242 / 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, spriteR * 2, spriteR * 2);
    if (P.glow > 0) {
      const halo = g.createRadialGradient(spriteR, spriteR, 0, spriteR, spriteR, spriteR);
      for (let j = 0; j <= 8; j++) {
        const d = j / 8; // of the sprite radius; sigma is a third of it
        halo.addColorStop(d, `rgb(244 244 242 / ${0.25 * P.glow * Math.exp(-((d * 3) ** 2) / 2)})`);
      }
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = halo;
      g.fillRect(0, 0, spriteR * 2, spriteR * 2);
    }
  };

  let k = 1, dist = 1, dpr = 1;
  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    k = canvas.width / REF_W;
    const visH = REF_W * h / w;
    dist = (visH / 2) / Math.tan((5 * Math.PI) / 180); // a 10 degree lens
    // Heights are in frame px whatever the canvas height (P.height scales them),
    // so points stay within 240 of the 1080 / 600 canvas's 300 half-height.
    makeSprite(dpr, k);
    draw();
  };

  const draw = () => {
    if (!sprite) return; // before the first resize
    if (spriteGlow !== P.glow) makeSprite(dpr, k);
    const W = canvas.width, H = canvas.height;
    ctx2d.globalCompositeOperation = 'source-over';
    ctx2d.globalAlpha = 1;
    ctx2d.clearRect(0, 0, W, H);
    ctx2d.globalCompositeOperation = 'lighter';
    for (let i = 0; i < N; i++) {
      const s = dist / (dist + zs[i]);
      const r = spriteR * s;
      const x = W / 2 + (xs[i] + slideX) * s * k;
      const a = bright[i] * edgeFade(clamp(x / W, 0, 1)) * slideA;
      if (a <= 0.002) continue;
      ctx2d.globalAlpha = a;
      ctx2d.drawImage(sprite, x - r, H / 2 - ys[i] * s * k - r, r * 2, r * 2);
    }
  };

  let raf = 0, last = 0, prev = 0;
  const loop = (t) => {
    // The clock: the audio itself while it is heard, real time otherwise. A
    // long gap (a background tab) counts as one frame.
    const dt = prev ? Math.min(t - prev, 100) / 1000 : 0;
    prev = t;
    if (soundOn && !audio.paused) {
      const late = audioCtx && audioCtx.outputLatency > 0 ? Math.min(audioCtx.outputLatency, 0.5) : 0;
      clock = Math.max(0, audio.currentTime - late);
    }
    else if (!slide || slide.phase === 'in') clock += dt;
    const l = loudness.get(extracts[index].src);
    if (!soundOn && !slide && l && clock >= l.duration) advance();
    // The points move at 25 fps; a slide is drawn on every frame.
    let dirty = false;
    if (t - last >= 1000 / FPS - 1) {
      last = t;
      step();
      dirty = true;
    }
    if (slide) { updateSlide(t); dirty = true; }
    if (dirty) draw();
    raf = visible ? requestAnimationFrame(loop) : 0;
  };
  const start = () => { if (!raf) { prev = 0; raf = requestAnimationFrame(loop); } };

  step();
  new ResizeObserver(resize).observe(canvas);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) start();
    }).observe(canvas);
  }
  start();
})();
