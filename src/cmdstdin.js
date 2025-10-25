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

  rl.on('line', async (line) => {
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

    switch (message.cmd) {
      case 'setView':
        api.setView(message);
        logVerbose('setView', message);
        break;
      case 'zoom': {
        const delta = message.delta != null ? message.delta : 0;
        api.zoom(delta);
        logVerbose('zoom', delta);
        break;
      }
      case 'pan': {
        const dx = message.dx != null ? message.dx : 0;
        const dy = message.dy != null ? message.dy : 0;
        api.pan(dx, dy);
        logVerbose('pan', dx, dy);
        break;
      }
      case 'flyTo':
        await api.flyTo(message);
        logVerbose('flyTo', message);
        break;
      case 'renderStep':
        if (typeof api.renderStep === 'function') {
          api.renderStep();
        }
        logVerbose('renderStep');
        break;
      case 'quit':
        if (typeof api.quit === 'function') {
          api.quit();
        }
        logVerbose('quit');
        break;
      default:
        logVerbose('unknown command ignored:', message.cmd);
    }
  });

  rl.on('close', () => {
    logVerbose('stdin closed');
  });

  return rl;
}

module.exports = {
  attachCmdFromStdin,
};

