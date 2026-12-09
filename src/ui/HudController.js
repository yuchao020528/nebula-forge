import { PRESETS, SYNTH_MOODS, presetList } from '../presets.js';

const SLIDER_DEFS = [
  { group: 'physics', key: 'particleCount', label: '粒子规模 (Particles)', min: 15000, max: 102400, step: 1000, fmt: (v) => Math.round(v).toLocaleString() },
  { group: 'physics', key: 'turbulence', label: '旋度湍流 (Curl Noise)', min: 0, max: 3.0, step: 0.05, fmt: (v) => v.toFixed(2) },
  { group: 'physics', key: 'noiseScale', label: '空间频率 (Noise Scale)', min: 0.15, max: 2.5, step: 0.05, fmt: (v) => v.toFixed(2) },
  { group: 'physics', key: 'gravity', label: '引力常数 (Gravity)', min: -2.0, max: 3.5, step: 0.05, fmt: (v) => v.toFixed(2) },
  { group: 'physics', key: 'vortexSpin', label: '吸积自旋 (Vortex Spin)', min: 0, max: 3.0, step: 0.05, fmt: (v) => v.toFixed(2) },
  { group: 'physics', key: 'damping', label: '流体阻尼 (Damping)', min: 0.88, max: 0.992, step: 0.002, fmt: (v) => v.toFixed(3) },
  { group: 'visual', key: 'audioReactivity', label: '音频耦合增益 (Reactivity)', min: 0, max: 2.5, step: 0.05, fmt: (v) => v.toFixed(2) },
  { group: 'visual', key: 'particleSize', label: '星尘光斑尺寸 (Point Size)', min: 0.4, max: 3.0, step: 0.05, fmt: (v) => v.toFixed(2) },
  { group: 'visual', key: 'bloomStrength', label: 'HDR 辉光强度 (Bloom)', min: 0, max: 2.6, step: 0.05, fmt: (v) => v.toFixed(2) },
  { group: 'visual', key: 'bloomRadius', label: '辉光扩散半径 (Radius)', min: 0.15, max: 1.5, step: 0.05, fmt: (v) => v.toFixed(2) },
  { group: 'visual', key: 'bloomThreshold', label: '辉光触发阈值 (Threshold)', min: 0.0, max: 0.75, step: 0.02, fmt: (v) => v.toFixed(2) },
];

export class HudController {
  constructor(rootEl, { initialPresetId, onParamChange, onPresetSelect, onTogglePlay, onSelectSynth, onSynthMoodChange, onUploadFile, onStartMic, onVolumeChange, onShockwave, onResetCamera, onScreenshot }) {
    this.rootEl = rootEl;
    this.callbacks = {
      onParamChange,
      onPresetSelect,
      onTogglePlay,
      onSelectSynth,
      onSynthMoodChange,
      onUploadFile,
      onStartMic,
      onVolumeChange,
      onShockwave,
      onResetCamera,
      onScreenshot,
    };

    this.activePresetId = initialPresetId;
    this.currentParams = { ...PRESETS[initialPresetId].params };
    this.sliderInputs = new Map();
    this.sliderValueEls = new Map();
    this.colorInputs = new Map();
    this.hudHidden = false;
    this.toastTimer = null;

    this._render();
    this._bindGlobalShortcuts();
    this.syncControlsFromParams(this.currentParams, PRESETS[initialPresetId].mood);
  }

  _render() {
    const moodOptionsHtml = SYNTH_MOODS.map(
      (m) => `<option value="${m.id}">${m.label}</option>`
    ).join('');

    const presetsHtml = presetList()
      .map(
        (p) => `
        <button class="preset-card ${p.id === this.activePresetId ? 'active' : ''}" data-preset="${p.id}">
          <div class="preset-swatch" style="background: linear-gradient(90deg, ${p.params.primaryColor}, ${p.params.secondaryColor}, ${p.params.accentColor})"></div>
          <div class="preset-name">${p.name}</div>
          <div class="preset-sub">${p.subtitle}</div>
        </button>`
      )
      .join('');

    const renderSliders = (group) =>
      SLIDER_DEFS.filter((d) => d.group === group)
        .map(
          (d) => `
          <div class="slider-row">
            <div class="slider-head">
              <span>${d.label}</span>
              <span class="slider-val" data-val-for="${d.key}">--</span>
            </div>
            <input type="range" data-slider="${d.key}" min="${d.min}" max="${d.max}" step="${d.step}" />
          </div>`
        )
        .join('');

    this.rootEl.innerHTML = `
      <button class="hud-restore-btn" id="btn-restore-hud">👁️ 显示控制台 (H)</button>

      <header class="hud-panel hud-topbar">
        <div class="brand-row">
          <span class="brand-orb" id="brand-orb"></span>
          <span class="brand-title">NebulaForge</span>
          <span class="brand-badge">WebGL2 GPGPU × Codex</span>
        </div>
        <div class="telemetry-row">
          <span class="metric-chip">FPS <strong id="metric-fps">60</strong></span>
          <span class="metric-chip">粒子 <strong id="metric-particles">82,000</strong></span>
          <span class="metric-chip">内核 <strong id="metric-mode">GPGPU</strong></span>
          <span class="metric-chip">低频能量 <strong id="metric-bass">0%</strong></span>
        </div>
        <div class="hud-hints">
          拖拽: 3D 运镜 · 滚轮: 缩放 · 悬停: 局部引力 · 空格: 冲击波 · H: 纯净全屏
        </div>
      </header>

      <section class="hud-panel hud-deck">
        <div class="deck-top">
          <div class="audio-controls">
            <button class="primary-play-btn" id="btn-play-toggle">
              <span id="play-icon">▶</span>
              <span id="play-label">启动内置星云律动</span>
            </button>
            <button class="mode-btn active" id="btn-mode-synth" title="使用内置 Web Audio 电子合成器">🎹 合成器</button>
            <select class="mood-select" id="select-synth-mood" aria-label="合成器曲风">${moodOptionsHtml}</select>
            <button class="mode-btn" id="btn-mode-file" title="加载或拖入本地 MP3/WAV/OGG 音乐">🎵 本地音乐</button>
            <button class="mode-btn" id="btn-mode-mic" title="使用麦克风实时环境声音驱动">🎙️ 麦克风</button>
            <input type="file" id="audio-file-input" accept="audio/*" hidden />
          </div>

          <div class="quick-actions">
            <button class="shock-btn" id="btn-shockwave" title="触发径向引力冲击波 (快捷键 Space)">💥 冲击波</button>
            <button class="icon-btn" id="btn-screenshot" title="保存当前高清星云壁纸 PNG">📸 截图</button>
            <button class="icon-btn" id="btn-hide-hud" title="隐藏 UI 纯净观赏 (快捷键 H)">👁️</button>
          </div>
        </div>

        <div class="deck-bottom">
          <div class="spectrum-wrap">
            <canvas id="spectrum-canvas" width="512" height="64"></canvas>
            <span class="track-status" id="track-status">待机呼吸态 · 点击左侧播放内置合成器或拖入音频</span>
          </div>
          <div class="volume-wrap">
            <span>🔊</span>
            <input type="range" id="volume-slider" min="0" max="1" step="0.01" value="0.75" aria-label="音量" />
          </div>
        </div>
      </section>

      <aside class="hud-panel hud-inspector" id="inspector-drawer">
        <div class="inspector-header">
          <h2>着色器与力场调参台</h2>
          <button class="icon-btn" id="btn-collapse-inspector">收起</button>
        </div>
        <div class="inspector-body">
          <div>
            <div class="section-label"><span>宇宙视觉预设 (Presets)</span></div>
            <div class="preset-grid" id="preset-grid">${presetsHtml}</div>
          </div>

          <div>
            <div class="section-label"><span>光谱三色映射 (Spectral Palette)</span></div>
            <div class="color-row">
              <label class="color-cell">
                <input type="color" data-color="primaryColor" />
                <span>核心主色</span>
              </label>
              <label class="color-cell">
                <input type="color" data-color="secondaryColor" />
                <span>外旋次色</span>
              </label>
              <label class="color-cell">
                <input type="color" data-color="accentColor" />
                <span>高能星火</span>
              </label>
            </div>
          </div>

          <div>
            <div class="section-label"><span>3D 流体与引力物理 (Fluid & Gravity)</span></div>
            <div class="control-group">${renderSliders('physics')}</div>
          </div>

          <div>
            <div class="section-label"><span>GLSL 光斑与 HDR 辉光 (Bloom & Shader)</span></div>
            <div class="control-group">${renderSliders('visual')}</div>
          </div>

          <div class="inline-actions">
            <label class="toggle-label">
              <input type="checkbox" id="chk-auto-orbit" checked />
              <span>自动环绕运镜</span>
            </label>
            <button class="icon-btn" id="btn-reset-camera">重置镜头视角</button>
          </div>
        </div>
      </aside>

      <div class="drop-overlay" id="drop-overlay">
        <h3>🎵 松开鼠标导入音频驱动星云</h3>
        <p>支持 MP3 / WAV / OGG / FLAC 本地音频实时频谱解析</p>
      </div>

      <div class="hud-toast" id="hud-toast"></div>
    `;

    this.fpsEl = this.rootEl.querySelector('#metric-fps');
    this.particlesEl = this.rootEl.querySelector('#metric-particles');
    this.modeEl = this.rootEl.querySelector('#metric-mode');
    this.bassEl = this.rootEl.querySelector('#metric-bass');
    this.brandOrbEl = this.rootEl.querySelector('#brand-orb');

    this.playBtn = this.rootEl.querySelector('#btn-play-toggle');
    this.playIcon = this.rootEl.querySelector('#play-icon');
    this.playLabel = this.rootEl.querySelector('#play-label');
    this.btnModeSynth = this.rootEl.querySelector('#btn-mode-synth');
    this.btnModeFile = this.rootEl.querySelector('#btn-mode-file');
    this.btnModeMic = this.rootEl.querySelector('#btn-mode-mic');
    this.moodSelect = this.rootEl.querySelector('#select-synth-mood');
    this.fileInput = this.rootEl.querySelector('#audio-file-input');
    this.trackStatusEl = this.rootEl.querySelector('#track-status');
    this.spectrumCanvas = this.rootEl.querySelector('#spectrum-canvas');
    this.spectrumCtx = this.spectrumCanvas.getContext('2d');
    this.autoOrbitChk = this.rootEl.querySelector('#chk-auto-orbit');
    this.inspectorDrawer = this.rootEl.querySelector('#inspector-drawer');
    this.dropOverlay = this.rootEl.querySelector('#drop-overlay');
    this.toastEl = this.rootEl.querySelector('#hud-toast');

    SLIDER_DEFS.forEach((def) => {
      const input = this.rootEl.querySelector(`[data-slider="${def.key}"]`);
      const valEl = this.rootEl.querySelector(`[data-val-for="${def.key}"]`);
      this.sliderInputs.set(def.key, input);
      this.sliderValueEls.set(def.key, { el: valEl, fmt: def.fmt });

      input.addEventListener('input', () => {
        const num = parseFloat(input.value);
        this.currentParams[def.key] = num;
        valEl.textContent = def.fmt(num);
        this.callbacks.onParamChange({ [def.key]: num });
      });
    });

    ['primaryColor', 'secondaryColor', 'accentColor'].forEach((key) => {
      const input = this.rootEl.querySelector(`[data-color="${key}"]`);
      this.colorInputs.set(key, input);
      input.addEventListener('input', () => {
        this.currentParams[key] = input.value;
        this._updateThemeAccent();
        this.callbacks.onParamChange({ [key]: input.value });
      });
    });

    this.rootEl.querySelectorAll('.preset-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-preset');
        const preset = PRESETS[id];
        if (!preset) return;
        this.activePresetId = id;
        this.rootEl.querySelectorAll('.preset-card').forEach((b) => b.classList.toggle('active', b === btn));
        this.syncControlsFromParams(preset.params, preset.mood);
        this.callbacks.onPresetSelect(preset);
        this.showToast(`已切换预设：${preset.name}`);
      });
    });

    this.autoOrbitChk.addEventListener('change', () => {
      const autoOrbit = this.autoOrbitChk.checked;
      this.currentParams.autoOrbit = autoOrbit;
      this.callbacks.onParamChange({ autoOrbit });
    });

    this.rootEl.querySelector('#btn-reset-camera').addEventListener('click', () => {
      this.callbacks.onResetCamera();
      this.showToast('已重置三维镜头视角');
    });

    this.playBtn.addEventListener('click', () => this.callbacks.onTogglePlay());

    this.btnModeSynth.addEventListener('click', () => {
      this.callbacks.onSelectSynth(this.moodSelect.value);
    });

    this.moodSelect.addEventListener('change', () => {
      this.callbacks.onSynthMoodChange(this.moodSelect.value);
    });

    this.btnModeFile.addEventListener('click', () => this.fileInput.click());
    this.fileInput.addEventListener('change', () => {
      const file = this.fileInput.files && this.fileInput.files[0];
      if (file) {
        this.callbacks.onUploadFile(file);
        this.fileInput.value = '';
      }
    });

    this.btnModeMic.addEventListener('click', () => this.callbacks.onStartMic());

    this.rootEl.querySelector('#volume-slider').addEventListener('input', (e) => {
      this.callbacks.onVolumeChange(parseFloat(e.target.value));
    });

    this.rootEl.querySelector('#btn-shockwave').addEventListener('click', () => {
      this.callbacks.onShockwave();
    });

    this.rootEl.querySelector('#btn-screenshot').addEventListener('click', () => {
      this.callbacks.onScreenshot();
    });

    this.rootEl.querySelector('#btn-hide-hud').addEventListener('click', () => this.toggleHudVisibility());
    this.rootEl.querySelector('#btn-restore-hud').addEventListener('click', () => this.toggleHudVisibility(false));

    const collapseBtn = this.rootEl.querySelector('#btn-collapse-inspector');
    collapseBtn.addEventListener('click', () => {
      const collapsed = this.inspectorDrawer.classList.toggle('collapsed');
      this.rootEl.classList.toggle('inspector-collapsed', collapsed);
      collapseBtn.textContent = collapsed ? '展开' : '收起';
    });
  }

  _bindGlobalShortcuts() {
    window.addEventListener('keydown', (e) => {
      if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        this.callbacks.onShockwave();
      } else if (e.key === 'h' || e.key === 'H') {
        this.toggleHudVisibility();
      }
    });

    window.addEventListener('dragover', (e) => {
      e.preventDefault();
      this.dropOverlay.classList.add('visible');
    });

    window.addEventListener('dragleave', (e) => {
      if (e.relatedTarget === null || e.target === this.dropOverlay) {
        this.dropOverlay.classList.remove('visible');
      }
    });

    window.addEventListener('drop', (e) => {
      e.preventDefault();
      this.dropOverlay.classList.remove('visible');
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) {
        this.callbacks.onUploadFile(file);
      }
    });
  }

  toggleHudVisibility(forceState) {
    this.hudHidden = typeof forceState === 'boolean' ? forceState : !this.hudHidden;
    this.rootEl.classList.toggle('hud-hidden', this.hudHidden);
  }

  syncControlsFromParams(params, mood) {
    this.currentParams = { ...this.currentParams, ...params };
    SLIDER_DEFS.forEach((def) => {
      const val = this.currentParams[def.key];
      if (typeof val === 'number') {
        const input = this.sliderInputs.get(def.key);
        const info = this.sliderValueEls.get(def.key);
        if (input) input.value = String(val);
        if (info) info.el.textContent = info.fmt(val);
      }
    });

    ['primaryColor', 'secondaryColor', 'accentColor'].forEach((k) => {
      const input = this.colorInputs.get(k);
      if (input && this.currentParams[k]) input.value = this.currentParams[k];
    });

    if (typeof this.currentParams.autoOrbit === 'boolean') {
      this.autoOrbitChk.checked = this.currentParams.autoOrbit;
    }

    if (mood && this.moodSelect) {
      this.moodSelect.value = mood;
    }

    this._updateThemeAccent();
  }

  _updateThemeAccent() {
    document.documentElement.style.setProperty('--accent-primary', this.currentParams.primaryColor || '#00f5d4');
    document.documentElement.style.setProperty('--accent-secondary', this.currentParams.secondaryColor || '#7b42ff');
  }

  updateAudioStatus(audio) {
    const playing = Boolean(audio.isPlaying);
    this.playBtn.classList.toggle('playing', playing);
    this.playIcon.textContent = playing ? '⏸' : '▶';
    this.playLabel.textContent = playing ? '暂停音频驱动' : '启动内置星云律动';

    this.btnModeSynth.classList.toggle('active', audio.mode === 'synth' || audio.mode === 'idle');
    this.btnModeFile.classList.toggle('active', audio.mode === 'file');
    this.btnModeMic.classList.toggle('active', audio.mode === 'mic');

    this.trackStatusEl.textContent = audio.trackLabel || (playing ? '实时音频驱动中' : '待机呼吸态');
  }

  updateFrame(metrics, audio) {
    if (this.fpsEl) this.fpsEl.textContent = String(Math.round(metrics.fps || 60));
    if (this.particlesEl) this.particlesEl.textContent = Number(metrics.activeParticles || this.currentParams.particleCount).toLocaleString();
    if (this.modeEl && metrics.gpgpuMode) this.modeEl.textContent = metrics.gpgpuMode;
    if (this.bassEl) this.bassEl.textContent = `${Math.min(100, Math.round((audio.bass || 0) * 100))}%`;

    if (this.brandOrbEl) {
      const scale = 0.92 + (audio.subBass || 0) * 0.55 + (audio.beatImpulse || 0) * 0.35;
      this.brandOrbEl.style.transform = `scale(${scale.toFixed(2)})`;
    }

    this._drawSpectrum(audio);
  }

  _drawSpectrum(audio) {
    const ctx = this.spectrumCtx;
    const canvas = this.spectrumCanvas;
    if (!ctx || !canvas) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const bins = audio.spectrum;
    if (!bins || !bins.length) return;

    const grad = ctx.createLinearGradient(0, h, w, 0);
    grad.addColorStop(0, this.currentParams.primaryColor || '#00f5d4');
    grad.addColorStop(0.55, this.currentParams.secondaryColor || '#f72585');
    grad.addColorStop(1, this.currentParams.accentColor || '#ffffff');
    ctx.fillStyle = grad;

    const count = Math.min(64, bins.length);
    const gap = 2;
    const barWidth = (w - gap * (count - 1)) / count;

    for (let i = 0; i < count; i++) {
      const norm = bins[i] / 255;
      const barH = Math.max(3, norm * (h - 6));
      const x = i * (barWidth + gap);
      const y = h - barH;
      ctx.beginPath();
      ctx.roundRect(x, y, Math.max(2, barWidth), barH, 2);
      ctx.fill();
    }
  }

  showToast(msg) {
    if (!this.toastEl) return;
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toastEl.classList.remove('show');
    }, 2400);
  }
}
