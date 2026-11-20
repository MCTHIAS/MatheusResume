/*!
 * CircularCarousel: vanilla JS port of the React <CircularCarousel /> component.
 *
 * No React and no build step. Load circular-carousel.css and this file, then call
 *
 *   CircularCarousel(element, { preset: 'cylinder', cardWidth: 220, ... });
 *
 * Every direct child of `element` that contains an <img> becomes a card. When the
 * child is a link it keeps working: clicking a side card brings it to the front,
 * clicking the front card follows the link.
 *
 * Returns { next(), prev(), goTo(index), index } (or null when there is nothing to show).
 */
(function (global) {
  'use strict';

  const PRESETS = {
    cylinder: { axis: 'y', tilt: -5, perspective: 2500, curve: 1, spread: 1, inward: false, billboard: false, backfaces: true, window: 0 },
    orbit: { axis: 'y', tilt: -16, perspective: 1500, curve: 0, spread: 1.45, inward: false, billboard: true, backfaces: false, window: 0 },
    wheel: { axis: 'x', tilt: 0, perspective: 1800, curve: 0, spread: 1, inward: false, billboard: false, backfaces: true, window: 1.7 },
    panorama: { axis: 'y', tilt: 0, perspective: 0, curve: 1, spread: 1, inward: true, billboard: false, backfaces: false, window: 0 }
  };

  const DEFAULTS = {
    preset: 'cylinder', // 'cylinder' | 'orbit' | 'wheel' | 'panorama'
    intro: 'rise', // 'rise' | 'assemble' | 'spin' | 'none'
    cardWidth: 220,
    aspectRatio: 1, // width / height
    gap: 25,
    curve: null, // 0 = flat cards, 1 = cards bent along the ring (null = preset value)
    tilt: null, // degrees (null = preset value)
    perspective: null, // px (null = preset value)
    autoplay: 'drift', // 'drift' | 'step' | 'off'
    speed: 14, // degrees per second while drifting
    interval: 3, // seconds between steps when autoplay is 'step'
    direction: 'left', // 'left' | 'right'
    draggable: true,
    momentum: 0.6, // 0..1
    snap: true,
    pauseOnHover: true,
    focusOnClick: true,
    parallax: 0.3, // 0..1
    stretch: 0.5, // 0..1
    depthFade: 0.55, // 0..1
    fadeColor: '#000000',
    innerShade: 0.6, // 0..1
    cornerRadius: 12,
    // Options the React version does not have:
    objectFit: 'cover', // 'contain' shows the whole image, letterboxed with cardBackground
    cardBackground: '#111111',
    minScale: 0, // smallest scale on narrow screens; above 0, the sides of the ring get clipped instead
    label: 'Image carousel', // accessible name of the carousel
    onChange: null, // (index) => {}
    onItemClick: null // (item, index, event) => {}
  };

  const INTRO_LENGTH = { assemble: 1500, rise: 1400, spin: 1800, none: 0 };
  const INTRO_VISIBILITY = 0.35; // play the intro once this much of the carousel is on screen
  const TILES = 8;
  const OVERLAP = 2.5;
  const DRAG_THRESHOLD = 5;
  const SPRING = 118;
  const SETTLE_SPEED = 9;
  const TO_RAD = Math.PI / 180;

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const wrap = degrees => ((((degrees + 180) % 360) + 360) % 360) - 180;
  const easeOut = t => 1 - Math.pow(1 - t, 4);
  const easeOutQuint = t => 1 - Math.pow(1 - t, 5);
  const round = value => Math.round(value * 1000) / 1000;

  const rotateX = (p, degrees) => {
    const r = degrees * TO_RAD;
    const c = Math.cos(r);
    const s = Math.sin(r);
    return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c];
  };

  const rotateY = (p, degrees) => {
    const r = degrees * TO_RAD;
    const c = Math.cos(r);
    const s = Math.sin(r);
    return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c];
  };

  const create = (tag, className) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  };

  const setBox = (node, box) => {
    for (const key in box) node.style[key] = round(box[key]) + 'px';
  };

  const isFocusVisible = node => {
    try {
      return node.matches(':focus-visible');
    } catch (error) {
      return true;
    }
  };

  function CircularCarousel(root, options) {
    if (!root) return null;
    if (root.circularCarousel) return root.circularCarousel;

    const o = Object.assign({}, DEFAULTS, options);

    // ---- Items, read from the existing markup ----------------------------------------
    const items = [];
    Array.from(root.children).forEach(node => {
      const img = node.tagName === 'IMG' ? node : node.querySelector('img');
      if (img) items.push({ node, src: img.currentSrc || img.src, alt: img.getAttribute('alt') || '' });
    });
    if (!items.length) return null;

    // ---- Geometry --------------------------------------------------------------------
    const count = items.length;
    const shape = PRESETS[o.preset] ? o.preset : 'cylinder';
    const layout = PRESETS[shape];
    const axis = layout.axis;
    const tilt = o.tilt ?? layout.tilt;
    const curve = layout.billboard ? 0 : clamp(o.curve ?? layout.curve, 0, 1);
    const cardW = Math.max(40, o.cardWidth);
    const cardH = cardW / clamp(o.aspectRatio, 0.2, 5);
    const along = axis === 'x' ? cardH : cardW;
    const step = 360 / count;
    const sign = layout.inward ? -1 : 1;
    const momentum = clamp(o.momentum, 0, 1);
    const interval = Math.max(0.5, o.interval);
    const depthFade = clamp(o.depthFade, 0, 1);
    const minScale = clamp(o.minScale || 0, 0, 1);

    const radius = (() => {
      const n = Math.max(count, 3);
      const pitch = (along + o.gap) * layout.spread;
      const chord = pitch / (2 * Math.sin(Math.PI / n));
      const arc = (n * pitch) / (2 * Math.PI);
      return Math.max(chord + (arc - chord) * curve, along * 0.6);
    })();
    const perspective = Math.max(1, layout.inward ? radius : (o.perspective ?? layout.perspective));

    // A curved card is drawn as vertical (or horizontal) strips, each one rotated to
    // follow the ring, all showing their own slice of the same image.
    const tiles = (() => {
      const total = curve > 0.001 ? TILES : 1;
      const length = along / total;
      const bend = curve > 0.001 ? radius / curve : 0;
      return Array.from({ length: total }, (_, index) => {
        const start = index * length - (index > 0 ? OVERLAP / 2 : 0);
        const end = (index + 1) * length + (index < total - 1 ? OVERLAP / 2 : 0);
        const center = (start + end) / 2 - along / 2;
        const alpha = bend ? center / bend : 0;
        const shift = bend ? bend * Math.sin(alpha) : center;
        const sink = bend ? bend * (1 - Math.cos(alpha)) : 0;
        const depth = layout.inward ? sink : -sink;
        const turn = ((layout.inward ? -alpha : alpha) * 180) / Math.PI;
        const move =
          axis === 'x'
            ? `translate3d(0px, ${round(shift)}px, ${round(depth)}px) rotateX(${round(-turn)}deg)`
            : `translate3d(${round(shift)}px, 0px, ${round(depth)}px) rotateY(${round(turn)}deg)`;
        return { index, total, start, end, size: end - start, move };
      });
    })();

    // ---- Motion settings (respect prefers-reduced-motion) ----------------------------
    const motionQuery = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const s = {};
    const applyMotionPreference = () => {
      const reduced = Boolean(motionQuery && motionQuery.matches);
      s.intro = reduced ? 'none' : o.intro in INTRO_LENGTH ? o.intro : 'rise';
      s.autoplay = reduced ? 'off' : o.autoplay;
      s.parallax = reduced ? 0 : clamp(o.parallax, 0, 1);
      s.stretch = reduced ? 0 : clamp(o.stretch, 0, 1);
    };
    applyMotionPreference();

    const state = {
      angle: 0,
      velocity: 0,
      target: null,
      dir: (o.direction === 'right' ? 1 : -1) * sign,
      press: null,
      drag: false,
      hover: false,
      focused: false,
      pointer: { inside: false, x: 0, y: 0 },
      yaw: 0,
      pitch: 0,
      intro: null,
      introDone: false,
      inView: false,
      loaded: false,
      holdUntil: 0,
      stepAt: 0,
      suppressClick: false,
      wheelTimer: 0,
      fit: 1,
      shift: 0,
      drop: 0,
      last: 0
    };
    let active = -1;
    let raf = 0;
    let visible = false;

    // ---- DOM -------------------------------------------------------------------------
    root.textContent = '';
    root.classList.add('circular-carousel');
    root.setAttribute('role', 'region');
    root.setAttribute('aria-roledescription', 'carousel');
    root.setAttribute('aria-label', o.label);
    if (!root.hasAttribute('tabindex')) root.tabIndex = 0;
    root.setAttribute('data-axis', axis);
    root.setAttribute('data-shape', shape);
    if (o.draggable) root.setAttribute('data-draggable', '');
    root.style.setProperty('--cc-fade', o.fadeColor);
    root.style.setProperty('--cc-radius', Math.max(0, o.cornerRadius) + 'px');
    root.style.setProperty('--cc-inner', clamp(o.innerShade, 0, 1).toFixed(3));
    root.style.setProperty('--cc-card-bg', o.cardBackground);
    root.style.setProperty('--cc-object-fit', o.objectFit);

    const view = create('div', 'circular-carousel__view');
    const stage = create('div', 'circular-carousel__stage');
    const camera = create('div', 'circular-carousel__camera');
    const ring = create('div', 'circular-carousel__ring');
    const live = create('div', 'circular-carousel__live');
    live.setAttribute('aria-live', 'off');
    live.setAttribute('aria-atomic', 'true');
    camera.appendChild(ring);
    stage.appendChild(camera);
    view.appendChild(stage);
    root.appendChild(view);
    root.appendChild(live);

    const buildTile = (item, tile, back) => {
      const strip = back ? tile.total - 1 - tile.index : tile.index;
      const first = strip === 0;
      const last = strip === tile.total - 1;
      const r = 'var(--cc-radius)';
      const offset = back ? along - tile.end : tile.start;
      const size = tile.size;

      const node = create('div', 'circular-carousel__tile');
      node.setAttribute('aria-hidden', 'true');
      setBox(
        node,
        axis === 'x'
          ? { left: -cardW / 2, top: -size / 2, width: cardW, height: size }
          : { left: -size / 2, top: -cardH / 2, width: size, height: cardH }
      );
      node.style.transform = tile.move + (back ? (axis === 'x' ? ' rotateX(180deg)' : ' rotateY(180deg)') : '');

      const frame = create('div', 'circular-carousel__frame');
      frame.style.borderRadius =
        axis === 'x'
          ? `${first ? r : 0} ${first ? r : 0} ${last ? r : 0} ${last ? r : 0}`
          : `${first ? r : 0} ${last ? r : 0} ${last ? r : 0} ${first ? r : 0}`;

      const photo = create('img', 'circular-carousel__photo');
      photo.src = item.src;
      photo.alt = '';
      photo.draggable = false;
      photo.decoding = 'async';
      setBox(
        photo,
        axis === 'x'
          ? { left: 0, top: -offset, width: cardW, height: cardH }
          : { left: -offset, top: 0, width: cardW, height: cardH }
      );

      frame.appendChild(photo);
      if (back) frame.appendChild(create('div', 'circular-carousel__inner'));
      frame.appendChild(create('div', 'circular-carousel__shade'));
      node.appendChild(frame);
      return node;
    };

    const cards = items.map((item, index) => {
      const card = item.node.tagName === 'IMG' ? create('div') : item.node;
      card.textContent = '';
      card.classList.add('circular-carousel__card');
      card.setAttribute('data-cc-index', String(index));
      card.setAttribute('draggable', 'false');
      card.setAttribute('aria-label', `${item.alt || 'Image ' + (index + 1)}, ${index + 1} of ${count}`);
      if (card.matches('a[href], button')) {
        // Rotation is driven from the carousel itself (arrow keys), so the cards stay out of the tab order.
        card.setAttribute('tabindex', '-1');
      } else {
        card.setAttribute('role', 'group');
        card.setAttribute('aria-roledescription', 'slide');
      }
      tiles.forEach(tile => card.appendChild(buildTile(item, tile, false)));
      if (layout.backfaces) tiles.forEach(tile => card.appendChild(buildTile(item, tile, true)));
      ring.appendChild(card);
      return card;
    });

    const cardTransform = cards.map(() => '');
    const cardDepth = cards.map(() => '');
    const cardHidden = cards.map(() => false);

    // ---- Layout: scale the whole ring so it fits the container -----------------------
    const measure = () => {
      // clientWidth/Height ignore ancestor transforms (the section has a scroll-driven scale animation).
      const outerW = root.clientWidth;
      const outerH = root.clientHeight;
      if (!outerW || !outerH) return;
      const width = outerW * 0.94;
      const height = outerH * 0.92;
      const P = perspective;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      if (layout.inward) {
        minX = -width / 2;
        maxX = width / 2;
        minY = -cardH / 2;
        maxY = cardH / 2;
      } else {
        const corners = [
          [-cardW / 2, -cardH / 2],
          [cardW / 2, -cardH / 2],
          [-cardW / 2, cardH / 2],
          [cardW / 2, cardH / 2]
        ];
        const limit = layout.window ? layout.window * step : 180;
        for (let a = -limit; a <= limit; a += limit / 24) {
          for (const [cx, cy] of corners) {
            let p;
            if (axis === 'x') {
              p = rotateY(rotateX([cx, cy, radius], -a), tilt);
            } else if (layout.billboard) {
              const c = rotateY([0, 0, radius], a);
              p = rotateX([c[0] + cx, cy, c[2]], tilt);
            } else {
              p = rotateX(rotateY([cx, cy, radius], a), tilt);
            }
            p = [p[0], p[1], p[2] - radius];
            if (p[2] >= P * 0.95) continue;
            const k = P / (P - p[2]);
            minX = Math.min(minX, p[0] * k);
            maxX = Math.max(maxX, p[0] * k);
            minY = Math.min(minY, p[1] * k);
            maxY = Math.max(maxY, p[1] * k);
          }
        }
      }
      const spanX = Math.max(maxX - minX, 1);
      const spanY = Math.max(maxY - minY, 1);
      const fit = Math.min(1, height / spanY, Math.max(minScale, width / spanX));
      state.fit = fit;
      state.shift = -((minY + maxY) / 2) * fit;
      state.drop = axis === 'x' ? (outerW / fit) * 0.55 + cardW : (outerH / fit) * 0.55 + cardH;
      stage.style.perspective = `${round(P)}px`;
      stage.style.transform = `translate3d(0, ${round(state.shift)}px, 0) scale(${round(fit)})`;
    };

    // ---- Animation -------------------------------------------------------------------
    const nearest = angle => Math.round(angle / step) * step;

    const introCard = (elapsed, landing) => {
      if (!state.intro) return { radius: 1, lift: 0 };
      const type = state.intro.type;
      const reach = Math.abs(wrap(landing + state.angle));
      if (type === 'assemble') {
        const delay = (reach / 180) * 420;
        const p = easeOut(clamp((elapsed - delay) / 1080, 0, 1));
        return { radius: 1 + 0.6 * (1 - p), lift: 0 };
      }
      if (type === 'rise') {
        const delay = (reach / 180) * 480;
        const p = easeOutQuint(clamp((elapsed - delay) / 900, 0, 1));
        return { radius: 1, lift: (1 - p) * state.drop };
      }
      if (type === 'spin') {
        const p = easeOut(clamp(elapsed / INTRO_LENGTH.spin, 0, 1));
        return { radius: 1 + 0.28 * (1 - p), lift: 0 };
      }
      return { radius: 1, lift: 0 };
    };

    const advance = (dt, now) => {
      // The intro waits for the images and for the carousel to actually be on screen.
      if (!state.introDone && state.loaded && state.inView) {
        if (!state.intro) {
          if (s.intro === 'none') state.introDone = true;
          else state.intro = { type: s.intro, start: now };
          root.setAttribute('data-ready', '');
        }
        if (state.intro && now - state.intro.start >= INTRO_LENGTH[state.intro.type]) {
          state.intro = null;
          state.introDone = true;
        }
      }

      const paused = (o.pauseOnHover && state.hover) || state.focused || state.drag || now < state.holdUntil;
      const cruise = s.autoplay === 'drift' && !paused && !state.intro ? o.speed * state.dir : 0;
      let busy = Boolean(state.intro) || state.drag;

      if (state.drag || state.intro) {
        state.velocity = state.drag ? state.velocity : 0;
      } else if (state.target !== null) {
        let remaining = dt;
        const damping = 2 * Math.sqrt(SPRING);
        while (remaining > 0) {
          const h = Math.min(remaining, 1 / 240);
          const accel = SPRING * (state.target - state.angle) - damping * state.velocity;
          state.velocity += accel * h;
          state.angle += state.velocity * h;
          remaining -= h;
        }
        if (Math.abs(state.target - state.angle) < 0.004 && Math.abs(state.velocity) < 0.03) {
          state.angle = state.target;
          state.velocity = 0;
          state.target = null;
        }
        busy = true;
      } else {
        const tau = 0.18 + momentum * 1.5;
        state.velocity += (cruise - state.velocity) * (1 - Math.exp(-dt / tau));
        state.angle += state.velocity * dt;
        if (cruise === 0 && o.snap && Math.abs(state.velocity) < SETTLE_SPEED) {
          const stop = nearest(state.angle);
          if (Math.abs(stop - state.angle) > 0.004 || Math.abs(state.velocity) > 0.03) {
            state.target = stop;
          } else {
            // Already resting on a card: settle here so the loop can go to sleep.
            state.angle = stop;
            state.velocity = 0;
          }
        }
        busy = busy || cruise !== 0 || Math.abs(state.velocity) > 0.01 || state.target !== null;
      }

      if (s.autoplay === 'step' && !paused && !state.intro && state.introDone) {
        if (!state.stepAt) state.stepAt = now + interval * 1000;
        if (now >= state.stepAt) {
          state.target = (state.target ?? nearest(state.angle)) + step * state.dir;
          state.stepAt = now + interval * 1000;
        }
        busy = true;
      } else {
        state.stepAt = 0;
      }

      if (now < state.holdUntil) busy = true;

      const ease = 1 - Math.exp(-dt / 0.35);
      const aimYaw = state.pointer.inside ? state.pointer.x * s.parallax * 9 : 0;
      const aimPitch = state.pointer.inside ? -state.pointer.y * s.parallax * 6 : 0;
      state.yaw += (aimYaw - state.yaw) * ease;
      state.pitch += (aimPitch - state.pitch) * ease;
      if (Math.abs(aimYaw - state.yaw) > 0.01 || Math.abs(aimPitch - state.pitch) > 0.01) busy = true;

      return busy;
    };

    const setActive = index => {
      const previous = active;
      active = index;
      cards.forEach((card, i) => card.toggleAttribute('data-active', i === index));
      const item = items[index];
      live.textContent = `${item.alt || 'Image ' + (index + 1)}, ${index + 1} of ${count}`;
      if (previous !== -1 && typeof o.onChange === 'function') o.onChange(index);
    };

    const render = now => {
      const elapsed = state.intro ? now - state.intro.start : 0;
      const swell = 1 + s.stretch * 0.12 * Math.min(1, Math.abs(state.velocity) / 420);
      let spinOffset = 0;
      if (state.intro && state.intro.type === 'spin') {
        const p = easeOut(clamp(elapsed / INTRO_LENGTH.spin, 0, 1));
        spinOffset = -300 * state.dir * (1 - p);
      } else if (state.intro && state.intro.type === 'assemble') {
        const p = easeOut(clamp(elapsed / INTRO_LENGTH.assemble, 0, 1));
        spinOffset = -32 * state.dir * (1 - p);
      }
      const angle = state.angle + spinOffset;
      const R = radius * swell;

      if (axis === 'x') {
        camera.style.transform = `translate3d(0, 0, ${round(-R)}px) rotateY(${round(tilt + state.yaw)}deg) rotateX(${round(state.pitch)}deg)`;
        ring.style.transform = `rotateX(${round(-angle)}deg)`;
      } else if (layout.inward) {
        camera.style.transform = `translate3d(0, 0, ${round(perspective - 1)}px) rotateX(${round(tilt + state.pitch)}deg) rotateY(${round(state.yaw)}deg)`;
        ring.style.transform = `rotateY(${round(angle)}deg)`;
      } else {
        camera.style.transform = `translate3d(0, 0, ${round(-R)}px) rotateX(${round(tilt + state.pitch)}deg) rotateY(${round(state.yaw)}deg)`;
        ring.style.transform = `rotateY(${round(angle)}deg)`;
      }

      for (let index = 0; index < count; index++) {
        const card = cards[index];
        const base = index * step;
        const mod = introCard(elapsed, base);
        const r = R * mod.radius;
        let transform;
        if (axis === 'x') {
          transform = `rotateX(${round(-base)}deg) translateZ(${round(r)}px)`;
        } else if (layout.inward) {
          transform = `rotateY(${round(base)}deg) translateZ(${round(-r)}px)`;
        } else {
          transform = `rotateY(${round(base)}deg) translateZ(${round(r)}px)`;
          if (layout.billboard) transform += ` rotateY(${round(-(base + angle))}deg)`;
        }
        if (mod.lift) transform += axis === 'x' ? ` translateX(${round(mod.lift)}px)` : ` translateY(${round(mod.lift)}px)`;
        if (transform !== cardTransform[index]) {
          card.style.transform = transform;
          cardTransform[index] = transform;
        }

        const world = wrap(base + angle);
        const facing = Math.cos(world * TO_RAD);
        if (layout.inward) {
          const hidden = Math.abs(world) > 86;
          if (hidden !== cardHidden[index]) {
            card.style.visibility = hidden ? 'hidden' : '';
            cardHidden[index] = hidden;
          }
        }
        const fade = (depthFade * Math.pow((1 - facing) / 2, 1.25)).toFixed(2);
        if (fade !== cardDepth[index]) {
          card.style.setProperty('--cc-depth', fade);
          cardDepth[index] = fade;
        }
      }

      const index = ((Math.round(-state.angle / step) % count) + count) % count || 0;
      if (index !== active) setActive(index);
    };

    const frame = now => {
      raf = 0;
      const dt = state.last ? Math.min((now - state.last) / 1000, 0.05) : 1 / 60;
      state.last = now;
      const busy = advance(dt, now);
      render(now);
      if (busy && visible && !document.hidden) raf = requestAnimationFrame(frame);
      else state.last = 0;
    };

    const wake = () => {
      if (!raf && visible && !document.hidden) raf = requestAnimationFrame(frame);
    };

    const sleep = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      state.last = 0;
    };

    // ---- Navigation ------------------------------------------------------------------
    const focusIndex = index => {
      let target = -index * step;
      target += 360 * Math.round((state.angle - target) / 360);
      state.target = target;
      state.holdUntil = performance.now() + 2800;
      wake();
    };

    const stepBy = delta => {
      const base = state.target ?? nearest(state.angle);
      state.target = base - delta * step * sign;
      state.holdUntil = performance.now() + 2800;
      wake();
    };

    // ---- Input -----------------------------------------------------------------------
    const updatePointer = event => {
      const rect = root.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      state.pointer.x = clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
      state.pointer.y = clamp(((event.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
    };

    const onPointerDown = event => {
      state.suppressClick = false;
      if (!o.draggable || event.button !== 0) return;
      state.press = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        angle: state.angle,
        moved: false,
        origin: 0,
        samples: []
      };
    };

    const onPointerMove = event => {
      if (event.pointerType === 'mouse') {
        state.pointer.inside = true;
        updatePointer(event);
      }
      const press = state.press;
      if (!press || press.id !== event.pointerId) {
        wake();
        return;
      }
      const delta = axis === 'x' ? event.clientY - press.y : event.clientX - press.x;
      const cross = axis === 'x' ? event.clientX - press.x : event.clientY - press.y;
      if (!press.moved) {
        if (Math.abs(delta) < DRAG_THRESHOLD) {
          wake();
          return;
        }
        if (Math.abs(cross) > Math.abs(delta) * 1.2 && event.pointerType !== 'mouse') {
          state.press = null; // mostly vertical swipe on touch: let the page scroll
          return;
        }
        press.moved = true;
        press.origin = delta;
        press.angle = state.angle;
        press.samples.push({ time: performance.now(), angle: state.angle });
        state.drag = true;
        state.target = null;
        state.velocity = 0;
        root.setAttribute('data-dragging', '');
        try {
          root.setPointerCapture(event.pointerId);
        } catch (error) {
          /* pointer already gone */
        }
      }
      const perPixel = 180 / (Math.PI * radius * state.fit);
      state.angle = press.angle + (delta - press.origin) * perPixel * sign;
      const now = performance.now();
      press.samples.push({ time: now, angle: state.angle });
      while (press.samples.length > 2 && now - press.samples[0].time > 110) press.samples.shift();
      wake();
    };

    const onPointerUp = event => {
      const press = state.press;
      if (!press || press.id !== event.pointerId) return;
      state.press = null;
      if (!press.moved) return;
      state.drag = false;
      root.removeAttribute('data-dragging');
      state.suppressClick = true;
      const first = press.samples[0];
      const last = press.samples[press.samples.length - 1];
      const span = (last.time - first.time) / 1000;
      const stale = performance.now() - last.time > 100; // finger held still before letting go
      const velocity = span > 0.008 && !stale ? clamp((last.angle - first.angle) / span, -1400, 1400) : 0;
      state.velocity = velocity;
      if (Math.abs(velocity) > 60) state.dir = Math.sign(velocity);
      const coasting = s.autoplay === 'drift' && !(o.pauseOnHover && state.hover && event.pointerType === 'mouse');
      if (o.snap && !coasting) {
        const tau = 0.18 + momentum * 1.5;
        state.target = Math.round((state.angle + velocity * tau * 0.55) / step) * step;
      }
      wake();
    };

    const onPointerEnter = event => {
      if (event.pointerType !== 'mouse') return;
      state.hover = true;
      wake();
    };

    const onPointerLeave = event => {
      if (event.pointerType === 'mouse') {
        state.hover = false;
        state.pointer.inside = false;
      }
      wake();
    };

    // Capture phase, so a drag never ends up following a link.
    const onClick = event => {
      if (state.suppressClick) {
        state.suppressClick = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const card = event.target.closest ? event.target.closest('.circular-carousel__card') : null;
      if (!card || !root.contains(card)) return;
      const index = Number(card.getAttribute('data-cc-index'));
      if (o.focusOnClick && index !== active) {
        event.preventDefault(); // first click brings the card to the front
        focusIndex(index);
      }
      if (typeof o.onItemClick === 'function') o.onItemClick(items[index], index, event);
    };

    const onKeyDown = event => {
      const forward = axis === 'x' ? 'ArrowDown' : 'ArrowRight';
      const backward = axis === 'x' ? 'ArrowUp' : 'ArrowLeft';
      if (event.key === forward) stepBy(1);
      else if (event.key === backward) stepBy(-1);
      else if (event.key === 'Home') focusIndex(0);
      else if (event.key === 'End') focusIndex(count - 1);
      else if ((event.key === 'Enter' || event.key === ' ') && event.target === root) {
        const card = cards[active];
        if (card && card.matches('a[href], button')) card.click();
        else if (typeof o.onItemClick === 'function') o.onItemClick(items[active], active, event);
      } else return;
      event.preventDefault();
    };

    const onWheel = event => {
      if (!o.draggable) return;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX * (event.deltaMode === 1 ? 16 : 1) : 0;
      if (!delta) return; // vertical wheel keeps scrolling the page
      event.preventDefault();
      const perPixel = 180 / (Math.PI * radius * state.fit);
      state.target = null;
      state.angle -= delta * perPixel * sign;
      state.velocity = -delta * perPixel * sign * 30;
      state.holdUntil = performance.now() + 1600;
      clearTimeout(state.wheelTimer);
      state.wheelTimer = setTimeout(() => {
        if (o.snap) state.target = nearest(state.angle + state.velocity * 0.12);
        wake();
      }, 140);
      wake();
    };

    const onFocusIn = event => {
      // Keyboard focus pauses the rotation and lets screen readers hear the slide changes.
      state.focused = isFocusVisible(event.target);
      live.setAttribute('aria-live', state.focused ? 'polite' : 'off');
      wake();
    };

    const onFocusOut = event => {
      if (event.relatedTarget && root.contains(event.relatedTarget)) return;
      state.focused = false;
      live.setAttribute('aria-live', 'off');
      wake();
    };

    root.addEventListener('pointerdown', onPointerDown);
    root.addEventListener('pointermove', onPointerMove);
    root.addEventListener('pointerup', onPointerUp);
    root.addEventListener('pointercancel', onPointerUp);
    root.addEventListener('pointerenter', onPointerEnter);
    root.addEventListener('pointerleave', onPointerLeave);
    root.addEventListener('click', onClick, true);
    root.addEventListener('keydown', onKeyDown);
    root.addEventListener('wheel', onWheel, { passive: false });
    root.addEventListener('focusin', onFocusIn);
    root.addEventListener('focusout', onFocusOut);
    root.addEventListener('dragstart', event => event.preventDefault());
    // Focus can scroll an overflow:hidden box; keep the view pinned.
    view.addEventListener('scroll', () => {
      view.scrollTop = 0;
      view.scrollLeft = 0;
    });

    // ---- Observers -------------------------------------------------------------------
    if ('ResizeObserver' in global) {
      new ResizeObserver(() => {
        measure();
        wake();
      }).observe(root);
    } else {
      global.addEventListener('resize', () => {
        measure();
        wake();
      });
    }

    if ('IntersectionObserver' in global) {
      // Only animate while on screen.
      new IntersectionObserver(
        entries => {
          const entry = entries[entries.length - 1];
          visible = entry.isIntersecting;
          if (visible && entry.intersectionRatio >= INTRO_VISIBILITY) state.inView = true;
          if (visible) wake();
          else sleep();
        },
        { threshold: [0, INTRO_VISIBILITY] }
      ).observe(root);
    } else {
      visible = true;
      state.inView = true;
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) sleep();
      else wake();
    });

    if (motionQuery) {
      const onMotionChange = () => {
        applyMotionPreference();
        wake();
      };
      if (motionQuery.addEventListener) motionQuery.addEventListener('change', onMotionChange);
      else if (motionQuery.addListener) motionQuery.addListener(onMotionChange);
    }

    measure();
    render(performance.now());

    // ---- Wait for the images (max 2.4s) before the intro -----------------------------
    const load = src =>
      new Promise(resolve => {
        const image = new Image();
        image.decoding = 'async';
        image.onload = () => (image.decode ? image.decode().then(resolve, resolve) : resolve());
        image.onerror = resolve;
        image.src = src;
      });
    const timeout = new Promise(resolve => setTimeout(resolve, 2400));
    Promise.race([Promise.all(items.slice(0, 16).map(item => load(item.src))), timeout]).then(() => {
      state.loaded = true;
      wake();
    });

    const api = {
      next: () => stepBy(1),
      prev: () => stepBy(-1),
      goTo: index => focusIndex(((Math.round(index) % count) + count) % count),
      get index() {
        return Math.max(active, 0);
      }
    };
    root.circularCarousel = api;
    return api;
  }

  global.CircularCarousel = CircularCarousel;
})(window);
