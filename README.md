# 🌌 NebulaForge — WebGL2 GPGPU 音频流体与引力着色器工坊

> **Zero-Dependency WebGL2 (`#version 300 es`) 102,400-Particle GPGPU Curl-Noise & Gravity Fluid Studio + Built-in Procedural Web Audio Synthesizer**

![WebGL2](https://img.shields.io/badge/WebGL2-GPGPU_MRT-00f5d4?style=flat-square)
![Particles](https://img.shields.io/badge/Particles-102%2C400_@_60%2B_FPS-7b42ff?style=flat-square)
![Dependencies](https://img.shields.io/badge/Dependencies-Zero_(Vanilla_ES2022)-ff6b1a?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-brightgreen?style=flat-square)
[![Live Demo](https://img.shields.io/badge/Live_Demo-GitHub_Pages-ff2a85?style=flat-square)](https://yuchao020528.github.io/nebula-forge/)

👉 **在线试玩 (Live Demo)**: https://yuchao020528.github.io/nebula-forge/

![NebulaForge Event Horizon Preview](./docs/preview-event-horizon.jpg)

<details>
<summary>📸 查看更多视觉预设截图 (Supernova Forge / 98,000 Particles)</summary>

![NebulaForge Supernova Preview](./docs/preview-supernova.jpg)

</details>

---

## ✨ 核心特性 (Key Highlights)

- **102,400 粒子全 GPU 浮点物理场 (`WebGL2 MRT Ping-Pong`)**
  - 纯手写 `#version 300 es` 着色器管线，基于 `320 × 320` `RGBA32F` 多重渲染目标（MRT）同时步进三维位置与速度场（无 `EXT_color_buffer_float` 设备自动无缝降级至解析式着色器回退路径）。
  - **解析导数 3D Simplex Curl Noise（三维旋度湍流）** + **开普勒差速吸积盘力场** + **三维射线投影光标引力漩涡** + **径向超新星冲击波**。
- **电影级多通道 HDR 辉光管线 (`Post-Processing`)**
  - 菲涅尔等离子黑洞视界核心（Fresnel Singularity Core）+ 2,400 颗深空视差背景恒星。
  - 半分辨率软膝阈值高光提取（Soft-Knee Bright Pass）+ 双轮 9-Tap 可分离高斯模糊 + **ACES Filmic 色调映射**。
- **零音频素材依赖：内置多声部电子合成器 (`Procedural Web Audio Synth`)**
  - 开箱即响！纯 Web Audio API 实时合成：带软削波激励的 Sub-Bass 底鼓、滤波包络锯齿贝斯、LFO 调制双振荡器立体声和弦与琶音、高频金属擦片，以及立体声乒乓延迟 + 2.2 秒程序化空间卷积混响。
  - 内置 **深空脉动 (96 BPM)**、**赛博琶音 (124 BPM)**、**量子漂移 (76 BPM)** 三套实时生成曲风；同时支持**拖拽导入本地音频（MP3/WAV/OGG/FLAC）**与**麦克风实时拾音**。
  - 64 段对数频率映射频谱与自适应节拍瞬态检测器（Beat Onset Detector），将低/中/高频能量实时注入 GPU 着色器。
- **零外部依赖，即开即用 (`Zero Build Step`)**
  - 纯原生 ES2022 Modules，无 `node_modules`、无打包器、无第三方 CDN 依赖，克隆即跑，天然适配 GitHub Pages / Cloudflare Pages / Vercel 静态托管。

---

## 🎮 交互与快捷键 (Controls & Shortcuts)

| 操作 | 功能说明 |
| :--- | :--- |
| **点击 `▶ 启动内置星云律动`** | 启动内置多声部 Web Audio 电子合成器驱动粒子流场 |
| **鼠标左键拖拽 / 滚轮** | 3D 环绕旋转视角 / 远近推拉缩放镜头 |
| **移动光标 / 按住左键悬停** | 将二维屏幕光标反投影至三维空间，产生局部引力吸引与旋涡搅动 |
| **单击画布 / 按 `Space` 空格键** | 在焦点位置释放高能径向超新星冲击波 |
| **按 `H` 键 / 点击 `👁️`** | 一键隐藏或恢复 HUD 面板，进入纯净全屏观赏模式 |
| **拖入音频文件到窗口任意位置** | 自动解码本地音乐并切换至实时音频频谱驱动模式 |
| **点击 `📸 截图`** | 直接导出当前帧高清星云壁纸（PNG） |

---

## 🚀 本地快速运行 (Quick Start)

本项目无需安装任何依赖，使用任意静态 HTTP 服务器即可在本地启动：

```bash
# 1. 克隆仓库
git clone https://github.com/yuchao020528/nebula-forge.git
cd nebula-forge

# 2. 使用 Python 一键启动本地静态服务器（或使用 VS Code Live Server / npx serve）
python -m http.server 5173
```

随后在浏览器访问 `http://127.0.0.1:5173` 即可。

---

## 📂 目录结构 (Project Structure)

```text
nebula-forge/
├── index.html                  # 应用入口页
├── src/
│   ├── main.js                 # 渲染主循环与模块装配
│   ├── presets.js              # 四大宇宙预设与合成器曲风配置
│   ├── style.css               # 赛博毛玻璃响应式 HUD 样式
│   ├── engine/
│   │   └── NebulaEngine.js     # WebGL2 MRT GPGPU 粒子物理与 HDR Bloom 渲染内核
│   ├── audio/
│   │   └── AudioEngine.js      # 程序化多声部 Web Audio 合成器与 64 段对数频谱分析器
│   └── ui/
│       └── HudController.js    # 实时着色器调参台、频谱画布与快捷键控制
├── docs/                       # 预览截图
├── .github/workflows/pages.yml # GitHub Pages 自动部署工作流
└── LICENSE                     # MIT 开源许可证
```

---

## 🌐 一键部署上线 (Deploy Your Own)

1. 将本仓库推送至你的 GitHub 公开仓库。
2. 进入 GitHub 仓库的 **Settings → Pages**。
3. 在 **Build and deployment → Source** 下选择 **GitHub Actions**。
4. 推送代码后，`.github/workflows/pages.yml` 会自动将在线试玩版发布至 `https://yuchao020528.github.io/nebula-forge/`。

---

## 📄 License

Released under the [MIT License](./LICENSE).
