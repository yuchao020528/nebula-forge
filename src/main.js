import { PRESETS } from './presets.js';
import { NebulaEngine } from './engine/NebulaEngine.js';
import { AudioEngine } from './audio/AudioEngine.js';
import { HudController } from './ui/HudController.js';

function bootstrap() {
  const canvasContainer = document.getElementById('canvas-container');
  const hudRoot = document.getElementById('hud-root');
  const initialPreset = PRESETS['event-horizon'];

  const audioEngine = new AudioEngine();
  audioEngine.setSynthMood(initialPreset.mood);

  const nebulaEngine = new NebulaEngine(canvasContainer, { ...initialPreset.params });

  const hud = new HudController(hudRoot, {
    initialPresetId: initialPreset.id,
    onParamChange: (patch) => {
      nebulaEngine.updateParams(patch);
    },
    onPresetSelect: (preset) => {
      nebulaEngine.applyPreset(preset);
      audioEngine.setSynthMood(preset.mood);
    },
    onTogglePlay: async () => {
      try {
        const playing = await audioEngine.togglePlayPause();
        const tel = audioEngine.getTelemetry(0.016);
        hud.updateAudioStatus(tel);
        hud.showToast(playing ? `正在播放：${tel.trackLabel}` : '音频驱动已暂停');
      } catch (err) {
        console.error(err);
        hud.showToast(`音频启动失败：${err.message || err}`);
      }
    },
    onSelectSynth: async (mood) => {
      try {
        await audioEngine.startProceduralSynth(mood);
        const tel = audioEngine.getTelemetry(0.016);
        hud.updateAudioStatus(tel);
        hud.showToast(`已启动内置合成器 (${tel.trackLabel})`);
      } catch (err) {
        console.error(err);
        hud.showToast(`合成器启动失败：${err.message || err}`);
      }
    },
    onSynthMoodChange: async (mood) => {
      audioEngine.setSynthMood(mood);
      const tel = audioEngine.getTelemetry(0.016);
      if (tel.mode === 'synth' && tel.isPlaying) {
        hud.updateAudioStatus(audioEngine.getTelemetry(0.016));
      }
      hud.showToast('已切换内置合成器律动曲风');
    },
    onUploadFile: async (file) => {
      try {
        hud.showToast(`正在解析音频：${file.name}...`);
        await audioEngine.loadAudioFile(file);
        hud.updateAudioStatus(audioEngine.getTelemetry(0.016));
        hud.showToast(`正在驱动星云：${file.name}`);
      } catch (err) {
        console.error(err);
        hud.showToast(`音频解析失败：${err.message || err}`);
      }
    },
    onStartMic: async () => {
      try {
        await audioEngine.startMicrophone();
        hud.updateAudioStatus(audioEngine.getTelemetry(0.016));
        hud.showToast('麦克风实时声场驱动已开启');
      } catch (err) {
        console.error(err);
        hud.showToast('无法访问麦克风，请检查系统或浏览器授权');
      }
    },
    onVolumeChange: (vol) => {
      audioEngine.setVolume(vol);
    },
    onShockwave: () => {
      nebulaEngine.triggerShockwave({ x: 0, y: 0 }, 1.15);
    },
    onResetCamera: () => {
      nebulaEngine.resetCamera();
    },
    onScreenshot: () => {
      try {
        const dataUrl = nebulaEngine.captureScreenshot();
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `NebulaForge-${Date.now()}.png`;
        a.click();
        hud.showToast('已导出高清星云截图 PNG');
      } catch (err) {
        console.error(err);
        hud.showToast('截图导出失败');
      }
    },
  });

  // Main 60/120Hz Render Loop (Canvas pointer/wheel/resize listeners are managed inside NebulaEngine)
  let lastTime = performance.now();
  const startTime = lastTime;
  let hudSyncAccum = 0;

  function animate(now) {
    const rawDt = (now - lastTime) * 0.001;
    lastTime = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    const elapsed = (now - startTime) * 0.001;

    const telemetry = audioEngine.getTelemetry(dt);
    const metrics = nebulaEngine.tick(dt, elapsed, telemetry);

    // Update spectrum at full framerate, throttle DOM text slightly inside if needed
    hudSyncAccum += dt;
    hud.updateFrame(metrics, telemetry);
    if (hudSyncAccum > 0.25) {
      hudSyncAccum = 0;
      hud.updateAudioStatus(telemetry);
    }

    requestAnimationFrame(animate);
  }

  requestAnimationFrame(animate);

  // Expose debug handles for automated inspection
  window.__NEBULA_FORGE__ = {
    nebulaEngine,
    audioEngine,
    hud,
  };
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
