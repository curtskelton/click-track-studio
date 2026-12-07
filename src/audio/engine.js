// engine.js — Plays the song and click track, and is the app's master clock.
//
// New concept — the Web Audio API: the browser's built-in audio system. We decode
// each file into an "AudioBuffer" (raw samples in memory) and play it through an
// "AudioContext", which has its own sample-accurate clock (ctx.currentTime).
// Because the app owns playback, we always know exactly which moment of the song
// you were HEARING when you pressed a key — that's what makes tap timing precise.
//
// Playback speed: at 50% the audio plays at half speed (and an octave lower, like a
// slowed-down record). Song time still maps exactly, so taps land in the right place.
//
// Scrubbing: while stopped, moving the playhead plays a tiny slice of audio from the
// new spot (like Premiere), so you can hear where you are. See scrub().
//
// Mute all: every sound goes through one last "master" volume, so one switch can
// silence everything at once (see setMasterMute), and one slider can turn it all up or
// down (setMasterVolume).
//
// Stems: any number of extra buffers (drums, bass…) that play in sync with the song,
// each through its own volume. Soloing a stem silences the song and the other stems.
//
// Metronome: a third buffer of ticks (made by metronome.js) that plays with the song.
//
// Looping: when a loop is set, every buffer is told to jump from the loop's end back to
// its start (the Web Audio "loop" feature), so it repeats seamlessly, sample-exact.
//
// Shuttle (J / K / L, like Premiere): L plays forward, J plays BACKWARD, each again for
// 2x (the most), K pauses. Web Audio can't play a buffer backwards, so the first time you
// press J, reversed copies of the song, click and stems are made (and kept until the
// files change); playing backward plays those, from the mirrored spot. (No metronome and
// no loop while playing backward.) Pausing goes back to normal: forward, at the speed
// menu's speed.

import { mediaUrl } from '../util/path.js';

export const SPEEDS = [1, 0.75, 0.5, 0.25];

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.songBuffer = null;
    this.clickBuffer = null;
    this.metroBuffer = null; // the metronome's ticks (see metronome.js)
    this.stems = [];         // [{ id, buffer, gain, volume, muted, solo }] (see stems.js)
    this.loop = null;        // { start, end } in seconds while looping, else null
    this.sources = [];
    this.playing = false;
    this.startCtxTime = 0; // audio-clock time when playback (re)started
    this.startPos = 0;     // song position (seconds) at that moment
    this.position = 0;     // song position while stopped
    this.rate = 1;         // playback speed (right now)
    this.userRate = 1;     // the speed menu's speed (what pausing goes back to)
    this.dir = 1;          // 1 forward, -1 backward (J)
    this.shuttling = false; // playing with J / L (see shuttle)
    this.reversed = new WeakMap(); // buffer → its reversed copy (made the first time J is used)
    this.mix = { songVolume: 1, clickVolume: 0.7, songMuted: false, songSolo: false, clickMuted: false, metronome: false, metronomeVolume: 0.6 };
    this.stemList = []; // the stems' mute / solo / volume settings (see setStemMix)
    this.listeners = new Set();
    this.scrubSources = [];  // the short slices playing while scrubbing
    this.lastScrub = 0;      // when the last slice started (performance.now())
    this.scrubAudio = true;  // play audio while scrubbing? (Playback menu)
    this.masterMuted = false; // the "mute everything" button
    this.masterVolume = 1;    // the slider next to it: 0…1 (remembered between sessions)
    try {
      const v = Number(localStorage.getItem('cts.masterVolume'));
      if (localStorage.getItem('cts.masterVolume') !== null && Number.isFinite(v)) this.masterVolume = Math.min(1, Math.max(0, v));
    } catch { /* default */ }
  }

  // Tell listeners about play / pause / seek / speed changes.
  on(fn) {
    this.listeners.add(fn);
  }

  emit() {
    for (const fn of this.listeners) fn();
  }

  ensureContext() {
    if (this.ctx) return;
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.songGain = this.ctx.createGain();
    this.clickGain = this.ctx.createGain();
    this.metroGain = this.ctx.createGain();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.masterMuted ? 0 : this.masterVolume;
    this.master.connect(this.ctx.destination);
    this.songGain.connect(this.master);
    this.clickGain.connect(this.master);
    this.metroGain.connect(this.master);
    this.setMix(this.mix);
  }

  // Read a file from disk and decode it to samples. Works for audio files and for
  // the audio inside most video files (mp4/mov with AAC audio, webm…).
  async decodeFile(path) {
    this.ensureContext();
    const response = await fetch(mediaUrl(path));
    if (!response.ok) throw new Error(`could not read the file (${response.status})`);
    const bytes = await response.arrayBuffer();
    return await this.ctx.decodeAudioData(bytes);
  }

  // A one-channel copy of one side of a stereo buffer (0 = left, 1 = right).
  // One-channel audio plays from both speakers, so you hear it in the middle.
  extractChannel(buffer, index) {
    this.ensureContext();
    const out = this.ctx.createBuffer(1, buffer.length, buffer.sampleRate);
    out.copyToChannel(buffer.getChannelData(Math.min(index, buffer.numberOfChannels - 1)), 0);
    return out;
  }

  setSong(buffer) {
    this.replaceBuffer(() => { this.songBuffer = buffer; });
  }

  setClick(buffer) {
    this.replaceBuffer(() => { this.clickBuffer = buffer; });
  }

  // The stems to play: [{ id, buffer, volume, muted, solo }]. While playing, it restarts
  // from the same spot so new stems join in.
  setStems(list) {
    this.ensureContext();
    for (const s of this.stems) s.gain.disconnect();
    this.replaceBuffer(() => {
      this.stems = list.filter((s) => s.buffer).map((s) => {
        const gain = this.ctx.createGain();
        gain.connect(this.master);
        return { id: s.id, buffer: s.buffer, gain };
      });
    });
    this.setStemMix(list);
  }

  // Volumes / mute / solo of the stems. Solo works across the song and the stems: as soon
  // as anything is soloed (a stem, or the song's S), only the soloed ones are heard.
  setStemMix(list) {
    this.stemList = list;
    this.setMix(this.mix);
  }
  applyStemGains() {
    const list = this.stemList || [];
    const anySolo = Boolean(this.mix.songSolo) || list.some((s) => s.solo);
    // (The song is silent when something else is soloed: the timeline dims it then.)
    this.stemSolo = anySolo && !this.mix.songSolo;
    for (const t of this.stems) {
      const s = list.find((x) => x.id === t.id);
      if (!s) continue;
      t.gain.gain.value = (anySolo ? s.solo : !s.muted) ? (s.volume ?? 1) : 0;
    }
  }

  // The metronome's buffer. Swapping it while playing restarts from the same spot.
  setMetronome(buffer) {
    if (this.playing && this.mix.metronome) this.replaceBuffer(() => { this.metroBuffer = buffer; });
    else this.metroBuffer = buffer; // picked up on the next play
  }

  // Loop between two song times (seconds), or pass null to stop looping. While playing,
  // it takes effect at once (jumping to the loop's start if the playhead is outside it).
  setLoop(loop) {
    const next = loop && loop.end - loop.start >= 0.05 ? { start: loop.start, end: loop.end } : null;
    const same = (a, b) => (!a && !b) || (a && b && Math.abs(a.start - b.start) < 1e-6 && Math.abs(a.end - b.end) < 1e-6);
    if (same(next, this.loop)) return;
    const at = this.currentTime();
    this.loop = next;
    if (this.playing) this.play(at);
  }

  replaceBuffer(apply) {
    const wasPlaying = this.playing;
    const at = this.currentTime();
    if (wasPlaying) this.pause();
    apply();
    this.position = Math.min(at, this.duration);
    if (wasPlaying) this.play(this.position);
    else this.emit();
  }

  // Forget all audio (used for New / Open project).
  clear() {
    if (this.playing) this.pause();
    this.songBuffer = null;
    this.clickBuffer = null;
    this.metroBuffer = null;
    for (const s of this.stems) s.gain.disconnect();
    this.stems = [];
    this.stemSolo = false;
    this.loop = null;
    this.position = 0;
    this.emit();
  }

  get duration() {
    return Math.max(this.songBuffer?.duration || 0, this.clickBuffer?.duration || 0, ...this.stems.map((s) => s.buffer.duration));
  }

  get hasAudio() {
    return Boolean(this.songBuffer || this.clickBuffer || this.stems.length);
  }

  // Volumes (0–1) and mutes. Takes the project settings object directly.
  setMix({ songVolume, clickVolume, songMuted, songSolo = false, clickMuted, metronome = false, metronomeVolume = 0.6 }) {
    const wasOn = this.mix.metronome;
    this.mix = { songVolume, clickVolume, songMuted, songSolo, clickMuted, metronome, metronomeVolume };
    this.applyStemGains();
    if (!this.songGain) return;
    const anySolo = songSolo || (this.stemList || []).some((s) => s.solo);
    this.songGain.gain.value = (anySolo ? songSolo : !songMuted) ? songVolume : 0;
    this.clickGain.gain.value = clickMuted ? 0 : clickVolume;
    this.metroGain.gain.value = metronome ? metronomeVolume : 0;
    // Switched on while playing: start the ticks too (they weren't started before).
    if (metronome && !wasOn && this.playing && this.metroBuffer) this.play(this.currentTime());
  }

  // Silence everything (or bring it back). Playback carries on, just quietly.
  setMasterMute(muted) {
    this.masterMuted = Boolean(muted);
    if (this.master) this.master.gain.value = this.masterMuted ? 0 : this.masterVolume;
    this.emit();
  }

  // The master volume slider (0…1). Moving it while muted turns the sound back on.
  setMasterVolume(v) {
    this.masterVolume = Math.min(1, Math.max(0, Number(v) || 0));
    this.masterMuted = false;
    if (this.master) this.master.gain.value = this.masterVolume;
    try { localStorage.setItem('cts.masterVolume', String(this.masterVolume)); } catch { /* not important */ }
    this.emit();
  }

  // The speed menu.
  setRate(rate) {
    this.userRate = rate;
    if (this.shuttling || rate === this.rate) return; // (J / L: back to it on pause)
    const at = this.currentTime();
    this.rate = rate;
    if (this.playing) this.play(at);
    else this.emit();
  }

  // J / L: play in a direction (1 forward, -1 backward) at a speed (1 or 2).
  shuttle(dir, speed) {
    if (!this.hasAudio) return false;
    const at = this.currentTime();
    this.dir = dir;
    this.rate = speed;
    this.shuttling = true;
    return this.play(at);
  }

  // The same buffer backwards (made once, then kept).
  reversedOf(buffer) {
    let r = this.reversed.get(buffer);
    if (!r) {
      r = this.ctx.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
      for (let c = 0; c < buffer.numberOfChannels; c++) {
        const from = buffer.getChannelData(c);
        const to = r.getChannelData(c);
        for (let i = 0, n = from.length; i < n; i++) to[i] = from[n - 1 - i];
      }
      this.reversed.set(buffer, r);
    }
    return r;
  }

  play(from = this.position) {
    if (!this.hasAudio) return false;
    this.ensureContext();
    this.stopScrub();
    this.stopSources();
    const back = this.dir < 0;
    if (back && from <= 0.01) { // (backward at the very start: nothing to play)
      this.resetShuttle();
      this.emit();
      return false;
    }
    if (!back && from >= this.duration - 0.01) from = 0; // at the end? start over
    from = Math.min(Math.max(0, from), this.duration);
    // Looping and outside the loop? Start at the loop's start. (Not when going backward.)
    const loop = !back && this.loop && this.loop.start < this.duration ? this.loop : null;
    if (loop && (from < loop.start - 1e-6 || from >= loop.end - 1e-6)) from = loop.start;
    if (this.ctx.state !== 'running') this.ctx.resume();

    // Schedule the start a tiny bit in the future so song and click start on
    // exactly the same sample, and we know that exact moment.
    const when = this.ctx.currentTime + 0.05;
    const startOne = (buffer, gain) => {
      if (!buffer) return;
      if (back) {
        // Backward: the reversed copy, from the mirrored spot. (A shorter buffer starts
        // once the playhead has come back to its end.)
        const src = this.ctx.createBufferSource();
        src.buffer = this.reversedOf(buffer);
        src.playbackRate.value = this.rate;
        src.connect(gain);
        const wait = Math.max(0, from - buffer.duration) / this.rate;
        src.start(when + wait, Math.max(0, buffer.duration - from));
        this.sources.push(src);
        return;
      }
      if (from >= buffer.duration) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = this.rate;
      if (loop) {
        src.loop = true;
        src.loopStart = loop.start;
        src.loopEnd = loop.end;
      }
      src.connect(gain);
      src.start(when, from);
      this.sources.push(src);
    };
    startOne(this.songBuffer, this.songGain);
    startOne(this.clickBuffer, this.clickGain);
    for (const s of this.stems) startOne(s.buffer, s.gain);
    const songSources = this.sources.length; // the metronome alone doesn't decide "the end"
    if (this.mix.metronome && !back) startOne(this.metroBuffer, this.metroGain);

    // When the song and click have finished, we've reached the end (backward: the start).
    let remaining = songSources;
    for (const src of this.sources.slice(0, songSources)) {
      src.onended = () => {
        remaining--;
        if (remaining === 0 && this.playing) {
          this.playing = false;
          this.sources = [];
          this.position = back ? 0 : this.duration;
          this.resetShuttle();
          this.emit();
        }
      };
    }

    this.startCtxTime = when;
    this.startPos = from;
    this.playLoop = loop; // the loop these sources were started with
    this.playing = true;
    this.emit();
    return true;
  }

  pause() {
    if (!this.playing) return;
    this.position = this.currentTime();
    this.stopSources();
    this.playing = false;
    this.resetShuttle();
    this.emit();
  }

  // After J / L: forward again, at the speed menu's speed.
  resetShuttle() {
    this.shuttling = false;
    this.dir = 1;
    this.rate = this.userRate;
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  seek(t) {
    const max = this.duration || Infinity;
    t = Math.min(Math.max(0, t), max);
    if (this.playing) {
      this.play(t);
    } else {
      this.position = t;
      this.emit();
    }
  }

  // Play a short slice of the song (and click) starting at time t, if stopped. Called
  // as the playhead is dragged (75 ms slices, at most one every ~40 ms) or stepped frame
  // by frame (exactly one frame's audio, every step: throttle false). A new slice cuts
  // the last one off. Each slice fades in and out very quickly so it doesn't pop.
  // Volumes and mutes apply, as when playing.
  scrub(t, ms = 75, { throttle = true } = {}) {
    if (!this.scrubAudio || this.playing || !this.hasAudio) return;
    const nowMs = performance.now();
    if (throttle && nowMs - this.lastScrub < 40) return;
    this.lastScrub = nowMs;
    this.ensureContext();
    if (this.ctx.state !== 'running') this.ctx.resume();
    this.stopScrub();
    const now = this.ctx.currentTime;
    const dur = ms / 1000;
    const fade = Math.min(0.006, dur / 5); // short slices (one frame) get shorter fades
    const tracks = [[this.songBuffer, this.songGain], [this.clickBuffer, this.clickGain], ...this.stems.map((s) => [s.buffer, s.gain])];
    for (const [buffer, out] of tracks) {
      if (!buffer || t >= buffer.duration) continue;
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0, now);
      env.gain.linearRampToValueAtTime(1, now + fade);
      env.gain.setValueAtTime(1, now + dur - fade);
      env.gain.linearRampToValueAtTime(0, now + dur);
      src.connect(env);
      env.connect(out);
      src.start(now, Math.max(0, t), dur);
      src.onended = () => {
        src.disconnect();
        env.disconnect();
      };
      this.scrubSources.push(src);
    }
  }

  stopScrub() {
    for (const src of this.scrubSources) {
      try { src.stop(); } catch { /* already stopped */ }
    }
    this.scrubSources = [];
  }

  stopSources() {
    for (const src of this.sources) {
      src.onended = null;
      try { src.stop(); } catch { /* already stopped */ }
      src.disconnect();
    }
    this.sources = [];
  }

  // Song position that is being HEARD right now.
  currentTime() {
    return this.songTimeAtPerf(performance.now());
  }

  // Song position that was being heard at a given performance.now() timestamp
  // (key events carry one, in e.timeStamp). getOutputTimestamp() tells us which
  // audio-clock moment is coming out of the speakers at which performance.now()
  // moment — this automatically includes the sound card's output delay.
  songTimeAtPerf(perfMs) {
    if (!this.playing) return this.position;
    const ctx = this.ctx;
    let ctxTime;
    const ts = ctx.getOutputTimestamp ? ctx.getOutputTimestamp() : null;
    if (ts && ts.performanceTime > 0) {
      ctxTime = ts.contextTime + (perfMs - ts.performanceTime) / 1000;
    } else {
      ctxTime = ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
    }
    if (this.dir < 0) { // backward (J)
      return Math.max(0, Math.min(this.startPos, this.startPos - (ctxTime - this.startCtxTime) * this.rate));
    }
    let t = Math.max(this.startPos, this.startPos + (ctxTime - this.startCtxTime) * this.rate);
    // Looping: past the loop's end means we've gone round again.
    const loop = this.playLoop;
    if (loop && t >= loop.end) t = loop.start + ((t - loop.start) % (loop.end - loop.start));
    return Math.min(t, this.duration);
  }
}
