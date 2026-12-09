const MOODS = {
  'cosmic-pulse': {
    label: '深空脉动 · 96 BPM', bpm: 96, cutoff: 860, delay: 0.75,
    chords: [[38, 57, 60, 64, 65], [34, 57, 60, 62, 65],
      [41, 57, 60, 65, 67], [36, 55, 58, 62, 64]],
    arp: [0, 2, 1, 3, 2, 0, 3, 1],
  },
  'cyber-arp': {
    label: '赛博琶音 · 124 BPM', bpm: 124, cutoff: 1900, delay: 0.5,
    chords: [[42, 57, 61, 64, 66], [38, 57, 61, 62, 66],
      [45, 57, 59, 61, 64], [40, 56, 59, 62, 64]],
    arp: [0, 1, 3, 2, 4, 1, 2, 3],
  },
  'ambient-drift': {
    label: '量子漂移 · 76 BPM', bpm: 76, cutoff: 630, delay: 0.75,
    chords: [[36, 55, 59, 64, 66], [33, 55, 59, 60, 64],
      [38, 54, 57, 60, 64], [43, 57, 59, 62, 66]],
    arp: [2, 4, 1, 3, 4, 0, 3, 1],
  },
};

const gainFloor = 0.0001;
const scheduleAheadTime = 0.12;
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const unit = (value) => Math.min(1, Math.max(0, value));
const moodKey = (value) => Object.hasOwn(MOODS, value) ? value : 'cosmic-pulse';

export class AudioEngine {
  constructor() {
    this.mode = 'idle';
    this.isPlaying = false;
    this.trackLabel = '';
    this.currentMood = 'cosmic-pulse';
    this.volume = 0.7;
    this.spectrum = new Uint8Array(64);
    this.bands = [0, 0, 0, 0];
    this.beatImpulse = 0;
    this.clock = 0;
    this.request = 0;
    this.disposed = false;
    this._resetBeat();
  }

  _resetBeat() {
    this.bassAverage = 0;
    this.previousBass = 0;
    this.lastBeat = -Infinity;
    this.beatImpulse = 0;
  }

  async _ready() {
    if (this.disposed) throw new Error('AudioEngine has been disposed.');
    if (!this.audioCtx) {
      const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      if (!Context) throw new Error('Web Audio is unavailable.');
      const ctx = this.audioCtx = new Context();
      this.masterGain = ctx.createGain();
      this.masterGain.gain.value = this.volume;
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.minDecibels = -85;
      this.analyser.maxDecibels = -20;
      this.analyser.smoothingTimeConstant = 0.35;
      this.masterGain.connect(this.analyser);
      this.masterGain.connect(ctx.destination);
      this.bins = new Uint8Array(this.analyser.frequencyBinCount);
      const low = Math.max(20, ctx.sampleRate / this.analyser.fftSize);
      const high = Math.min(20000, ctx.sampleRate / 2);
      this.barEdges = Array.from({ length: 65 }, (_, i) => low * (high / low) ** (i / 64));
    }
    if (this.audioCtx.state !== 'running') await this.audioCtx.resume();
  }

  async startProceduralSynth(mood = 'cosmic-pulse') {
    const request = ++this.request;
    await this._ready();
    if (request !== this.request) return;
    this._clearSource();
    this.currentMood = moodKey(mood);
    this.mode = 'synth';
    this.trackLabel = MOODS[this.currentMood].label;
    this.step = 0;
    this.isPlaying = true;
    this._beginSynth();
  }

  setSynthMood(mood) {
    const next = moodKey(mood);
    if (next === this.currentMood) return;
    this.currentMood = next;
    if (this.mode !== 'synth') return;
    this.trackLabel = MOODS[next].label;
    this.step = 0;
    if (this.isPlaying) {
      this._endSynth();
      this._beginSynth();
    }
  }

  getSynthMood() {
    return this.currentMood;
  }

  async loadAudioFile(file) {
    const request = ++this.request;
    await this._ready();
    if (request !== this.request) return;
    const bytes = await file.arrayBuffer();
    if (request !== this.request) return;
    const buffer = await this.audioCtx.decodeAudioData(bytes);
    if (request !== this.request) return;
    this._clearSource();
    this.fileBuffer = buffer;
    this.fileOffset = 0;
    this.mode = 'file';
    this.trackLabel = file.name;
    this._playFile();
    this.isPlaying = true;
  }

  _playFile() {
    const ctx = this.audioCtx;
    const source = ctx.createBufferSource();
    source.buffer = this.fileBuffer;
    source.loop = true;
    source.connect(this.masterGain);
    source.start(0, this.fileOffset);
    this.fileStarted = ctx.currentTime;
    this.fileSource = source;
  }

  _stopFile() {
    if (!this.fileSource) return;
    this.fileSource.stop();
    this.fileSource.disconnect();
    this.fileSource = null;
  }

  async startMicrophone() {
    if (!globalThis.navigator?.mediaDevices?.getUserMedia) {
      throw new Error('Microphone capture requires a supported secure context.');
    }
    const request = ++this.request;
    await this._ready();
    if (request !== this.request) return;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (request !== this.request) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    let source;
    try {
      source = this.audioCtx.createMediaStreamSource(stream);
      source.connect(this.analyser);
    } catch (error) {
      for (const track of stream.getTracks()) track.stop();
      throw error;
    }
    this._clearSource();
    this.micStream = stream;
    this.micSource = source;
    for (const track of stream.getAudioTracks()) {
      track.addEventListener('ended', () => {
        if (this.micStream === stream && stream.getAudioTracks().every((item) => item.readyState === 'ended')) {
          this._clearSource();
        }
      }, { once: true });
    }
    this.mode = 'mic';
    this.trackLabel = '麦克风实时拾音';
    this.isPlaying = true;
  }

  async togglePlayPause() {
    if (this.mode === 'idle') {
      await this.startProceduralSynth(this.currentMood);
      return this.isPlaying;
    }
    const request = ++this.request;
    if (this.isPlaying) {
      if (this.mode === 'synth') {
        this.step = this.synth.pending.find(({ time }) => time > this.audioCtx.currentTime)?.step ?? this.step;
        this._endSynth();
      } else if (this.mode === 'file') {
        this.fileOffset = (this.fileOffset + this.audioCtx.currentTime - this.fileStarted) % this.fileBuffer.duration;
        this._stopFile();
      } else {
        for (const track of this.micStream.getAudioTracks()) track.enabled = false;
      }
      this.isPlaying = false;
      this._resetBeat();
    } else {
      await this._ready();
      if (request !== this.request) return this.isPlaying;
      if (this.mode === 'synth') this._beginSynth();
      else if (this.mode === 'file') this._playFile();
      else if (this.mode === 'mic') {
        for (const track of this.micStream.getAudioTracks()) track.enabled = true;
      }
      this.isPlaying = this.mode !== 'idle';
    }
    return this.isPlaying;
  }

  _clearSource() {
    this._endSynth();
    this._stopFile();
    this.fileBuffer = null;
    this.micSource?.disconnect();
    if (this.micStream) for (const track of this.micStream.getTracks()) track.stop();
    this.micSource = null;
    this.micStream = null;
    this.isPlaying = false;
    this.mode = 'idle';
    this.trackLabel = '';
    this._resetBeat();
  }

  stop() {
    ++this.request;
    this._clearSource();
  }

  setVolume(vol) {
    if (!Number.isFinite(vol)) return;
    this.volume = unit(vol);
    this.masterGain?.gain.setTargetAtTime(this.volume, this.audioCtx.currentTime, 0.025);
  }

  getVolume() {
    return this.volume;
  }

  _prepareSounds() {
    if (this.impulse) return;
    const ctx = this.audioCtx;
    const impulse = ctx.createBuffer(2, Math.ceil(2.2 * ctx.sampleRate), ctx.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const samples = impulse.getChannelData(channel);
      for (let i = 0; i < samples.length; i++) {
        const progress = i / samples.length;
        samples[i] = (Math.random() * 2 - 1) * Math.min(1, progress * 140)
          * Math.exp(-6.6 * progress) * (1 - progress);
      }
    }
    this.impulse = impulse;
    this.noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.15), ctx.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    this.drive = Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 1.85) / Math.tanh(1.85));
  }

  _beginSynth() {
    this._prepareSounds();
    const ctx = this.audioCtx;
    const mood = MOODS[this.currentMood];
    const beat = 60 / mood.bpm;
    const output = ctx.createGain();
    const send = ctx.createGain();
    const reverb = ctx.createConvolver();
    const wet = ctx.createGain();
    output.gain.value = 0.8;
    output.connect(this.masterGain);
    reverb.buffer = this.impulse;
    wet.gain.value = 0.32;
    send.connect(reverb).connect(wet).connect(output);

    const nodes = [output, send, reverb, wet];
    for (const side of [-1, 1]) {
      const delay = ctx.createDelay(2);
      const lowpass = ctx.createBiquadFilter();
      const feedback = ctx.createGain();
      const pan = ctx.createStereoPanner();
      const echo = ctx.createGain();
      delay.delayTime.value = beat * (mood.delay + (side > 0 ? 0.25 : 0));
      lowpass.frequency.value = 2400;
      feedback.gain.value = 0.31;
      pan.pan.value = side * 0.78;
      echo.gain.value = 0.23;
      send.connect(delay).connect(lowpass).connect(feedback).connect(delay);
      lowpass.connect(pan).connect(echo).connect(output);
      echo.connect(reverb);
      nodes.push(delay, lowpass, feedback, pan, echo);
    }
    this.synth = { output, send, nodes, voices: new Set(), beat, pending: [],
      nextTime: ctx.currentTime + 0.025 };
    this._schedule();
    this.scheduler = setInterval(() => this._schedule(), 25);
  }

  _endSynth() {
    if (!this.synth) return;
    clearInterval(this.scheduler);
    for (const voice of this.synth.voices) {
      for (const source of voice.sources) source.stop();
      for (const node of voice.nodes) node.disconnect();
    }
    for (const node of this.synth.nodes) node.disconnect();
    this.synth = null;
  }

  _voice(time, duration, sources, nodes) {
    const voices = this.synth.voices;
    const voice = { sources, nodes: [...sources, ...nodes] };
    voices.add(voice);
    sources[0].onended = () => {
      if (!voices.delete(voice)) return;
      for (const node of voice.nodes) node.disconnect();
    };
    for (const source of sources) {
      source.start(time);
      source.stop(time + duration);
    }
  }

  _envelope(time, length, level, attack) {
    const gain = this.audioCtx.createGain();
    gain.gain.setValueAtTime(gainFloor, time);
    gain.gain.exponentialRampToValueAtTime(level, time + attack);
    gain.gain.exponentialRampToValueAtTime(gainFloor, time + length);
    return gain;
  }

  _kick(time, soft) {
    const ctx = this.audioCtx;
    const kick = ctx.createOscillator();
    const tail = ctx.createOscillator();
    const drive = ctx.createWaveShaper();
    const body = this._envelope(time, 0.25, soft ? 0.21 : 0.47, 0.005);
    const sub = this._envelope(time, 0.38, soft ? 0.12 : 0.22, 0.028);
    kick.frequency.setValueAtTime(135, time);
    kick.frequency.exponentialRampToValueAtTime(38, time + 0.13);
    tail.frequency.value = 42;
    drive.curve = this.drive;
    drive.oversample = '2x';
    kick.connect(body).connect(drive).connect(this.synth.output);
    tail.connect(sub).connect(this.synth.output);
    this._voice(time, 0.39, [kick, tail], [body, sub, drive]);
  }

  _bass(time, note, length, level) {
    const ctx = this.audioCtx;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = this._envelope(time, length, level, 0.018);
    osc.type = 'sawtooth';
    osc.frequency.value = hz(note);
    filter.Q.value = 3;
    filter.frequency.setValueAtTime(160, time);
    filter.frequency.exponentialRampToValueAtTime(720, time + 0.035);
    filter.frequency.exponentialRampToValueAtTime(180, time + length * 0.82);
    osc.connect(filter).connect(gain).connect(this.synth.output);
    this._voice(time, length + 0.01, [osc], [filter, gain]);
  }

  _harmony(time, note, length, cutoff, level, pad, position) {
    const ctx = this.audioCtx;
    const saw = ctx.createOscillator();
    const triangle = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const modulation = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const gain = this._envelope(time, length, level, pad ? length * 0.29 : 0.012);
    const pan = ctx.createStereoPanner();
    saw.type = 'sawtooth';
    triangle.type = 'triangle';
    saw.frequency.value = triangle.frequency.value = hz(note);
    saw.detune.value = -9;
    triangle.detune.value = 9;
    filter.frequency.value = cutoff;
    filter.Q.value = pad ? 1.7 : 3.2;
    lfo.frequency.value = pad ? 0.22 : 1.7;
    modulation.gain.value = cutoff * 0.23;
    pan.pan.value = position;
    lfo.connect(modulation).connect(filter.frequency);
    saw.connect(filter);
    triangle.connect(filter);
    filter.connect(gain).connect(pan);
    pan.connect(this.synth.output);
    pan.connect(this.synth.send);
    this._voice(time, length + 0.02, [saw, triangle, lfo], [filter, gain, pan, modulation]);
  }

  _hat(time, open, level) {
    const ctx = this.audioCtx;
    const noise = ctx.createBufferSource();
    const highpass = ctx.createBiquadFilter();
    const length = open ? 0.09 : 0.035;
    const gain = this._envelope(time, length, level, 0.003);
    const pan = ctx.createStereoPanner();
    noise.buffer = this.noise;
    highpass.type = 'highpass';
    highpass.frequency.value = 6500;
    pan.pan.value = open ? 0.24 : -0.18;
    noise.connect(highpass).connect(gain).connect(pan);
    pan.connect(this.synth.output);
    pan.connect(this.synth.send);
    this._voice(time, length + 0.005, [noise], [highpass, gain, pan]);
  }

  _schedule() {
    const synth = this.synth;
    const now = this.audioCtx.currentTime;
    const interval = synth.beat / 4;
    synth.pending = synth.pending.filter(({ time }) => time > now);
    if (synth.nextTime < now) {
      // Re-enter on a bar after a throttled timer so the chord and downbeat return together.
      this.step = Math.ceil(this.step / 16) * 16;
      synth.nextTime = now + 0.015;
    }
    while (synth.nextTime < now + scheduleAheadTime) {
      synth.pending.push({ time: synth.nextTime, step: this.step });
      this._playStep(synth.nextTime, this.step++, synth.beat);
      synth.nextTime += interval;
    }
  }

  _playStep(time, step, beat) {
    const mood = MOODS[this.currentMood];
    const cyber = this.currentMood === 'cyber-arp';
    const ambient = this.currentMood === 'ambient-drift';
    const bar = Math.floor(step / 16);
    const slot = step % 16;
    const [root, ...chord] = mood.chords[bar % mood.chords.length];
    if (slot === 0 || (cyber ? slot % 4 === 0 : !ambient && slot === 10)) this._kick(time, ambient);
    if (cyber ? slot % 4 === 2 || slot === 15 : slot === 2 || (!ambient && slot === 12)) {
      this._bass(time, root + (slot === 15 ? 12 : 0), beat * (cyber ? 0.36 : 1.3), ambient ? 0.048 : 0.125);
    }
    if (slot === 0) {
      const voicing = [root + 12, ...chord];
      for (let i = 0; i < voicing.length; i++) {
        this._harmony(time, voicing[i], beat * (ambient ? 5.5 : 4.5),
          mood.cutoff * 0.8, ambient ? 0.049 : 0.032, true, (i - 2) * 0.24);
      }
    }
    if (cyber || (ambient ? slot === 3 || slot === 11 : slot % 4 === 2)) {
      const index = mood.arp[(cyber ? step : bar * 4 + Math.floor(slot / 4)) % mood.arp.length];
      const octave = cyber && slot % 2 === 0 ? 0 : 12;
      this._harmony(time, chord[index % chord.length] + octave, beat * (cyber ? 0.36 : ambient ? 1.65 : 0.9),
        mood.cutoff * (ambient ? 3.4 : 1.3), cyber ? 0.09 : 0.055, false, slot % 4 < 2 ? -0.35 : 0.35);
    }
    if (cyber ? slot % 2 === 0 : ambient ? slot === 13 : slot % 4 === 2) {
      this._hat(time, slot % 4 === 2 || ambient, ambient ? 0.045 : cyber ? 0.14 : 0.095);
    }
  }

  _band(low, high, peakWeight) {
    const binHz = this.audioCtx.sampleRate / this.analyser.fftSize;
    const first = Math.max(1, Math.min(this.bins.length - 1, Math.floor(low / binHz + 0.5)));
    const end = Math.min(this.bins.length, Math.max(first + 1, Math.ceil(high / binHz - 0.5)));
    let squares = 0;
    let peak = 0;
    for (let i = first; i < end; i++) {
      const value = this.bins[i] / 255;
      squares += value * value;
      peak = Math.max(peak, value);
    }
    return peak * peakWeight + Math.sqrt(squares / (end - first)) * (1 - peakWeight);
  }

  getTelemetry(dt = 1 / 60) {
    const delta = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    this.clock += delta;
    this.beatImpulse = Math.max(0, this.beatImpulse - delta * 3.2);
    if (this.isPlaying && this.mode !== 'idle') {
      this.analyser.getByteFrequencyData(this.bins);
      const raw = [this._band(24, 78, 0.55), this._band(78, 250, 0.42),
        this._band(250, 2600, 0.34), this._band(2600, 18000, 0.39)];
      const onset = raw[0] * 0.66 + raw[1] * 0.34;
      if (onset > this.previousBass && onset > this.bassAverage * 1.32 + 0.06 && this.clock - this.lastBeat >= 0.16) {
        this.lastBeat = this.clock;
        this.beatImpulse = 1;
      }
      this.previousBass = onset;
      this.bassAverage += (onset - this.bassAverage) * (1 - Math.exp(-delta / 0.55));
      for (let i = 0; i < raw.length; i++) {
        const response = raw[i] > this.bands[i] ? 0.035 : 0.12;
        this.bands[i] += (raw[i] - this.bands[i]) * (1 - Math.exp(-delta / response));
      }
      for (let i = 0; i < this.spectrum.length; i++) {
        this.spectrum[i] = Math.round(255 * this._band(this.barEdges[i], this.barEdges[i + 1], 0.64));
      }
    } else {
      const breath = Math.sin(this.clock * 1.45);
      this.bands[0] = 0.12 + 0.04 * breath;
      this.bands[1] = 0.09 + 0.026 * Math.sin(this.clock * 1.45 - 0.5);
      this.bands[2] = 0.063 + 0.022 * Math.sin(this.clock * 1.1 - 0.9);
      this.bands[3] = 0.037 + 0.016 * Math.sin(this.clock * 1.83);
      for (let i = 0; i < this.spectrum.length; i++) {
        this.spectrum[i] = Math.round(8 + 21 * Math.exp(-i / 29) * (0.55 + 0.45 * Math.sin(this.clock * 1.8 - i * 0.26)));
      }
    }
    const [subBass, bass, mid, treble] = this.bands;
    return { mode: this.mode, isPlaying: this.isPlaying, trackLabel: this.trackLabel,
      subBass, bass, mid, treble, energy: subBass * 0.25 + bass * 0.3 + mid * 0.28 + treble * 0.17,
      beatImpulse: this.beatImpulse, spectrum: this.spectrum };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    if (this.audioCtx && this.audioCtx.state !== 'closed') {
      this.masterGain.disconnect();
      this.analyser.disconnect();
      void this.audioCtx.close().catch(() => {});
    }
  }
}
