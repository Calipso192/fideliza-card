/**
 * Easter Egg de Gravedad por Inclinacion - FidelizaCard
 * Responsabilidades:
 * - Dividir textos marcados (.gravity-text) en letras animables (.gravity-char)
 * - Detectar inclinacion lateral mediana (|gamma| >= 38 deg) via DeviceOrientation
 * - Hacer caer las letras hacia el lado inclinado y regresarlas al enderezar
 * Reglas estrictas: Vanilla JS modular, cero barras verticales
 */

const TILT_TRIGGER_DEG = 52;
const TILT_RESET_DEG = 28;

export function attachGravityEgg(rootEl) {
  if (!rootEl || typeof window === 'undefined') {
    return function () {};
  }

  prepareGravityChars(rootEl);

  let activeSide = '';
  let orientationBound = false;

  function onOrientation(event) {
    if (!document.body.contains(rootEl)) {
      cleanup();
      return;
    }
    const gamma = typeof event.gamma === 'number' ? event.gamma : 0;
    const absGamma = Math.abs(gamma);

    if (absGamma >= TILT_TRIGGER_DEG) {
      const nextSide = gamma < 0 ? 'left' : 'right';
      if (activeSide !== nextSide) {
        activeSide = nextSide;
        triggerFall(rootEl, nextSide);
      }
    } else if (absGamma < TILT_RESET_DEG && activeSide !== '') {
      activeSide = '';
      resetFall(rootEl);
    }
  }

  function bindOrientation() {
    if (orientationBound) {
      return;
    }
    orientationBound = true;
    window.addEventListener('deviceorientation', onOrientation, true);
  }

  function requestSensorIfNeeded() {
    if (
      typeof window.DeviceOrientationEvent !== 'undefined' &&
      typeof window.DeviceOrientationEvent.requestPermission === 'function'
    ) {
      window.DeviceOrientationEvent.requestPermission()
        .then(function (state) {
          if (state === 'granted') {
            bindOrientation();
          }
        })
        .catch(function () {});
    } else {
      bindOrientation();
    }
  }

  if (
    typeof window.DeviceOrientationEvent !== 'undefined' &&
    typeof window.DeviceOrientationEvent.requestPermission === 'function'
  ) {
    rootEl.addEventListener('pointerdown', requestSensorIfNeeded, { once: true });
  } else {
    bindOrientation();
  }

  function cleanup() {
    window.removeEventListener('deviceorientation', onOrientation, true);
  }

  return cleanup;
}

function prepareGravityChars(rootEl) {
  const targets = rootEl.querySelectorAll('.gravity-text');
  for (let i = 0; i < targets.length; i++) {
    const el = targets[i];
    if (el.dataset.gravityReady === '1') {
      continue;
    }
    const text = el.textContent || '';
    el.textContent = '';
    el.dataset.gravityReady = '1';

    for (let j = 0; j < text.length; j++) {
      const ch = text[j];
      const span = document.createElement('span');
      if (ch === ' ') {
        span.className = 'gravity-space';
        span.textContent = ' ';
      } else {
        span.className = 'gravity-char';
        span.textContent = ch;
      }
      el.appendChild(span);
    }
  }
}

function triggerFall(rootEl, side) {
  prepareInputMirrors(rootEl);
  rootEl.classList.add('gravity-active');

  const dir = side === 'left' ? -1 : 1;
  const chars = rootEl.querySelectorAll('.gravity-char');

  for (let i = 0; i < chars.length; i++) {
    const span = chars[i];
    const driftX = dir * (45 + Math.round(Math.random() * 95));
    const dropY = 120 + Math.round(Math.random() * 170);
    const rot = dir * (25 + Math.round(Math.random() * 75));
    const delayMs = Math.round(Math.random() * 140);

    span.style.setProperty('--gx', driftX + 'px');
    span.style.setProperty('--gy', dropY + 'px');
    span.style.setProperty('--gr', rot + 'deg');
    span.style.setProperty('--gd', delayMs + 'ms');
    span.classList.add('gravity-falling');
  }
}

function resetFall(rootEl) {
  const chars = rootEl.querySelectorAll('.gravity-char');
  for (let i = 0; i < chars.length; i++) {
    chars[i].classList.remove('gravity-falling');
  }
  setTimeout(function () {
    if (!rootEl.querySelector('.gravity-falling')) {
      rootEl.classList.remove('gravity-active');
    }
  }, 480);
}

function prepareInputMirrors(rootEl) {
  const wraps = rootEl.querySelectorAll('.field-input-wrap');
  for (let i = 0; i < wraps.length; i++) {
    const wrap = wraps[i];
    const input = wrap.querySelector('.field-input');
    const mirror = wrap.querySelector('.input-gravity-mirror');
    if (!input || !mirror) {
      continue;
    }
    const val = input.value ? input.value : input.placeholder || '';
    mirror.classList.toggle('is-placeholder', !input.value);
    mirror.textContent = '';

    for (let j = 0; j < val.length; j++) {
      const ch = val[j];
      const span = document.createElement('span');
      if (ch === ' ') {
        span.className = 'gravity-space';
        span.textContent = ' ';
      } else {
        span.className = 'gravity-char';
        span.textContent = ch;
      }
      mirror.appendChild(span);
    }
  }
}
