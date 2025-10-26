'use strict';

const readline = require('node:readline');

function attachCmdFromStdin(api, options = {}) {
  if (!api) {
    throw new Error('camera api is required');
  }

  const { verbose = false } = options;

  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  function logVerbose(...args) {
    if (verbose) {
      console.error('[cmdstdin]', ...args);
    }
  }

  let queue = Promise.resolve();

  function enqueue(task) {
    queue = queue.then(() => task()).catch((error) => {
      logVerbose('command error:', error.message);
    });
  }

  rl.on('line', (line) => {
    const text = line.trim();
    if (!text) {
      return;
    }
    let message;
    try {
      message = JSON.parse(text);
    } catch (error) {
      logVerbose('parse error:', error.message);
      return;
    }

    enqueue(async () => {
      switch (message.cmd) {
        case 'setView':
          await api.setView(message);
          logVerbose('setView', message);
          break;
        case 'zoom': {
          const delta = message.delta != null ? message.delta : 0;
          await api.zoom(delta);
          logVerbose('zoom', delta);
          break;
        }
        case 'pan': {
          const dx = message.dx != null ? message.dx : 0;
          const dy = message.dy != null ? message.dy : 0;
          await api.pan(dx, dy);
          logVerbose('pan', dx, dy);
          break;
        }
        case 'flyTo':
          await api.flyTo(message);
          logVerbose('flyTo', message);
          break;
        case 'renderStep':
          if (typeof api.renderStep === 'function') {
            await api.renderStep();
          }
          logVerbose('renderStep');
          break;
        case 'wait': {
          const ms = Math.max(0, Number(message.ms) || 0);
          logVerbose('wait', ms);
          if (ms > 0) {
            await new Promise((resolve) => setTimeout(resolve, ms));
          }
          break;
        }
        case 'quit':
          logVerbose('quit');
          if (typeof api.quit === 'function') {
            await api.quit();
          }
          break;
        default:
          logVerbose('unknown command ignored:', message.cmd);
      }
    });
  });

  rl.on('close', () => {
    logVerbose('stdin closed');
  });

  return rl;
}

module.exports = {
  attachCmdFromStdin,
};

