import type { Page } from "@playwright/test";

declare global {
  interface Window {
    deckMeter?: () => {
      sampleRate: number;
      windows: number;
      longestQuietMs: number;
      dropped: boolean;
    };
  }
}

// Optional test tap. Observe the final mix, never a media URL, request body
// or device microphone. The side branch emits zeros and stores only counts.
export async function installMeter(page: Page) {
  await page.addInitScript(() => {
    const prototype = AudioNode.prototype;
    const connect = prototype.connect;
    prototype.connect = new Proxy(connect, {
      apply(fn, node: AudioNode, args) {
        const result = Reflect.apply(fn, node, args);
        const context = node.context;
        if (args[0] !== context.destination || !(node instanceof GainNode))
          return result;
        prototype.connect = connect;
        // A local probe only. No external module or change to the site's CSP.
        const tap = context.createScriptProcessor(1024, 1, 1);
        const sampleRate = context.sampleRate;
        const size = Math.round(sampleRate / 100);
        let windows = 0,
          samples = 0,
          squares = 0,
          quiet = 0,
          longest = 0;
        let previous = 0,
          dropped = false;
        tap.onaudioprocess = (event) => {
          if (
            previous &&
            event.playbackTime - previous > (1.5 * tap.bufferSize) / sampleRate
          )
            dropped = true;
          previous = event.playbackTime;
          for (const value of event.inputBuffer.getChannelData(0)) {
            squares += value * value;
            if (++samples < size) continue;
            windows++;
            quiet = squares / samples < 1e-6 ? quiet + 1 : 0;
            longest = Math.max(longest, quiet);
            squares = samples = 0;
          }
        };
        node.connect(tap);
        tap.connect(context.destination);
        window.deckMeter = () => {
          const reading = {
            sampleRate,
            windows,
            longestQuietMs: longest * 10,
            dropped,
          };
          windows = samples = squares = quiet = longest = previous = 0;
          dropped = false;
          return reading;
        };
        return result;
      },
    });
  });
}
