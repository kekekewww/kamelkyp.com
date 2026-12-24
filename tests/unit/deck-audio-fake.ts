import { expect, vi } from "vitest";

class Gain {
  value = 1;
  cancelScheduledValues() {
    return this;
  }
  setValueAtTime(value: number) {
    this.value = value;
    return this;
  }
  linearRampToValueAtTime = vi.fn((value: number, _time: number) => {
    this.value = value;
  });
}

class NodeStub {
  connect<T>(node: T) {
    return node;
  }
  disconnect() {}
}

class Context {
  destination = new NodeStub();
  state = "running";
  get currentTime() {
    return (Date.now() - start) / 1000;
  }
  async resume() {}
  async close() {}
  createGain() {
    return Object.assign(new NodeStub(), { gain: new Gain() });
  }
  // The analyser hears the element as soon as its clock moves.
  createAnalyser() {
    return Object.assign(new NodeStub(), {
      fftSize: 32,
      getFloatTimeDomainData: (samples: Float32Array) => samples.fill(0.5),
    });
  }
  createMediaElementSource(audio: FakeAudio) {
    return {
      connect(node: ReturnType<Context["createGain"]>) {
        if (node.gain) audio.gain = node.gain;
        return node;
      },
      disconnect() {},
    };
  }
}

let start: number;

export class FakeAudio extends EventTarget {
  static all: FakeAudio[] = [];
  static side(side: "before" | "after" | "vocal") {
    const matches = FakeAudio.all.filter((audio) => audio.src.endsWith(side));
    expect(matches).toHaveLength(1);
    return matches[0];
  }
  currentTime = 0;
  paused = true;
  muted = false;
  src = "";
  duration = 60;
  readyState = 0;
  gain?: Gain;
  // Simulate read-only media volume on iPhone.
  get volume() {
    return 1;
  }
  set volume(_value: number) {}
  onloadedmetadata?: () => void;
  onplay?: () => void;
  onplaying?: () => void;
  onpause?: () => void;
  ontimeupdate?: () => void;
  onended?: () => void;
  onerror?: () => void;
  constructor() {
    super();
    FakeAudio.all.push(this);
  }
  load = vi.fn(() => {
    this.readyState = this.src ? 4 : 0;
    if (this.src) {
      this.onloadedmetadata?.();
      this.dispatchEvent(new Event("loadedmetadata"));
    }
  });
  play = vi.fn(async () => {
    this.paused = false;
    this.onplay?.();
    this.onplaying?.();
  });
  pause() {
    if (this.paused) return;
    this.paused = true;
    this.onpause?.();
  }
  removeAttribute(name: string) {
    if (name === "src") this.src = "";
  }
}

export function installAudio(webAudio = true) {
  start = Date.now();
  FakeAudio.all = [];
  const AudioContext = webAudio ? Context : undefined;
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal("AudioContext", AudioContext);
  vi.stubGlobal("window", Object.assign(new EventTarget(), { AudioContext }));
}

export function expectFade(from: FakeAudio, to: FakeAudio) {
  const end = (Date.now() - start) / 1000 + 0.06;
  for (const audio of [from, to]) {
    expect(audio.paused).toBe(false);
    expect(audio.muted).toBe(false);
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(audio.load).toHaveBeenCalledTimes(1);
    expect(audio.gain?.linearRampToValueAtTime).toHaveBeenLastCalledWith(
      audio === from ? 0 : 1,
      expect.closeTo(end, 5),
    );
  }
}

// Advance both generations' media clocks separately from the request clock.
export async function advancePlayback() {
  await vi.advanceTimersByTimeAsync(100);
  for (const audio of FakeAudio.all) {
    if (!audio.paused) audio.currentTime += 0.1;
  }
  await vi.advanceTimersByTimeAsync(200);
}
