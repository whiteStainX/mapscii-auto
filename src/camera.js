'use strict';

const { performance } = require('node:perf_hooks');
const utils = require('./utils');
const config = require('./config');

function easeLinear(t) {
  return t;
}

function easeCubicInOut(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

const easings = {
  linear: easeLinear,
  cubicInOut: easeCubicInOut,
};

/**
 * @param {object} options
 * @param {import('./Mapscii')} options.mapscii
 */
function createCameraAPI({ mapscii }) {
  if (!mapscii) {
    throw new Error('mapscii instance is required');
  }

  let tween = null;
  let frameHandle = null;
  let lastRender = Promise.resolve();

  function waitForIdle() {
    return lastRender;
  }

  function requestRender() {
    const run = (async () => {
      if (mapscii.renderer && mapscii.renderer.isDrawing) {
        await lastRender;
      }
      const result = mapscii.draw();
      if (result && typeof result.then === 'function') {
        await result;
      }
    })();
    lastRender = run.catch(() => {});
    return lastRender;
  }

  function cancelTween() {
    if (frameHandle) {
      clearTimeout(frameHandle);
      frameHandle = null;
    }
    tween = null;
  }

  function scheduleTick() {
    if (frameHandle) {
      return;
    }
    frameHandle = setTimeout(() => {
      frameHandle = null;
      if (tick(performance.now())) {
        scheduleTick();
      }
    }, 16);
  }

  function applyCenter(lat, lon) {
    mapscii.setCenter(lat, lon);
  }

  function applyZoom(zoom) {
    mapscii.setZoom(zoom);
  }

  function setView({ lon, lat, zoom }) {
    cancelTween();
    const state = mapscii.getCameraState();
    const nextLon = typeof lon === 'number' ? lon : state.center.lon;
    const nextLat = typeof lat === 'number' ? lat : state.center.lat;
    applyCenter(nextLat, nextLon);
    if (typeof zoom === 'number') {
      applyZoom(zoom);
    }
    return requestRender();
  }

  function zoom(delta = 0) {
    cancelTween();
    if (delta) {
      mapscii.zoomBy(delta);
    }
    return requestRender();
  }

  function pan(dx = 0, dy = 0) {
    cancelTween();
    const state = mapscii.getCameraState();
    const baseZoom = utils.baseZoom(state.zoom);
    const size = utils.tilesizeAtZoom(state.zoom);
    const centerTile = utils.ll2tile(state.center.lon, state.center.lat, baseZoom);
    const next = utils.tile2ll(
      centerTile.x + dx / size,
      centerTile.y + dy / size,
      baseZoom
    );
    applyCenter(next.lat, next.lon);
    return requestRender();
  }

  function panByLatLon(lat = 0, lon = 0) {
    cancelTween();
    if (lat !== 0 || lon !== 0) {
      mapscii.moveBy(lat, lon);
    }
    return requestRender();
  }

  function getEasing(name) {
    if (!name) {
      return easeLinear;
    }
    return easings[name] || easeLinear;
  }

  function flyTo({ lon, lat, zoom: targetZoom, ms = 1000, ease }) {
    return new Promise((resolve) => {
      const state = mapscii.getCameraState();
      const start = {
        lon: state.center.lon,
        lat: state.center.lat,
        zoom: state.zoom,
      };
      const end = {
        lon: typeof lon === 'number' ? lon : start.lon,
        lat: typeof lat === 'number' ? lat : start.lat,
        zoom: typeof targetZoom === 'number' ? targetZoom : start.zoom,
      };

      const duration = Math.max(0, Number(ms) || 0);
      const easing = getEasing(ease);

      if (duration === 0) {
        Promise.resolve(setView(end)).then(resolve);
        return;
      }

      cancelTween();

      const startTime = performance.now();

      tween = (now) => {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / duration);
        const k = easing(t);
        const current = {
          lon: start.lon + (end.lon - start.lon) * k,
          lat: start.lat + (end.lat - start.lat) * k,
          zoom: start.zoom + (end.zoom - start.zoom) * k,
        };
        applyCenter(current.lat, current.lon);
        applyZoom(current.zoom);
        requestRender();
        if (t >= 1) {
          tween = null;
          waitForIdle().then(resolve);
          return false;
        }
        return true;
      };

      if (config.cmdStdin) {
        // in cmdStdin mode, we need to drive the animation manually
        const interval = setInterval(() => {
          if (!tick(performance.now())) {
            clearInterval(interval);
          }
        }, 16);
      } else {
        scheduleTick();
      }
    });
  }

  function tick(now = performance.now()) {
    if (!tween) {
      return false;
    }
    const keepAlive = tween(now);
    if (!keepAlive) {
      tween = null;
      if (frameHandle) {
        clearTimeout(frameHandle);
        frameHandle = null;
      }
      return false;
    }
    return true;
  }

  function renderStep() {
    tick(performance.now());
  }

  async function quit() {
    cancelTween();
    await waitForIdle();
    if (config.quitCallback) {
      config.quitCallback();
    } else {
      process.exit(0);
    }
  }

  return {
    setView,
    zoom,
    pan,
    panByLatLon,
    flyTo,
    renderStep,
    tick,
    quit,
    requestRender,
    waitForIdle,
  };
}

module.exports = {
  createCameraAPI,
};

