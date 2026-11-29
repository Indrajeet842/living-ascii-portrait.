/**
 * Living ASCII Portrait — Interactive Studio Engine
 * 1. Directional Sobel Edge Detection (/ \ | _ contour glyphs)
 * 2. Real-time Optical CRT Phosphor Bloom & Scanlines Pass
 * 3. Interactive Mouse Physics: Wavy Ripple, Scatter & Snap-Back, 3D Depth Parallax
 * 4. Top-down organic decrypt reveal + PNG / Text / 5s WebM Video Export
 */
(function () {
  // No bundled sample is required: the first action is to upload a portrait.

  const CHARSETS = {
    highfill: " ·.:-=+*#%▓█",
    classic: " .:-=+*#%@",
    portrait: " .,:;irsXA253hMHGS#9B&@",
    code: " .:;+=xX$&01",
    blocks: " ░▒▓█"
  };

  const SCRAMBLE_POOL = ".:;+=*#%@01/\\|<>[]{}";

  const state = {
    cols: window.innerWidth < 420 ? 84 : (window.innerWidth < 640 ? 96 : 190),
    sharpness: 34,       // 0..100 unsharp mask
    contrast: 1.28,      // 0.5..2.5
    brightness: 10,      // -60..60
    cutoff: 5,           // 0..120 black floor
    invert: false,
    charsetKey: "portrait",
    palette: "mono",
    physicsMode: "wave", // "wave" | "scatter" | "parallax" | "off"
    waveStrength: 42,    // 0..100 physics intensity
    sobelEdges: false,   // directional Sobel contour glyphs
    sobelSensitivity: 35,// 10..100
    crtGlow: 28,         // 0..100 optical phosphor bloom
    scanlines: false,    // CRT scanlines + subtle vignette
    shimmer: 8,          // 0..100 subtle living character shimmer
    speedLevel: 2,       // 1=Slow, 2=Normal, 3=Fast
    playing: true,
    drawerOpen: false,
    uiHidden: false,
    recording: false
  };

  // DOM References
  const canvasWrap = document.getElementById("canvasWrap");
  const canvas = document.getElementById("asciiCanvas");
  const ctx = canvas.getContext("2d", { alpha: false });
  const fileInput = document.getElementById("fileInput");
  const emptyState = document.getElementById("emptyState");
  const emptyUploadBtn = document.getElementById("emptyUploadBtn");
  const dropOverlay = document.getElementById("dropOverlay");
  const controlDrawer = document.getElementById("controlDrawer");
  const toggleDrawerBtn = document.getElementById("toggleDrawerBtn");
  const closeDrawerBtn = document.getElementById("closeDrawerBtn");
  const uploadBtn = document.getElementById("uploadBtn");
  const drawerUploadBtn = document.getElementById("drawerUploadBtn");
  const resetSampleBtn = document.getElementById("resetSampleBtn");
  const replayBtn = document.getElementById("replayBtn");
  const playPauseBtn = document.getElementById("playPauseBtn");
  const hideUiBtn = document.getElementById("hideUiBtn");
  const restoreUiBtn = document.getElementById("restoreUiBtn");
  const downloadPngBtn = document.getElementById("downloadPngBtn");
  const copyTextBtn = document.getElementById("copyTextBtn");
  const recordVideoBtn = document.getElementById("recordVideoBtn");
  const recBadge = document.getElementById("recBadge");
  const recText = document.getElementById("recText");
  const toastEl = document.getElementById("toast");
  const fileNameLabel = document.getElementById("fileNameLabel");

  // Controls
  const colsRange = document.getElementById("colsRange");
  const colsVal = document.getElementById("colsVal");
  const sharpnessRange = document.getElementById("sharpnessRange");
  const sharpnessVal = document.getElementById("sharpnessVal");
  const contrastRange = document.getElementById("contrastRange");
  const contrastVal = document.getElementById("contrastVal");
  const brightnessRange = document.getElementById("brightnessRange");
  const brightnessVal = document.getElementById("brightnessVal");
  const cutoffRange = document.getElementById("cutoffRange");
  const cutoffVal = document.getElementById("cutoffVal");
  const invertToggle = document.getElementById("invertToggle");
  const waveRange = document.getElementById("waveRange");
  const waveVal = document.getElementById("waveVal");
  const sobelToggle = document.getElementById("sobelToggle");
  const sobelRange = document.getElementById("sobelRange");
  const sobelVal = document.getElementById("sobelVal");
  const glowRange = document.getElementById("glowRange");
  const glowVal = document.getElementById("glowVal");
  const scanlinesToggle = document.getElementById("scanlinesToggle");
  const shimmerRange = document.getElementById("shimmerRange");
  const shimmerVal = document.getElementById("shimmerVal");
  const speedRange = document.getElementById("speedRange");
  const speedVal = document.getElementById("speedVal");

  // Offscreen canvases: image sampler + fast optical bloom buffer
  const sampleCanvas = document.createElement("canvas");
  const sampleCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });
  const bloomCanvas = document.createElement("canvas");
  const bloomCtx = bloomCanvas.getContext("2d");

  // Runtime state
  let sourceImg = null;
  let grid = [];
  let rows = 0;
  let cellW = 7;
  let cellH = 11;
  let fontSize = 11;
  let cssWidth = 640;
  let cssHeight = 480;
  let revealProgress = 0;
  let rafId = null;
  let lastTime = 0;
  let elapsed = 0;
  let toastTimer = null;

  // Pointer & Physics State
  const pointer = {
    x: -999,
    y: -999,
    vx: 0,
    vy: 0,
    nx: 0,        // normalized -1..1 across window for 3D parallax
    ny: 0,
    smoothNx: 0,
    smoothNy: 0,
    active: false,
    lastSpawnTime: 0
  };
  const waves = []; // Expanding ripples for Wave mode

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove("visible");
    }, 2600);
  }

  function syncDrawerUI() {
    controlDrawer.classList.toggle("closed", !state.drawerOpen);
  }

  function syncButtonGroups() {
    document.querySelectorAll("#physicsGroup .pill-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.physics === state.physicsMode);
    });
    document.querySelectorAll("#charsetGroup .pill-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.charset === state.charsetKey);
    });
    document.querySelectorAll("#paletteGroup .pill-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.palette === state.palette);
    });
  }

  function updatePlayPauseLabel() {
    const labelEl = document.getElementById("playPauseIcon");
    if (labelEl) labelEl.textContent = state.playing ? "Pause" : "Play";
  }

  /**
   * Maps a Sobel gradient vector (gx, gy) in screen coordinates (+x right, +y down)
   * to the perpendicular contour glyph: |, _, /, or \
   */
  function getDirectionalGlyph(gx, gy) {
    // Tangent along the contour is perpendicular to the gradient: (-gy, gx)
    let angle = Math.atan2(gx, -gy) * (180 / Math.PI);
    if (angle < 0) angle += 180; // fold into [0, 180)

    if (angle < 22.5 || angle >= 157.5) return "_";
    if (angle < 67.5) return "\\";
    if (angle < 112.5) return "|";
    return "/";
  }

  /**
   * Samples the image, runs 3x3 Sobel edge detection + 3x3 unsharp mask,
   * and initializes per-cell physics state.
   */
  function rebuildGrid(triggerReveal) {
    if (!sourceImg || !sourceImg.naturalWidth) return;

    const imgW = sourceImg.naturalWidth;
    const imgH = sourceImg.naturalHeight;
    const charAspect = 0.84;

    const cols = state.cols;
    rows = Math.max(24, Math.round(cols * (imgH / imgW) * charAspect));

    sampleCanvas.width = cols;
    sampleCanvas.height = rows;
    sampleCtx.clearRect(0, 0, cols, rows);
    sampleCtx.imageSmoothingEnabled = true;
    sampleCtx.imageSmoothingQuality = "high";
    sampleCtx.drawImage(sourceImg, 0, 0, cols, rows);

    const imgData = sampleCtx.getImageData(0, 0, cols, rows).data;
    const rawLum = new Float32Array(cols * rows);

    for (let i = 0; i < cols * rows; i++) {
      const idx = i * 4;
      const a = imgData[idx + 3] / 255;
      let lum = (0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2]) * a;
      if (state.invert) lum = 255 - lum;
      rawLum[i] = lum;
    }

    const sharpAmt = (state.sharpness / 100) * 1.15;
    grid = new Array(cols * rows);

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        let lum = rawLum[i];

        // Compute Sobel gradient + unsharp mask on interior cells
        let edgeMag = 0;
        let edgeChar = "";

        if (x > 0 && x < cols - 1 && y > 0 && y < rows - 1) {
          const tl = rawLum[(y - 1) * cols + (x - 1)];
          const tc = rawLum[(y - 1) * cols + x];
          const tr = rawLum[(y - 1) * cols + (x + 1)];
          const ml = rawLum[y * cols + (x - 1)];
          const mr = rawLum[y * cols + (x + 1)];
          const bl = rawLum[(y + 1) * cols + (x - 1)];
          const bc = rawLum[(y + 1) * cols + x];
          const br = rawLum[(y + 1) * cols + (x + 1)];

          const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
          const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
          edgeMag = Math.hypot(gx, gy) * 0.22; // crisp high-contrast contour magnitude
          edgeChar = getDirectionalGlyph(gx, gy);

          if (sharpAmt > 0) {
            const avg = (ml + mr + tc + bc) * 0.25;
            lum = lum + (lum - avg) * sharpAmt;
          }
        }

        // Contrast, brightness & black floor
        lum = (lum - 128) * state.contrast + 128 + state.brightness;
        if (lum < state.cutoff) {
          lum = 0;
        } else {
          lum = ((lum - state.cutoff) / Math.max(1, 255 - state.cutoff)) * 255;
        }
        lum = Math.max(0, Math.min(255, lum));

        const centerDist = Math.abs(x - cols * 0.5) / (cols * 0.5);
        const delayOffset =
          Math.sin(x * 0.22) * 2.2 + centerDist * 4.2 + (Math.random() * 4.8);

        const idx = i * 4;
        grid[i] = {
          lum,
          r: imgData[idx],
          g: imgData[idx + 1],
          b: imgData[idx + 2],
          edgeMag,
          edgeChar,
          phase: Math.random() * Math.PI * 2,
          speed: 0.75 + Math.random() * 1.35,
          delayOffset,
          // Spring-damper physics state (used by Wave, Scatter & Parallax)
          ox: 0,
          oy: 0,
          vx: 0,
          vy: 0
        };
      }
    }

    resizeCanvas();
    if (triggerReveal) {
      revealProgress = 0;
    }
    renderFrame(0);
  }

  function resizeCanvas() {
    if (!rows) return;
    const padX = window.innerWidth < 640 ? 8 : 16;
    const padY = window.innerWidth < 640 ? 16 : 12;
    const maxW = Math.max(240, window.innerWidth - padX);
    const maxH = Math.max(240, window.innerHeight - padY);

    const cols = state.cols;
    const charAspect = 0.84;

    const cellHByHeight = maxH / rows;
    const cellHByWidth = maxW / (cols * charAspect);
    cellH = Math.max(4, Math.min(cellHByHeight, cellHByWidth));
    cellW = cellH * charAspect;
    fontSize = Math.max(5.5, cellH * 1.32);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cssWidth = Math.round(cols * cellW);
    cssHeight = Math.round(rows * cellH);

    canvas.style.width = cssWidth + "px";
    canvas.style.height = cssHeight + "px";
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);

    // Quarter-res bloom buffer for buttery 60fps CRT phosphor glow
    bloomCanvas.width = Math.max(64, Math.round(cssWidth * 0.35));
    bloomCanvas.height = Math.max(64, Math.round(cssHeight * 0.35));

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
  }

  function getCellColor(cell, intensity, boost) {
    const b = Math.min(1, intensity + boost);
    if (state.palette === "mono") {
      const lifted = Math.pow(b, 0.7);
      const v = Math.min(255, Math.round(24 + lifted * 238));
      return `rgb(${v},${v},${v})`;
    }
    if (state.palette === "matrix") {
      const g = Math.round(68 + Math.pow(b, 0.8) * 187);
      const rb = Math.round(b > 0.8 ? (b - 0.8) * 950 : 10);
      return `rgb(${rb},${g},${rb})`;
    }
    if (state.palette === "amber") {
      const r = Math.round(96 + Math.pow(b, 0.8) * 159);
      const g = Math.round(48 + Math.pow(b, 0.84) * 150);
      const bl = Math.round(b > 0.85 ? (b - 0.85) * 620 : 8);
      return `rgb(${r},${g},${bl})`;
    }
    const boostFactor = 0.88 + b * 0.45;
    const r = Math.min(255, Math.round(cell.r * boostFactor));
    const g = Math.min(255, Math.round(cell.g * boostFactor));
    const bl = Math.min(255, Math.round(cell.b * boostFactor));
    return `rgb(${r},${g},${bl})`;
  }

  /**
   * Triggers a radial burst when clicking on the canvas
   * (Wave mode: shockwave ripple; Scatter mode: explosive scatter impulse)
   */
  function triggerClickImpulse(gx, gy) {
    if (state.physicsMode === "wave") {
      waves.push({ x: gx, y: gy, birth: elapsed, strength: 1.5 });
      if (waves.length > 14) waves.shift();
    } else if (state.physicsMode === "scatter") {
      const cols = state.cols;
      const strength = (state.waveStrength / 100) * cellH * 28;
      const radius = 26;
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const cell = grid[y * cols + x];
          if (cell.lum <= 2) continue;
          const dx = x - gx;
          const dy = (y - gy) * 1.75;
          const dist = Math.hypot(dx, dy) + 0.01;
          if (dist < radius) {
            const force = Math.pow(1 - dist / radius, 1.3) * strength;
            cell.vx += (dx / dist) * force;
            cell.vy += (dy / dist) * force;
          }
        }
      }
    }
  }

  function applyCrtPostPass() {
    // 1. Optical Phosphor Bloom (bright highlights bleed softly onto dark neighbors)
    if (state.crtGlow > 0) {
      const glowAlpha = (state.crtGlow / 100) * 0.45;
      bloomCtx.clearRect(0, 0, bloomCanvas.width, bloomCanvas.height);
      bloomCtx.save();
      bloomCtx.filter = "blur(3px) brightness(1.2) contrast(1.4)";
      bloomCtx.drawImage(canvas, 0, 0, bloomCanvas.width, bloomCanvas.height);
      bloomCtx.restore();

      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = glowAlpha;
      ctx.drawImage(bloomCanvas, 0, 0, cssWidth, cssHeight);
      ctx.restore();
    }

    // 2. CRT Scanlines & Subtle Vignette
    if (state.scanlines) {
      ctx.save();
      ctx.fillStyle = "rgba(0, 0, 0, 0.18)";
      const step = 4;
      for (let sy = 0; sy < cssHeight; sy += step) {
        ctx.fillRect(0, sy, cssWidth, 1);
      }

      const cx = cssWidth * 0.5;
      const cy = cssHeight * 0.5;
      const outerR = Math.hypot(cx, cy) * 1.08;
      const vig = ctx.createRadialGradient(cx, cy, outerR * 0.65, cx, cy, outerR);
      vig.addColorStop(0, "rgba(0,0,0,0)");
      vig.addColorStop(1, "rgba(0,0,0,0.34)");
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, cssWidth, cssHeight);
      ctx.restore();
    }
  }

  function renderFrame(dt) {
    if (!grid.length || !rows) return;

    const cols = state.cols;
    const ramp = CHARSETS[state.charsetKey] || CHARSETS.portrait;
    const rampLen = ramp.length;

    // Advance top-to-bottom reveal
    const revealRate = state.speedLevel === 1 ? 22 : state.speedLevel === 3 ? 68 : 38;
    const maxReveal = rows + 20;
    if (revealProgress < maxReveal) {
      revealProgress = Math.min(maxReveal, revealProgress + dt * revealRate);
    }

    // Smooth pointer state
    pointer.vx *= 0.85;
    pointer.vy *= 0.85;
    const parallaxLerp = Math.min(1, dt * 8 + 0.08);
    const targetNx = state.physicsMode === "parallax" ? pointer.nx : 0;
    const targetNy = state.physicsMode === "parallax" ? pointer.ny : 0;
    pointer.smoothNx += (targetNx - pointer.smoothNx) * parallaxLerp;
    pointer.smoothNy += (targetNy - pointer.smoothNy) * parallaxLerp;

    // Apply subtle 3D card tilt in Parallax mode (reset smoothly in other modes)
    const physMult = state.waveStrength / 100;
    if (state.physicsMode === "parallax" && physMult > 0) {
      const rotY = pointer.smoothNx * 11 * physMult;
      const rotX = -pointer.smoothNy * 9 * physMult;
      canvasWrap.style.transform = `rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg)`;
    } else {
      canvasWrap.style.transform = "rotateX(0deg) rotateY(0deg)";
    }

    const t = elapsed;
    while (waves.length > 0 && t - waves[0].birth > 2.0) {
      waves.shift();
    }

    // Clear canvas to pure black
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, cssWidth + 4, cssHeight + 4);

    ctx.font = `800 ${fontSize.toFixed(1)}px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;

    const shimmerAmt = state.shimmer / 100;
    const mode = state.physicsMode;
    const maxWaveOffset = cellH * 1.5 * physMult;
    const smoothLerp = Math.min(1, dt * 14 + 0.12);

    // Sobel edge cutoff: higher sensitivity -> lower threshold (more edges rendered)
    const edgeThreshold = 185 - state.sobelSensitivity * 1.25;

    // Scatter spring constants
    const springK = 36;
    const damping = Math.pow(0.06, dt); // smooth elastic snap-back
    const scatterRadius = 17;
    const scatterImpulse = cellH * 13 * physMult;

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const cell = grid[y * cols + x];
        if (cell.lum <= 2) continue;

        const cellReveal = revealProgress - (y + cell.delayOffset);
        if (cellReveal <= 0) continue;

        const intensity = cell.lum / 255;
        let charIdx = Math.floor(intensity * (rampLen - 1));
        let boost = 0;
        let ch = ramp[charIdx];

        // Smooth top-down dissolve reveal (matching the reel's gradual appearance)
        let revealAlpha = 1;
        if (cellReveal < 7.5) {
          const edgeProgress = cellReveal / 7.5;
          revealAlpha = edgeProgress;
          if (edgeProgress < 0.45) {
            const softIdx = Math.max(1, Math.floor(charIdx * edgeProgress * 2.0));
            ch = ramp[Math.min(rampLen - 1, softIdx)];
          }
        } else {
          // Directional Sobel Edge Contour Override (/ \ | _)
          if (state.sobelEdges && cell.edgeChar && cell.edgeMag > edgeThreshold && intensity > 0.12 && intensity < 0.62) {
            ch = cell.edgeChar;
            boost = Math.min(0.22, (cell.edgeMag - edgeThreshold) / 260);
          } else if (shimmerAmt > 0) {
            // Subtle living shimmer on non-edge interior cells
            const pulse = Math.sin(t * (2.1 * cell.speed) + cell.phase);
            if (pulse > 1.0 - shimmerAmt * 0.5) {
              const shift = pulse > 0.88 ? 1 : -1;
              const nextIdx = Math.max(1, Math.min(rampLen - 1, charIdx + shift));
              ch = ramp[nextIdx];
              boost = 0.06 * shimmerAmt;
            }
          }
        }

        // Physics Modes
        if (mode === "wave" && physMult > 0) {
          let targetOx = 0;
          let targetOy = 0;

          if (pointer.active) {
            const dx = x - pointer.x;
            const dy = (y - pointer.y) * 1.75;
            const distSq = dx * dx + dy * dy;
            const radius = 18;
            if (distSq < radius * radius) {
              const dist = Math.sqrt(distSq) + 0.001;
              const falloff = Math.pow(1 - dist / radius, 1.65);
              const waveSine = Math.sin(dist * 0.65 - t * 8.5);
              const waveCos = Math.cos(dist * 0.55 - t * 7.2);
              targetOx += (dx / dist) * waveSine * maxWaveOffset * 0.75 * falloff + pointer.vx * falloff * 0.45 * physMult;
              targetOy += (dy / dist) * waveCos * maxWaveOffset * 0.75 * falloff + pointer.vy * falloff * 0.45 * physMult;
              boost = Math.max(boost, falloff * 0.28);
            }
          }

          for (let w = 0; w < waves.length; w++) {
            const wv = waves[w];
            const age = t - wv.birth;
            const waveRadius = age * 26;
            const dx = x - wv.x;
            const dy = (y - wv.y) * 1.75;
            const dist = Math.sqrt(dx * dx + dy * dy) + 0.001;
            const ringDiff = dist - waveRadius;
            if (Math.abs(ringDiff) < 9.5) {
              const env = Math.exp(-(ringDiff * ringDiff) / 18) * Math.max(0, 1 - age / 2.0) * wv.strength;
              const osc = Math.sin(ringDiff * 0.85) * env;
              targetOx += (dx / dist) * osc * maxWaveOffset * 1.15;
              targetOy += (dy / dist) * osc * maxWaveOffset * 0.95;
              boost = Math.max(boost, Math.abs(osc) * 0.25);
            }
          }

          cell.ox += (targetOx - cell.ox) * smoothLerp;
          cell.oy += (targetOy - cell.oy) * smoothLerp;
          cell.vx = 0;
          cell.vy = 0;
        } else if (mode === "scatter" && physMult > 0) {
          // Explosive repulsion from cursor + magnetic spring snap-back
          if (pointer.active) {
            const dx = x - pointer.x;
            const dy = (y - pointer.y) * 1.75;
            const distSq = dx * dx + dy * dy;
            if (distSq < scatterRadius * scatterRadius) {
              const dist = Math.sqrt(distSq) + 0.01;
              const push = Math.pow(1 - dist / scatterRadius, 1.5);
              cell.vx += ((dx / dist) * scatterImpulse + pointer.vx * 5.5 * physMult) * push * dt * 12;
              cell.vy += ((dy / dist) * scatterImpulse + pointer.vy * 5.5 * physMult) * push * dt * 12;
              boost = Math.max(boost, push * 0.35);
            }
          }
          // Hooke's law spring pulling back to (0, 0)
          cell.vx += -cell.ox * springK * dt;
          cell.vy += -cell.oy * springK * dt;
          cell.vx *= damping;
          cell.vy *= damping;
          cell.ox += cell.vx * dt;
          cell.oy += cell.vy * dt;
          // Subtle glow while displaced mid-flight
          const disp = Math.hypot(cell.ox, cell.oy);
          if (disp > 1.5) {
            boost = Math.max(boost, Math.min(0.32, disp / (cellH * 4)));
          }
        } else if (mode === "parallax" && physMult > 0) {
          // Brightness-driven Z-depth parallax (highlights float closer, shadows sit deeper)
          const depth = (intensity - 0.35) * 2.2;
          const targetOx = pointer.smoothNx * depth * cellW * 2.4 * physMult;
          const targetOy = pointer.smoothNy * depth * cellH * 1.6 * physMult;
          cell.ox += (targetOx - cell.ox) * smoothLerp;
          cell.oy += (targetOy - cell.oy) * smoothLerp;
          cell.vx = 0;
          cell.vy = 0;
        } else {
          // Off: settle smoothly back to origin
          cell.ox *= 0.82;
          cell.oy *= 0.82;
          cell.vx = 0;
          cell.vy = 0;
        }

        if (ch === " ") continue;

        ctx.fillStyle = getCellColor(cell, intensity * revealAlpha, boost * revealAlpha);
        ctx.fillText(ch, (x + 0.5) * cellW + cell.ox, (y + 0.5) * cellH + cell.oy);
      }
    }

    // Apply optical CRT bloom + scanlines post-processing pass
    applyCrtPostPass();
  }

  function loop(now) {
    if (!lastTime) lastTime = now;
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    if (state.playing) {
      elapsed += dt;
      renderFrame(dt);
    }
    rafId = requestAnimationFrame(loop);
  }

  function startLoop() {
    if (rafId) cancelAnimationFrame(rafId);
    lastTime = 0;
    rafId = requestAnimationFrame(loop);
  }

  function loadImageFromSrc(src, label) {
    const img = new Image();
    img.onload = () => {
      sourceImg = img;
      fileNameLabel.textContent = label;
      emptyState.classList.add("is-hidden");
      state.playing = true;
      updatePlayPauseLabel();
      rebuildGrid(true);
    };
    img.onerror = () => {
      showToast("Could not load that image. Try a JPG, PNG or WebP photo.");
    };
    img.src = src;
  }

  function handleFile(file) {
    if (!file || !file.type.startsWith("image/")) {
      showToast("Please pick an image file (JPG, PNG, WebP).");
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      showToast("Please choose an image smaller than 25 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => showToast("Could not read this file. Please try another photo.");
    reader.onload = (e) => loadImageFromSrc(e.target.result, "Photo: " + file.name);
    reader.readAsDataURL(file);
  }

  function buildPlainTextAscii() {
    if (!grid.length || !rows) return "";
    const cols = state.cols;
    const ramp = CHARSETS[state.charsetKey] || CHARSETS.portrait;
    const rampLen = ramp.length;
    const edgeThreshold = 185 - state.sobelSensitivity * 1.25;
    const lines = [];

    for (let y = 0; y < rows; y++) {
      let line = "";
      for (let x = 0; x < cols; x++) {
        const cell = grid[y * cols + x];
        if (cell.lum <= 2) {
          line += " ";
        } else if (state.sobelEdges && cell.edgeChar && cell.edgeMag > edgeThreshold && cell.lum > 35) {
          line += cell.edgeChar;
        } else {
          const idx = Math.floor((cell.lum / 255) * (rampLen - 1));
          line += ramp[idx];
        }
      }
      lines.push(line);
    }
    return lines.join("\n");
  }

  function fallbackCopy(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      showToast("ASCII art copied to clipboard!");
    } catch (err) {
      showToast("Copy blocked by browser.");
    }
    document.body.removeChild(ta);
  }

  function copyAsciiText() {
    const text = buildPlainTextAscii();
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        showToast("ASCII art copied to clipboard!");
      }).catch(() => fallbackCopy(text));
    } else {
      fallbackCopy(text);
    }
  }

  function downloadPng() {
    const link = document.createElement("a");
    link.download = "living-ascii-portrait.png";
    link.href = canvas.toDataURL("image/png");
    link.click();
    showToast("Saved PNG snapshot!");
  }

  function recordClip() {
    if (state.recording) return;
    if (typeof canvas.captureStream !== "function" || typeof MediaRecorder === "undefined") {
      showToast("Video recording isn't supported in this browser—use Save PNG instead.");
      return;
    }

    try {
      const stream = canvas.captureStream(30);
      const mimeTypes = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
      const mimeType = mimeTypes.find((m) => MediaRecorder.isTypeSupported(m)) || "";
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      const chunks = [];

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = () => {
        state.recording = false;
        recBadge.classList.add("hidden");
        recordVideoBtn.disabled = false;
        const blob = new Blob(chunks, { type: mimeType || "video/webm" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "living-ascii-portrait.webm";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 3000);
        showToast("Downloaded 5s reveal clip!");
      };

      state.recording = true;
      state.playing = true;
      updatePlayPauseLabel();
      revealProgress = 0;
      recBadge.classList.remove("hidden");
      recText.textContent = "Recording 5s reveal...";
      recordVideoBtn.disabled = true;

      recorder.start();
      setTimeout(() => {
        if (recorder.state !== "inactive") recorder.stop();
      }, 5000);
    } catch (err) {
      state.recording = false;
      recBadge.classList.add("hidden");
      recordVideoBtn.disabled = false;
      showToast("Could not start video recording in this browser.");
    }
  }

  // Pointer Tracking
  function updatePointer(clientX, clientY, spawnWave) {
    // Global normalized coordinates for smooth 3D Parallax
    pointer.nx = (clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    pointer.ny = (clientY / Math.max(1, window.innerHeight)) * 2 - 1;

    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const gx = ((clientX - rect.left) / rect.width) * state.cols;
    const gy = ((clientY - rect.top) / rect.height) * rows;

    if (pointer.active) {
      const dx = gx - pointer.x;
      const dy = gy - pointer.y;
      pointer.vx = Math.max(-18, Math.min(18, pointer.vx * 0.5 + dx * 2.2));
      pointer.vy = Math.max(-18, Math.min(18, pointer.vy * 0.5 + dy * 2.2));

      const moveDist = Math.hypot(dx, dy);
      if (
        spawnWave &&
        state.physicsMode === "wave" &&
        moveDist > 1.4 &&
        elapsed - pointer.lastSpawnTime > 0.065
      ) {
        pointer.lastSpawnTime = elapsed;
        waves.push({
          x: gx,
          y: gy,
          birth: elapsed,
          strength: Math.min(1.25, 0.45 + moveDist * 0.14)
        });
        if (waves.length > 14) waves.shift();
      }
    }

    pointer.x = gx;
    pointer.y = gy;
    pointer.active = true;
  }

  // Event Listeners
  uploadBtn.addEventListener("click", () => fileInput.click());
  drawerUploadBtn.addEventListener("click", () => fileInput.click());

  fileInput.addEventListener("change", (e) => {
    if (e.target.files && e.target.files[0]) {
      handleFile(e.target.files[0]);
      fileInput.value = "";
    }
  });

  resetSampleBtn.addEventListener("click", () => fileInput.click());
  emptyUploadBtn.addEventListener("click", () => fileInput.click());

  replayBtn.addEventListener("click", () => {
    state.playing = true;
    updatePlayPauseLabel();
    revealProgress = 0;
  });

  playPauseBtn.addEventListener("click", () => {
    state.playing = !state.playing;
    updatePlayPauseLabel();
  });

  toggleDrawerBtn.addEventListener("click", () => {
    state.drawerOpen = !state.drawerOpen;
    syncDrawerUI();
  });

  closeDrawerBtn.addEventListener("click", () => {
    state.drawerOpen = false;
    syncDrawerUI();
  });

  function setUiHidden(hidden) {
    state.uiHidden = hidden;
    document.body.classList.toggle("ui-hidden", hidden);
  }

  hideUiBtn.addEventListener("click", () => {
    setUiHidden(true);
    showToast("UI hidden — press H or tap Show UI to restore");
  });

  restoreUiBtn.addEventListener("click", () => setUiHidden(false));

  window.addEventListener("keydown", (e) => {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
    if (e.key === "h" || e.key === "H") {
      setUiHidden(!state.uiHidden);
    } else if (e.key === "r" || e.key === "R") {
      state.playing = true;
      updatePlayPauseLabel();
      revealProgress = 0;
    } else if (e.key === " ") {
      e.preventDefault();
      state.playing = !state.playing;
      updatePlayPauseLabel();
    }
  });

  // Sliders & toggles — keep visible defaults in sync with the render engine.
  colsRange.value = state.cols;
  colsVal.textContent = state.cols + " cols";
  sharpnessRange.value = state.sharpness;
  sharpnessVal.textContent = state.sharpness + "%";
  contrastRange.value = state.contrast;
  contrastVal.textContent = state.contrast.toFixed(2) + "×";
  brightnessRange.value = state.brightness;
  brightnessVal.textContent = (state.brightness > 0 ? "+" : "") + state.brightness;
  cutoffRange.value = state.cutoff;
  cutoffVal.textContent = String(state.cutoff);
  waveRange.value = state.waveStrength;
  waveVal.textContent = state.waveStrength + "%";
  glowRange.value = state.crtGlow;
  glowVal.textContent = state.crtGlow + "%";
  shimmerRange.value = state.shimmer;
  shimmerVal.textContent = state.shimmer + "%";
  speedRange.value = state.speedLevel;
  speedVal.textContent = "Normal";
  colsRange.addEventListener("input", () => {
    state.cols = parseInt(colsRange.value, 10);
    colsVal.textContent = state.cols + " cols";
    rebuildGrid(false);
  });

  sharpnessRange.addEventListener("input", () => {
    state.sharpness = parseInt(sharpnessRange.value, 10);
    sharpnessVal.textContent = state.sharpness + "%";
    rebuildGrid(false);
  });

  contrastRange.addEventListener("input", () => {
    state.contrast = parseFloat(contrastRange.value);
    contrastVal.textContent = state.contrast.toFixed(2) + "×";
    rebuildGrid(false);
  });

  brightnessRange.addEventListener("input", () => {
    state.brightness = parseInt(brightnessRange.value, 10);
    brightnessVal.textContent = (state.brightness > 0 ? "+" : "") + state.brightness;
    rebuildGrid(false);
  });

  cutoffRange.addEventListener("input", () => {
    state.cutoff = parseInt(cutoffRange.value, 10);
    cutoffVal.textContent = String(state.cutoff);
    rebuildGrid(false);
  });

  invertToggle.addEventListener("change", () => {
    state.invert = invertToggle.checked;
    rebuildGrid(false);
  });

  waveRange.addEventListener("input", () => {
    state.waveStrength = parseInt(waveRange.value, 10);
    waveVal.textContent = state.waveStrength + "%";
  });

  sobelToggle.addEventListener("change", () => {
    state.sobelEdges = sobelToggle.checked;
    if (!state.playing) renderFrame(0);
  });

  sobelRange.addEventListener("input", () => {
    state.sobelSensitivity = parseInt(sobelRange.value, 10);
    sobelVal.textContent = state.sobelSensitivity + "%";
    if (!state.playing) renderFrame(0);
  });

  glowRange.addEventListener("input", () => {
    state.crtGlow = parseInt(glowRange.value, 10);
    glowVal.textContent = state.crtGlow + "%";
    if (!state.playing) renderFrame(0);
  });

  scanlinesToggle.addEventListener("change", () => {
    state.scanlines = scanlinesToggle.checked;
    if (!state.playing) renderFrame(0);
  });

  shimmerRange.addEventListener("input", () => {
    state.shimmer = parseInt(shimmerRange.value, 10);
    shimmerVal.textContent = state.shimmer + "%";
    if (!state.playing) renderFrame(0);
  });

  speedRange.addEventListener("input", () => {
    state.speedLevel = parseInt(speedRange.value, 10);
    speedVal.textContent = state.speedLevel === 1 ? "Slow" : state.speedLevel === 3 ? "Fast" : "Normal";
  });

  document.querySelectorAll("#physicsGroup .pill-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.physicsMode = btn.dataset.physics;
      syncButtonGroups();
      const labels = {
        wave: "Wavy Ripple mode",
        scatter: "Scatter & Snap-Back mode — swipe or click!",
        parallax: "3D Depth Parallax mode — move mouse around!",
        off: "Mouse physics turned off"
      };
      showToast(labels[state.physicsMode] || "Mode updated");
    });
  });

  document.querySelectorAll("#charsetGroup .pill-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.charsetKey = btn.dataset.charset;
      syncButtonGroups();
      renderFrame(0);
    });
  });

  document.querySelectorAll("#paletteGroup .pill-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.palette = btn.dataset.palette;
      syncButtonGroups();
      renderFrame(0);
    });
  });

  downloadPngBtn.addEventListener("click", downloadPng);
  copyTextBtn.addEventListener("click", copyAsciiText);
  recordVideoBtn.addEventListener("click", recordClip);

  // Window-wide mouse tracking so 3D Parallax feels smooth across the whole screen
  window.addEventListener("mousemove", (e) => {
    pointer.nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    pointer.ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
  });

  canvas.addEventListener("mousemove", (e) => updatePointer(e.clientX, e.clientY, true));
  canvas.addEventListener("mousedown", (e) => {
    updatePointer(e.clientX, e.clientY, false);
    triggerClickImpulse(pointer.x, pointer.y);
  });
  canvas.addEventListener("mouseleave", () => {
    pointer.active = false;
  });
  canvas.addEventListener(
    "touchmove",
    (e) => {
      if (e.touches && e.touches[0]) {
        updatePointer(e.touches[0].clientX, e.touches[0].clientY, true);
      }
    },
    { passive: true }
  );
  canvas.addEventListener("touchend", () => {
    pointer.active = false;
  });

  // Drag & Drop anywhere
  let dragDepth = 0;
  window.addEventListener("dragenter", (e) => {
    e.preventDefault();
    dragDepth++;
    dropOverlay.classList.remove("hidden");
  });
  window.addEventListener("dragover", (e) => {
    e.preventDefault();
  });
  window.addEventListener("dragleave", (e) => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.classList.add("hidden");
  });
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.classList.add("hidden");
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFile(e.dataTransfer.files[0]);
    }
  });

  window.addEventListener("resize", () => {
    resizeCanvas();
    if (!state.playing) renderFrame(0);
  });

  window.addEventListener("load", () => {
    syncDrawerUI();
    syncButtonGroups();
    updatePlayPauseLabel();
    fileNameLabel.textContent = "No photo selected";
    emptyState.classList.remove("is-hidden");
    startLoop();
  });
})();
