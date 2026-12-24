// One clock (the audible element). Only the next permits overlap on renewal.
// A side request changes the mix, never the URLs or the transport intent.
// "expiresAt" is on the server's clock and is only compared with an earlier
// one. "validFor" is the time that was left when the server issued it, in ms.
export type Permit = { url: string; expiresAt: number; validFor?: number };
type Source<S> = {
  sides: S[];
  ticket: (side: S, signal: AbortSignal) => Promise<Permit>;
  end?: number;
  // The most sides of any track that may follow without another press.
  most?: number;
};
type Lease = { wall: number; steady: number; lasts: number; until: number };
type Change = {
  seconds?: number;
  duration?: number;
  status?: "loading" | "playing" | "paused" | "error";
  error?: "ticket" | "media" | "play";
};
type Channel<S> = {
  side: S;
  audio: HTMLAudioElement;
  source?: MediaElementAudioSourceNode;
  gain?: GainNode;
  meter?: AnalyserNode;
  hold: number;
  bias: number;
};

/** The server could not answer. This says nothing about the permission. */
export class Unavailable extends Error {}
// fetch rejects with a TypeError when the connection drops.
const temporary = (error: unknown) =>
  error instanceof TypeError || error instanceof Unavailable;
const retries = [1000, 4000, 10_000];

// A device clock may be wrong, so only elapsed time counts. The steady clock
// can stop while the device sleeps and the wall clock can be set back. Trust
// whichever moved further, so that a permit can only end early.
const moment = () => ({ wall: Date.now(), steady: performance.now() });
const left = ({ wall, steady, lasts }: Lease) =>
  lasts - Math.max(Date.now() - wall, performance.now() - steady);

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });
}

const fade = 0.06;
// Leave room for slow metadata and media seeks, without extending authority.
const renewal = 60_000;
const resumeMargin = 5000;
const handoffTolerance = 0.025;
// A replacement needs this much sound in hand before it may be heard. When a
// slow connection cannot build it at the playhead, wait this far ahead of it.
const cushion = 4;
const lookahead = 12;
// WebKit takes in sound in bursts of about two seconds and keeps its clock
// running through a dry spell. Hold the first note until a burst is in hand.
// On a slow connection a paused element stops reporting what it has received,
// so patience also ends the wait. A fast connection never gets that far.
const opening = 2;
const patience = 2500;
// Before it plays, WebKit may never report more than the first second. Its
// record of downloads does tell when a whole part has arrived. The first part
// of a song is at least this long, and then holds 64 KiB or more of sound. If
// it took no longer than this, the rest will come well ahead of the playhead.
const firstPart = 128 * 1024;
const swift = 1500;
// Once started, a WebKit clock runs ahead for a third of a second and then
// stands still until the sound catches up. Start a replacement that much early.
const appleTolerance = 0.045;
const apple = () => /^Apple/.test(globalThis.navigator?.vendor ?? "");
type Standby<S> = {
  channels: Channel<S>[];
  lease: Lease;
  started: Map<Channel<S>, number>;
  pending: number;
  sample?: { channel: Channel<S>; seconds: number };
  judge?: number;
  release?: ReturnType<typeof setTimeout>;
  tries: number;
  early?: number;
};

export class Transport<S extends string> {
  private context?: AudioContext;
  private master?: GainNode;
  private volume = 1;
  private source?: Source<S>;
  private channels: Channel<S>[] = [];
  private spares: Channel<S>[] = [];
  private wanted!: S;
  private lead?: Channel<S>;
  private request?: AbortController;
  private lease?: Lease;
  private standby?: Standby<S>;
  private renewalBlocked = false;
  private holding = 0;
  // When the sound at the present position was last asked for.
  private asked = 0;
  private startLag = 0.34;
  private outgoing: Channel<S>[] = [];
  private drain?: ReturnType<typeof setTimeout>;
  private deadline?: ReturnType<typeof setTimeout>;
  private intent = false;
  private sequence = 0;
  private timer?: ReturnType<typeof setInterval>;
  private position = 0;
  private duration = 0;
  private metadata = 0;

  private get ready() {
    return this.metadata > 0 && this.metadata === this.channels.length;
  }

  private get remaining() {
    return this.lease ? left(this.lease) : 0;
  }

  private get live() {
    return (
      !!this.lead &&
      this.ready &&
      this.intent &&
      !this.lead.audio.paused &&
      this.remaining > 0
    );
  }

  private endOf(channel: Channel<S>) {
    return Math.min(this.source?.end ?? Infinity, channel.audio.duration);
  }

  get available() {
    return !!this.source;
  }

  constructor(
    private readonly notify: (change: Change) => void,
    private readonly ended: () => void,
  ) {}

  // Run inside the click handler, before the first ticket request. No audio
  // element volume writes are needed, including on fixed-volume devices.
  private unlock() {
    if (!this.context && typeof AudioContext !== "undefined") {
      try {
        this.context = new AudioContext();
        this.master = this.context.createGain();
        this.master.gain.value = this.volume;
        this.master.connect(this.context.destination);
      } catch {
        this.closeContext();
      }
    }
    const context = this.context;
    if (context && context.state !== "running")
      void context.resume().catch(() => {
        if (context === this.context && this.intent) this.playDenied();
      });
    this.reserve();
  }

  // WebKit lets each element start by itself only after a real press has
  // reached that very element. Two minutes later there is no press to use, so
  // load the still empty replacements now and keep them for every renewal.
  // A queue may go on to a track with more sides, so count those too.
  // Other engines remember the press for the whole page and need no reserve.
  private reserve() {
    if (!apple() || !this.source) return;
    const { sides, most = 0 } = this.source;
    const missing =
      Math.max(sides.length, most) * 2 -
      this.channels.length -
      this.spares.length;
    for (let i = 0; i < missing; i++) this.spares.push(this.create());
    for (const { audio } of this.spares) audio.load();
  }

  setVolume(volume: number) {
    this.volume = volume;
    if (this.master) this.master.gain.value = volume;
    else if (this.lead) this.mix(this.lead, false);
  }

  private mix(target: Channel<S>, smooth: boolean) {
    const now = this.context?.currentTime ?? 0;
    this.lead = target;
    if (this.ready && this.duration !== this.endOf(target)) {
      this.duration = this.endOf(target);
      this.notify({ duration: this.duration });
    }
    for (const channel of [...this.outgoing, ...this.channels]) {
      const level = channel === target ? 1 : 0;
      const param = channel.gain?.gain;
      if (!param) {
        channel.audio.muted = !level || !this.volume;
        continue;
      }
      // A second press can reverse a ramp before it reaches its endpoint.
      const current = param.value;
      param.cancelScheduledValues(now);
      param.setValueAtTime(smooth ? current : level, now);
      if (smooth) param.linearRampToValueAtTime(level, now + fade);
    }
  }

  private closeContext() {
    this.master?.disconnect();
    this.master = undefined;
    void this.context?.close().catch(() => {});
    this.context = undefined;
  }

  private drainOutgoing() {
    clearTimeout(this.drain);
    this.release(this.outgoing);
    this.outgoing = [];
  }

  private discardStandby() {
    clearTimeout(this.standby?.release);
    if (this.standby) this.release(this.standby.channels);
    this.standby = undefined;
  }

  private clearChannels() {
    clearTimeout(this.deadline);
    this.drainOutgoing();
    this.discardStandby();
    this.sequence++;
    clearInterval(this.timer);
    this.holding = 0;
    const old = this.channels;
    this.channels = [];
    this.lead = undefined;
    this.metadata = 0;
    this.release(old);
  }

  private release(old: Channel<S>[]) {
    for (const channel of old) {
      const { audio, source, gain } = channel;
      audio.onloadedmetadata =
        audio.ontimeupdate =
        audio.onpause =
        audio.onended =
        audio.onerror =
        audio.onplaying =
        audio.onseeked =
          null;
      audio.pause();
      if (apple()) {
        if (gain) {
          gain.gain.cancelScheduledValues(0);
          gain.gain.value = 0;
        } else audio.muted = true;
        this.spares.push(channel);
      } else {
        source?.disconnect();
        gain?.disconnect();
      }
      audio.removeAttribute("src");
      audio.load();
    }
  }

  stop() {
    this.intent = false;
    this.request?.abort();
    this.request = undefined;
    this.source = undefined;
    this.clearChannels();
    // The reserve is wired to this context and cannot outlive it.
    for (const { source, gain } of this.spares) {
      source?.disconnect();
      gain?.disconnect();
    }
    this.spares = [];
    this.closeContext();
  }

  private fail(error: "ticket" | "media") {
    this.stop();
    this.notify({ status: "error", error });
  }

  private playDenied() {
    // Keep the authorised elements so a second tap can call play() directly.
    this.pause();
    this.notify({ status: "error", error: "play" });
  }

  open(source: Source<S>, side: S, seconds: number) {
    this.request?.abort();
    this.request = undefined;
    this.clearChannels();
    this.source = source;
    this.wanted = side;
    this.position = seconds;
    this.duration = 0;
    this.lease = undefined;
    this.intent = true;
    this.unlock();
    this.notify({ status: "loading", seconds, duration: 0 });
    return this.load();
  }

  private async load() {
    const source = this.source;
    if (!source || this.request || this.standby) return;
    const request = new AbortController();
    this.request = request;
    try {
      // Keep a playing pair live while renewing. A refusal invalidates both,
      // even while the other side waits to try again.
      const answers = await Promise.all(
        source.sides.map((side) => this.permit(source, side, request.signal)),
      );
      if (request.signal.aborted) return;
      this.request = undefined;
      const tickets = answers.filter((answer) => answer !== undefined);
      if (tickets.length < answers.length) {
        // Out of retries. The old permit is still good until its own end.
        this.renewalBlocked = true;
        return;
      }
      const leases = tickets.map((t) => t.lease);
      const lease = {
        ...leases.reduce((a, b) => (left(b) < left(a) ? b : a)),
        until: Math.min(...leases.map((l) => l.until)),
      };
      if (left(lease) <= 0) return this.fail("ticket");
      if (this.lease && this.live) {
        if (lease.until <= this.lease.until || left(lease) <= this.remaining)
          return this.fail("ticket");
        this.preload(source.sides, tickets, lease);
        return;
      }
      this.clearChannels();
      this.channels = this.connect(source.sides);
      for (const channel of this.channels) this.listen(channel);
      this.armDeadline(lease);
      this.select(this.wanted);
      this.asked = performance.now();
      for (const [i, { audio }] of this.channels.entries()) {
        audio.preload = "auto";
        const { url } = tickets[i];
        // Only shortens the part to wait for. See "jump" in audio.server.ts.
        audio.src =
          this.position > 0 ? url.replace("?ticket=", "?jump=1&ticket=") : url;
        audio.load();
      }
    } catch {
      if (!request.signal.aborted) this.fail(this.request ? "ticket" : "media");
    }
  }

  // Ask again only while the old permit still carries the sound, and only when
  // the server did not decide. Resolves to nothing when the retries run out.
  private async permit(source: Source<S>, side: S, signal: AbortSignal) {
    for (let tries = 0; ; tries++) {
      const sent = moment();
      let permit: Permit;
      try {
        permit = await source.ticket(side, signal);
      } catch (error) {
        if (signal.aborted || !this.live || !temporary(error)) throw error;
        if (tries === retries.length) return;
        await delay(retries[tries], signal);
        if (signal.aborted) throw error;
        continue;
      }
      // The server issued it after "sent", so this never outlasts its end.
      const { url, expiresAt: until, validFor } = permit;
      const lease: Lease =
        validFor === undefined
          ? { ...moment(), lasts: until - Date.now(), until }
          : { ...sent, lasts: validFor, until };
      if (!url || !Number.isFinite(until) || !(left(lease) > 0))
        throw new Error();
      return { url, lease };
    }
  }

  private connect(sides: S[]) {
    return sides.map((side) =>
      Object.assign(this.spares.shift() ?? this.create(), {
        side,
        hold: 0,
        bias: 0.41,
      }),
    );
  }

  private create() {
    const channel: Channel<S> = {
      side: this.wanted,
      audio: new Audio(),
      hold: 0,
      bias: 0.41,
    };
    if (this.context && this.master) {
      channel.source = this.context.createMediaElementSource(channel.audio);
      channel.gain = this.context.createGain();
      channel.gain.gain.value = 0;
      channel.source.connect(channel.gain);
      channel.gain.connect(this.master);
      if (apple()) {
        channel.meter = this.context.createAnalyser();
        channel.source.connect(channel.meter);
      }
    } else channel.audio.muted = true;
    return channel;
  }

  private armDeadline(lease: Lease) {
    clearTimeout(this.deadline);
    this.lease = lease;
    this.deadline = setTimeout(
      () => this.expire(),
      Math.max(0, this.remaining),
    );
  }

  // Even a completely buffered file must not keep playing on a stale permit.
  // Keep the position and ticket callback for an explicit retry, never the URL.
  private expire() {
    if (this.lead && this.ready) this.position = this.lead.audio.currentTime;
    this.request?.abort();
    this.request = undefined;
    this.clearChannels();
    if (this.intent) {
      this.intent = false;
      this.notify({ status: "error", error: "ticket", seconds: this.position });
    }
  }

  private preload(sides: S[], tickets: { url: string }[], lease: Lease) {
    const channels = this.connect(sides);
    const next: Standby<S> = {
      channels,
      lease,
      started: new Map(),
      pending: 0,
      tries: 0,
    };
    this.standby = next;
    let loaded = 0;
    for (const [i, channel] of channels.entries()) {
      const { audio } = channel;
      audio.onerror = () => {
        if (this.standby === next) this.fail("media");
      };
      audio.onplaying = () => next.started.set(channel, Date.now());
      audio.onloadedmetadata = () => {
        // A reused element can still deliver an event of its previous file.
        if (!audio.readyState) return;
        if (this.standby !== next || !this.lead || !this.intent) return;
        if (!Number.isFinite(audio.duration) || audio.duration <= 0)
          return this.fail("media");
        audio.onloadedmetadata = null;
        if (++loaded !== channels.length) return;
        if (this.remaining <= 0) return this.expire();
        const now = this.lead.audio.currentTime;
        for (const { audio } of channels) {
          if (this.standby !== next) return;
          audio.currentTime = now;
          if (now < audio.duration) void this.playStandby(next, audio);
        }
      };
      audio.preload = "auto";
      audio.src = tickets[i].url;
      audio.load();
    }
  }

  private async playStandby(next: Standby<S>, audio: HTMLAudioElement) {
    next.pending++;
    try {
      await audio.play();
    } catch (error) {
      if (this.standby !== next) return;
      if (this.remaining <= 0) return this.expire();
      if (
        !(error instanceof DOMException && error.name === "NotAllowedError") ||
        next.channels.some((c) => c.audio.error) ||
        this.channels.some((c) => c.audio.error)
      )
        return this.fail("media");

      // The browser refused a new element. Keep the original deadline and
      // avoid requesting fresh tickets on every timeupdate until a restart.
      this.renewalBlocked = true;
      this.discardStandby();
    } finally {
      next.pending--;
    }
  }

  // WebKit can stall on repeated playbackRate changes. Learn the latency
  // from the last seek and give the decoder time to settle before correcting.
  private followWebKit(channel: Channel<S>, seconds: number, now: number) {
    const delta = channel.audio.currentTime - seconds;
    if (channel.hold && Math.abs(delta) < 0.5)
      channel.bias = Math.max(0, Math.min(0.9, channel.bias - delta * 0.5));
    channel.audio.currentTime = Math.min(this.duration, seconds + channel.bias);
    channel.hold = now + 900;
  }

  // Correct only silent media. A local jump within the current buffer can
  // absorb a long initial seek without requesting another distant Range.
  private follow(channel: Channel<S>, seconds: number) {
    const { audio } = channel;
    if (audio.paused || audio.seeking || audio.readyState < 3) return;
    const delta = seconds - audio.currentTime;
    const now = performance.now();
    if (delta > 0.25 && now >= channel.hold) {
      const ranges = audio.buffered;
      for (let i = 0; i < ranges.length; i++) {
        if (ranges.start(i) > seconds || ranges.end(i) <= seconds + 0.5)
          continue;
        channel.hold = now + 1500;
        audio.currentTime = seconds + 0.03;
        return;
      }
    }
    const rate =
      Math.abs(delta) < handoffTolerance ? 1 : delta > 0 ? 1.08 : 0.92;
    if (audio.playbackRate !== rate) audio.playbackRate = rate;
  }

  // Seconds of sound already here from the current position.
  private bufferedAhead({ audio }: Channel<S>) {
    const { buffered, currentTime } = audio;
    // Some media never report ranges. Then only readyState can be trusted.
    if (!buffered?.length) return audio.readyState < 3 ? 0 : Infinity;
    for (let i = 0; i < buffered.length; i++)
      if (buffered.start(i) <= currentTime && buffered.end(i) > currentTime)
        return buffered.end(i) >= audio.duration - 0.5
          ? Infinity
          : buffered.end(i) - currentTime;
    return 0;
  }

  // Only a part that was asked for since the last load or jump tells about the
  // sound that comes next. The connection may have been quicker before.
  private openedSwiftly({ audio }: Channel<S>) {
    if (audio.readyState < 3) return false;
    const parts = performance.getEntriesByName(audio.src, "resource");
    return (parts as PerformanceResourceTiming[]).some(
      (part) =>
        part.startTime >= this.asked &&
        part.encodedBodySize >= firstPart &&
        part.responseEnd - part.startTime <= swift,
    );
  }

  // Playing in silence at the playhead spends sound as fast as a slow
  // connection delivers it. "ahead" asks to wait in front of the playhead.
  private supply(next: Standby<S>, channel: Channel<S>, remaining: number) {
    // Close to the old deadline, continuing now beats a certain stop.
    if (this.bufferedAhead(channel) >= cushion || remaining < lookahead * 1000)
      return "enough";
    // A fast connection fills up within a second, and WebKit reports what it
    // received during a pause only after playing again. Look before jumping.
    next.judge ??= Date.now() + 1000;
    return Date.now() < next.judge || remaining <= lookahead * 2000
      ? "wait"
      : "ahead";
  }

  private park(next: Standby<S>, channels: Channel<S>[], seconds: number) {
    // So close to the end there is nothing left to hand over.
    if (channels.some((c) => seconds >= this.endOf(c) - cushion)) return;
    next.sample = undefined;
    for (const channel of channels) {
      const { audio } = channel;
      if (apple()) next.started.delete(channel);
      audio.pause();
      if (audio.playbackRate !== 1) audio.playbackRate = 1;
      audio.currentTime = seconds;
    }
  }

  private unpark(next: Standby<S>, channels: Channel<S>[]) {
    next.judge = Date.now() + 1000;
    if (this.lead)
      next.early = channels[0].audio.currentTime - this.lead.audio.currentTime;
    for (const { audio } of channels) {
      if (this.standby !== next) return;
      void this.playStandby(next, audio);
    }
  }

  // Returns whether the replacement holds enough sound to be heard.
  private stock(
    next: Standby<S>,
    channel: Channel<S>,
    seconds: number,
    remaining: number,
  ) {
    const { audio } = channel;
    if (next.pending || audio.seeking) return false;
    if (seconds >= this.endOf(channel)) return true;
    if (audio.paused) {
      if (seconds >= audio.currentTime - 0.05) this.unpark(next, [channel]);
      return false;
    }
    const supply = this.supply(next, channel, remaining);
    if (supply === "ahead") this.park(next, [channel], seconds + lookahead);
    return supply === "enough";
  }

  private sounds({ meter }: Channel<S>) {
    if (!meter) return true;
    const samples = new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(samples);
    return samples.some((v) => Math.abs(v) > 1e-5);
  }

  // Seeking a WebKit element while it plays leaves it mute for up to a second
  // although its clock moves on. Correct it only while paused, start every
  // side together at the right moment, and hand over only when the sound is
  // really there. A quiet passage in the music counts as sound.
  private join(next: Standby<S>, target: Channel<S>, remaining: number) {
    const lead = this.lead;
    const previous = next.sample;
    next.sample = undefined;
    if (!lead) return false;
    const seconds = lead.audio.currentTime;
    const channels = next.channels.filter((c) => seconds < this.endOf(c));
    if (
      !channels.includes(target) ||
      next.release ||
      channels.some(
        (c) =>
          c.audio.seeking ||
          c.audio.readyState < 3 ||
          (!c.audio.paused && !next.started.has(c)),
      )
    )
      return false;
    const { audio } = target;
    const delta = audio.currentTime - seconds;
    if (channels.some((c) => c.audio.paused)) {
      const wait = delta - this.startLag;
      if (wait < -0.05) {
        if (!this.aim(next, channels, seconds)) this.unpark(next, channels);
      } else if (wait < 0.2) this.schedule(next, channels, wait);
      return false;
    }
    for (const channel of channels) {
      const supply = this.supply(next, channel, remaining);
      if (supply === "enough") continue;
      if (supply === "ahead") this.park(next, channels, seconds + lookahead);
      return false;
    }
    // Correct a late initial load immediately. After a scheduled restart,
    // even a large lag must reach the measurement below. Seeking again
    // before then repeats the same head start until the old permit expires.
    if (next.early === undefined && delta < -0.5) {
      this.aim(next, channels, seconds);
      return false;
    }
    // A head start can look aligned while WebKit freezes its clock. Allow
    // an immediate transfer only for a restart already at the playhead,
    // with measured sound and matching clocks on two consecutive ticks.
    if (Date.now() - (next.started.get(target) ?? Infinity) < 1000) {
      if (
        Math.abs(next.early ?? Infinity) >= appleTolerance ||
        Math.abs(delta) >= appleTolerance ||
        !target.meter ||
        !this.sounds(target)
      )
        return false;
      next.sample = { channel: target, seconds: audio.currentTime };
      return (
        previous?.channel === target && audio.currentTime > previous.seconds
      );
    }
    if (!this.sounds(target) && this.sounds(lead)) return false;
    // Starts vary a little. After a few tries accept what is still unnoticed.
    if (Math.abs(delta) < (next.tries > 4 ? 0.08 : appleTolerance)) return true;
    // What is left of the head start is the time this device needs.
    if (next.early !== undefined)
      this.startLag = Math.max(0, Math.min(1, next.early - delta));
    this.aim(next, channels, seconds);
    return false;
  }

  private aim(next: Standby<S>, channels: Channel<S>[], seconds: number) {
    // Leave more room each time in case a busy device was late.
    const ahead = this.startLag + 0.07 + 0.3 * Math.min(next.tries, 4);
    const at = seconds + ahead;
    // Without sound at that point the start would be mute again.
    if (
      !channels.every(({ audio: { buffered } }) => {
        for (let i = 0; i < buffered.length; i++)
          if (buffered.start(i) <= at && buffered.end(i) > at + 0.5)
            return true;
        return false;
      })
    )
      return false;
    next.tries++;
    this.park(next, channels, at);
    this.schedule(next, channels, ahead - this.startLag);
    return true;
  }

  private schedule(next: Standby<S>, channels: Channel<S>[], wait: number) {
    const due = Date.now() + Math.max(0, wait * 1000);
    next.release = setTimeout(() => {
      next.release = undefined;
      if (this.standby !== next || !channels.every((c) => c.audio.paused))
        return;
      // Too late for this moment. The next check aims again.
      if (Date.now() > due + 30 || channels.some((c) => c.audio.seeking))
        return;
      this.unpark(next, channels);
    }, due - Date.now());
  }

  // A metadata event or a seek assignment alone does not prove sound is ready.
  // Start in silence, close the gap on the replacements only, and require two
  // stable samples before scheduling the transfer on the same AudioContext.
  private handoff(next: Standby<S>, lead: HTMLAudioElement) {
    const { remaining } = this;
    if (remaining <= 0 || left(next.lease) <= 0) return this.expire();
    const target = next.channels.find((c) => c.side === this.lead?.side);
    if (!target) return;
    const { audio } = target;
    if (apple()) {
      if (!this.join(next, target, remaining)) return;
    } else {
      if (!next.started.has(target)) return;
      let stocked = true;
      for (const channel of next.channels) {
        if (!this.stock(next, channel, lead.currentTime, remaining))
          stocked = false;
        if (this.standby !== next) return;
        this.follow(channel, lead.currentTime);
      }
      if (
        !stocked ||
        next.pending ||
        audio.paused ||
        audio.seeking ||
        audio.readyState < 3 ||
        Math.abs(audio.currentTime - lead.currentTime) >= handoffTolerance
      ) {
        next.sample = undefined;
        return;
      }
      if (next.sample?.channel !== target) {
        next.sample = { channel: target, seconds: audio.currentTime };
        return;
      }
      if (audio.currentTime <= next.sample.seconds) return;
    }
    this.outgoing = this.channels;
    this.channels = next.channels;
    this.standby = undefined;
    this.sequence++;
    this.armDeadline(next.lease);
    for (const channel of this.channels) {
      if (channel.audio.playbackRate !== 1) channel.audio.playbackRate = 1;
      channel.hold = 0;
      this.listen(channel);
    }
    this.position = audio.currentTime;
    this.mix(target, remaining > fade * 1000);
    this.drain = setTimeout(
      () => this.drainOutgoing(),
      Math.min(remaining, fade * 1000 + 20),
    );
  }

  private listen(channel: Channel<S>) {
    const { audio } = channel;
    audio.onloadedmetadata = () => {
      if (!audio.readyState || !this.channels.includes(channel)) return;
      if (!Number.isFinite(audio.duration) || audio.duration <= 0)
        return this.fail("media");
      this.metadata++;
      if (!this.ready || !this.lead) return;
      this.duration = this.endOf(this.lead);
      this.place(this.position);
      if (this.intent) this.start();
      else this.notify({ status: "paused" });
    };
    audio.onplaying = () => {
      if (!this.channels.includes(channel) || !this.intent || audio.paused)
        return;
      if (channel === this.lead) this.notify({ status: "playing" });
      this.align();
    };
    audio.onseeked = () => this.align();
    audio.onpause = () => {
      if (
        this.intent &&
        this.ready &&
        channel === this.lead &&
        audio.paused &&
        !audio.ended &&
        !audio.error
      )
        this.pause();
    };
    audio.onended = () => {
      if (channel === this.lead && this.intent) this.finish();
    };
    audio.ontimeupdate = () => {
      if (
        channel !== this.lead ||
        !this.ready ||
        !this.intent ||
        audio.paused ||
        !this.duration
      )
        return;
      this.position = audio.currentTime;
      if (this.position >= this.duration) return this.finish();
      this.notify({ seconds: this.position });
      if (this.remaining <= 0) return this.expire();
      if (!this.renewalBlocked && this.remaining <= renewal) void this.load();
    };
    audio.onerror = () => {
      if (!this.channels.includes(channel)) return;
      if (this.remaining <= 0) this.expire();
      else this.fail("media");
    };
  }

  private finish() {
    this.pause();
    this.position = this.duration;
    this.notify({ seconds: this.duration });
    this.ended();
  }

  private start() {
    if (this.remaining <= 0) return this.expire();
    this.renewalBlocked = false;
    this.sequence++;
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      if (this.remaining <= 0) return this.expire();
      if (this.holding) this.launch();
      this.align();
      const lead = this.lead?.audio;
      if (this.standby) {
        if (lead && !lead.paused && !lead.seeking && lead.readyState >= 3)
          this.handoff(this.standby, lead);
        else this.standby.sample = undefined;
      }
    }, 100);
    this.holding = apple() ? Date.now() + patience : 0;
    this.launch();
  }

  private launch() {
    if (
      Date.now() < this.holding &&
      this.channels.some(
        (c) => this.bufferedAhead(c) < opening && !this.openedSwiftly(c),
      )
    )
      return;
    this.holding = 0;
    for (const { audio } of this.channels) this.play(audio);
  }

  private play(audio: HTMLAudioElement) {
    const sequence = this.sequence;
    void audio.play().catch(() => {
      if (sequence === this.sequence && this.intent) this.playDenied();
    });
  }

  pause() {
    this.intent = false;
    if (this.lead && this.ready && this.request) {
      this.request.abort();
      this.request = undefined;
    }
    this.discardStandby();
    this.drainOutgoing();
    this.sequence++;
    clearInterval(this.timer);
    this.holding = 0;
    if (this.lead && this.ready) this.position = this.lead.audio.currentTime;
    for (const { audio } of this.channels) audio.pause();
    this.select(this.wanted);
    this.notify({ status: "paused", seconds: this.position });
  }

  resume() {
    this.intent = true;
    this.unlock();
    this.notify({ status: "loading" });
    if (this.position >= this.duration && this.duration) {
      this.position = 0;
      if (this.remaining > 0) this.place(0);
    }
    if (this.lead && this.remaining <= resumeMargin) this.clearChannels();
    if (!this.lead) return this.load();
    if (this.ready) this.start();
  }

  private place(seconds: number) {
    this.position = Math.max(0, Math.min(seconds, this.duration || Infinity));
    if (
      this.channels.some(
        ({ audio }) => audio.readyState && audio.currentTime !== this.position,
      )
    )
      this.asked = performance.now();
    for (const channel of this.channels) {
      const { audio } = channel;
      channel.hold = 0;
      if (audio.playbackRate !== 1) audio.playbackRate = 1;
      if (audio.readyState && audio.currentTime !== this.position)
        audio.currentTime = this.position;
    }
    this.notify({ seconds: this.position, duration: this.duration });
  }

  seek(seconds: number) {
    this.position = seconds;
    if (this.lease && this.remaining <= (this.intent ? 0 : resumeMargin)) {
      this.clearChannels();
      this.notify({ seconds });
      return this.load();
    }
    this.drainOutgoing();
    const next = this.standby;
    if (next) {
      next.sample = undefined;
      clearTimeout(next.release);
      next.release = undefined;
      next.early = undefined;
      for (const { audio } of next.channels) {
        if (this.standby !== next) break;
        if (!audio.readyState) continue;
        audio.currentTime = seconds;
        if (audio.paused && seconds < audio.duration && next.started.size)
          void this.playStandby(next, audio);
      }
    }
    this.place(seconds);
    if (this.ready && this.intent && !this.holding) {
      for (const { audio } of this.channels) {
        if (audio.paused && seconds < audio.duration) this.play(audio);
      }
    }
  }

  select(side: S) {
    this.wanted = side;
    const target = this.channels.find((c) => c.side === side);
    if (!target) return;
    if (!this.lead || !this.intent || !this.ready || this.holding) {
      const changed = target !== this.lead;
      this.mix(target, false);
      if (changed && this.ready && this.remaining > 0)
        this.place(this.position);
    } else this.align();
  }

  private align() {
    const lead = this.lead?.audio;
    if (
      !this.ready ||
      !lead ||
      lead.paused ||
      lead.seeking ||
      lead.readyState < 3
    )
      return;
    const now = performance.now();
    for (const channel of this.channels) {
      const { audio, side } = channel;
      if (
        audio === lead ||
        audio.seeking ||
        audio.paused ||
        audio.readyState < 3 ||
        lead.currentTime >= this.endOf(channel)
      )
        continue;
      const delta = audio.currentTime - lead.currentTime;
      const distance = Math.abs(delta);
      if (distance < (apple() ? 0.045 : 0.035) && side === this.wanted) {
        if (audio.playbackRate !== 1) audio.playbackRate = 1;
        this.mix(channel, true);
        return;
      }
      // Never seek the audible side. On WebKit measure the latency of each
      // background seek instead of repeatedly stalling it with rate changes.
      if (now < channel.hold || this.remaining <= 0) continue;
      if (apple()) {
        if (distance < 0.045) continue;
        this.followWebKit(channel, lead.currentTime, now);
      } else if (distance > 0.25) {
        audio.playbackRate = 1;
        audio.currentTime = Math.min(this.duration, lead.currentTime + 0.03);
        channel.hold = now + 400;
      } else {
        const rate =
          distance < 0.003 ? 1 : 1 - Math.max(-0.1, Math.min(0.1, delta * 1.8));
        if (audio.playbackRate !== rate) audio.playbackRate = rate;
      }
    }
  }
}
