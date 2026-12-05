const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
ctx.imageSmoothingEnabled = false;

const LANE_COUNT = 8;
const TRACK_TOP = 64;
const LANE_HEIGHT = 44;
const TRACK_LENGTH = 4400;
const JUMP_STAMINA_COST = 14;
const CARROT_STAMINA_GAIN = 25;

const COLORS = ["#ff4d4d", "#4da6ff", "#ffd166", "#06d6a0", "#c77dff", "#ff9f1c", "#4ecdc4", "#f78fb3"];
const keys = {};

let state;
let bestRaceTime = null;
const remoteSlots = Array(8).fill(false);
const slotSocketIds = Array(8).fill(null);
const slotNames = Array(8).fill(null);
let lastHudPush = 0;

const lobbyOverlay = document.getElementById("lobbyOverlay");
const slotGrid = document.getElementById("slotGrid");
const startBtn = document.getElementById("startBtn");
const toLobbyBtn = document.getElementById("toLobbyBtn");
const joinUrlEl = document.getElementById("joinUrl");

const qrBox = document.getElementById("qrBox");
let currentControllerUrl = "";
let currentQrDataUrl = "";

// =========================================================
// CATCHY PIXEL DERBY - LOBBY BGM (64-Step / 4-Bar Loop)
// =========================================================
const LOBBY_STEP_MS = 110; // ~136 BPM (bouncy & ceria)

// MIDI note -> Hz
function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// 64-step melodi utama (0 = rest) - Nuansa Derby Paddock 8-bit
const LOBBY_LEAD = [
  // Bar 1 (C Major - Hook utama)
  79, 0, 79, 76,  79, 0, 81, 79,  76, 0, 72, 74,  76, 0, 74, 72,
  // Bar 2 (G Major - Jawaban melodi)
  74, 0, 74, 71,  74, 0, 76, 74,  71, 0, 67, 69,  71, 0, 72, 74,
  // Bar 3 (F -> C - Lift semangat)
  81, 0, 81, 77,  81, 0, 84, 81,  79, 0, 76, 79,  76, 0, 72, 76,
  // Bar 4 (G7 -> C - Cadence & pickup fill)
  74, 0, 77, 76,  74, 0, 71, 74,  72, 0,  0, 67,  69, 71, 74, 76
];

// 64-step bassline derap kuda ("da-DUM" gallop)
const LOBBY_BASS = [
  // Bar 1 (C)
  48, 0, 0, 55,  60, 0, 55, 0,  48, 0, 0, 55,  52, 0, 55, 0,
  // Bar 2 (G)
  43, 0, 0, 50,  55, 0, 50, 0,  43, 0, 0, 50,  47, 0, 50, 0,
  // Bar 3 (F -> C)
  41, 0, 0, 48,  53, 0, 48, 0,  48, 0, 0, 55,  52, 0, 55, 0,
  // Bar 4 (G7 -> C)
  43, 0, 0, 50,  53, 0, 50, 0,  48, 0, 55, 0,  48, 0,  0, 0
];

// Off-beat chord stab ("chick" ala banjo/brass arcade)
const LOBBY_STABS = {
  2: [64, 67], 6: [64, 67], 10: [64, 67], 14: [64, 67],
  18: [59, 62], 22: [59, 62], 26: [59, 62], 30: [59, 62],
  34: [57, 60], 38: [57, 60], 42: [64, 67], 46: [64, 67],
  50: [59, 65], 54: [59, 65], 58: [64, 67]
};

let cachedNoiseBuffer = null;
function getNoiseBuffer(ctx) {
  if (cachedNoiseBuffer && cachedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return cachedNoiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.15);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  cachedNoiseBuffer = buffer;
  return buffer;
}

function triggerTone(ctx, dest, freq, type, startTime, duration, volume, slideToFreq = null) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startTime);
  if (slideToFreq) {
    osc.frequency.exponentialRampToValueAtTime(slideToFreq, startTime + duration);
  }

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(volume, startTime + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(gain);
  gain.connect(dest);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.01);
}

function triggerNoise(ctx, dest, startTime, duration, volume, filterFreq, filterType = "highpass") {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(filterFreq, startTime);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, startTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(dest);
  src.start(startTime);
  src.stop(startTime + duration + 0.01);
}

function playLobbyStep(ctx, dest, rawStep) {
  const step = rawStep % 64;
  const barStep = step % 16;
  const now = ctx.currentTime;

  // 1. Lead melody (Square wave ceria dengan sedikit vibrato akhir nada panjang)
  const leadNote = LOBBY_LEAD[step];
  if (leadNote > 0) {
    const isLong = LOBBY_LEAD[(step + 1) % 64] === 0;
    const dur = isLong ? 0.19 : 0.095;
    triggerTone(ctx, dest, midiToFreq(leadNote), "square", now, dur, 0.11);
  }

  // 2. Galloping Bass (Triangle wave bulat & punchy)
  const bassNote = LOBBY_BASS[step];
  if (bassNote > 0) {
    triggerTone(ctx, dest, midiToFreq(bassNote), "triangle", now, 0.13, 0.16);
  }

  // 3. Off-beat Chord Stabs (Harmoni tipis biar ramai)
  const stabChord = LOBBY_STABS[step];
  if (stabChord) {
    stabChord.forEach((n) => {
      triggerTone(ctx, dest, midiToFreq(n), "square", now, 0.065, 0.042);
    });
  }

  // 4. Perkusi Derap Kuda
  if (barStep === 0 || barStep === 3 || barStep === 8 || barStep === 11) {
    // Kick punchy mengikuti pola gallop
    triggerTone(ctx, dest, 125, "triangle", now, 0.075, 0.14, 42);
  }
  if (barStep === 4 || barStep === 12) {
    // Snare renyah di ketukan 2 & 4
    triggerNoise(ctx, dest, now, 0.085, 0.065, 1400, "bandpass");
  } else if (barStep % 2 === 0) {
    // Hi-hat ringan
    triggerNoise(ctx, dest, now, 0.03, 0.025, 6500, "highpass");
  }
}

// =========================================================
// ARCADE DERBY SPRINT - RACING BGM (64-Step + Final Stretch)
// =========================================================
const RACING_LEAD = [
  // Bar 1 (G Major - Start ngebut)
  79, 0, 79, 78,  79, 81, 83, 0,  81, 0, 79, 76,  74, 0, 71, 74,
  // Bar 2 (Em - Momentum lari)
  76, 0, 76, 74,  76, 78, 79, 0,  78, 0, 76, 74,  71, 0,  0,  0,
  // Bar 3 (C -> D - Tanjakan tensi)
  72, 0, 76, 79,  81, 0, 79, 76,  74, 0, 78, 81,  83, 0, 81, 78,
  // Bar 4 (D7 -> G - Turnaround balik ke loop)
  83, 81, 79, 78,  79, 0, 74, 0,  71, 0, 74, 0,  79, 0,  0,  0
];

const RACING_BASS = [
  // Bar 1 (G octave bounce)
  43, 55, 50, 55,  43, 55, 50, 55,  43, 55, 47, 55,  50, 55, 47, 50,
  // Bar 2 (Em octave bounce)
  40, 52, 47, 52,  40, 52, 47, 52,  40, 52, 43, 52,  47, 52, 43, 47,
  // Bar 3 (C -> D)
  48, 60, 55, 60,  48, 60, 55, 60,  50, 62, 57, 62,  50, 62, 57, 62,
  // Bar 4 (D -> G)
  50, 62, 54, 62,  55, 67, 50, 62,  43, 55, 50, 55,  43,  0, 50,  0
];

function playRacingStep(ctx, dest, rawStep) {
  const step = rawStep % 64;
  const barStep = step % 16;
  const now = ctx.currentTime;

  // Cek apakah kuda terdepan sudah masuk 25% lintasan terakhir (Final Stretch)
  let leaderX = 0;
  if (state && Array.isArray(state.horses)) {
    for (const h of state.horses) {
      if (h.status !== "ELIMINATED" && h.x > leaderX) leaderX = h.x;
    }
  }
  const isFinalStretch = leaderX >= TRACK_LENGTH * 0.75;
  const pitchShift = isFinalStretch ? 2 : 0; // Naik 1 nada penuh menjelang finish!

  // 1. Lead melody
  const leadNote = RACING_LEAD[step];
  if (leadNote > 0) {
    const isLong = RACING_LEAD[(step + 1) % 64] === 0;
    const dur = isLong ? 0.21 : 0.105;
    triggerTone(ctx, dest, midiToFreq(leadNote + pitchShift), "square", now, dur, 0.065);
  }

  // 2. Driving Bassline
  const bassNote = RACING_BASS[step];
  if (bassNote > 0) {
    triggerTone(ctx, dest, midiToFreq(bassNote + pitchShift), "triangle", now, 0.11, 0.11);
  }

  // 3. Perkusi Arcade Cepat
  if (barStep % 4 === 0) {
    // Kick 4-on-the-floor biar kerasa ngebut
    triggerTone(ctx, dest, 130, "triangle", now, 0.065, 0.1, 44);
  }
  if (barStep === 4 || barStep === 12) {
    // Snare tegas di ketukan 2 & 4
    triggerNoise(ctx, dest, now, 0.075, 0.05, 1600, "bandpass");
  } else if (isFinalStretch || barStep % 2 === 0) {
    // Hi-hat 8th note (berubah jadi 16th note super rapat saat Final Stretch)
    triggerNoise(ctx, dest, now, 0.025, 0.02, 7000, "highpass");
  }
}

// =========================================================
// WINNER'S CIRCLE FANFARE + PODIUM LOOP - FINISHED BGM
// =========================================================
// 16-step Victory Fanfare (terompet derby + drumroll)
const FINISHED_FANFARE_LEAD = [
  67, 72, 76, 79,  0, 76, 84, 0,  0, 0, 0, 0,  0, 0, 79, 83
];

// 64-step Podium Chill Loop (santai & ceria saat baca klasemen)
const PODIUM_LEAD = [
  // Bar 1 (C Major)
  84, 0, 79, 0,  76, 0, 79, 81,  79, 0, 76, 0,  72, 0, 74, 76,
  // Bar 2 (Am -> F)
  77, 0, 76, 74,  72, 0, 69, 0,  74, 0, 72, 71,  69, 0, 67, 0,
  // Bar 3 (F -> G)
  69, 0, 72, 76,  77, 0, 76, 74,  76, 0, 79, 81,  79, 0, 76, 0,
  // Bar 4 (G7 -> C)
  74, 0, 77, 76,  74, 0, 71, 74,  72, 0,  0, 0,  72, 74, 76, 79
];

const PODIUM_BASS = [
  // Bar 1 (C)
  48, 0, 55, 0,  52, 0, 55, 0,  48, 0, 55, 0,  52, 0, 55, 0,
  // Bar 2 (Am -> F)
  45, 0, 52, 0,  48, 0, 52, 0,  41, 0, 48, 0,  45, 0, 48, 0,
  // Bar 3 (F -> G)
  41, 0, 48, 0,  53, 0, 48, 0,  43, 0, 50, 0,  55, 0, 50, 0,
  // Bar 4 (G7 -> C)
  43, 0, 50, 0,  47, 0, 50, 0,  48, 0, 55, 0,  48, 0,  0, 0
];

function playFinishedStep(ctx, dest, rawStep) {
  const now = ctx.currentTime;

  // FASE 1: Victory Fanfare (Step 0 - 15)
  if (rawStep < 16) {
    const fNote = FINISHED_FANFARE_LEAD[rawStep];
    if (fNote > 0) {
      const isBigChord = rawStep === 6;
      const isMedium = rawStep === 3;
      const dur = isBigChord ? 0.85 : isMedium ? 0.24 : 0.12;
      triggerTone(ctx, dest, midiToFreq(fNote), "square", now, dur, 0.075);

      if (isBigChord) {
        // Akord penuh C Mayor (C4 bass + E5 + G5 + C6) + Cymbal Crash
        triggerTone(ctx, dest, midiToFreq(48), "triangle", now, 0.9, 0.14);
        triggerTone(ctx, dest, midiToFreq(76), "square", now, 0.85, 0.05);
        triggerTone(ctx, dest, midiToFreq(79), "square", now, 0.85, 0.05);
        triggerTone(ctx, dest, 120, "triangle", now, 0.12, 0.13, 40);
        triggerNoise(ctx, dest, now, 0.55, 0.065, 3200, "highpass");
      }
    }

    // Snare drumroll pembuka (Step 0 - 2)
    if (rawStep <= 2) {
      triggerNoise(ctx, dest, now, 0.07, 0.055, 1600, "bandpass");
    }
    return;
  }

  // FASE 2: Podium Chill Loop (Step 16 dst, berulang tiap 64 step)
  const step = (rawStep - 16) % 64;
  const barStep = step % 16;

  // Melodi lembut
  const leadNote = PODIUM_LEAD[step];
  if (leadNote > 0) {
    const isLong = PODIUM_LEAD[(step + 1) % 64] === 0;
    const dur = isLong ? 0.24 : 0.11;
    triggerTone(ctx, dest, midiToFreq(leadNote), "triangle", now, dur, 0.065);
  }

  // Bass santai
  const bassNote = PODIUM_BASS[step];
  if (bassNote > 0) {
    triggerTone(ctx, dest, midiToFreq(bassNote), "sine", now, 0.16, 0.11);
  }

  // Perkusi ringan
  if (barStep === 0 || barStep === 8) {
    triggerTone(ctx, dest, 110, "triangle", now, 0.07, 0.08, 42);
  }
  if (barStep === 4 || barStep === 12) {
    triggerNoise(ctx, dest, now, 0.06, 0.03, 1800, "bandpass");
  } else if (barStep % 2 === 0) {
    triggerNoise(ctx, dest, now, 0.025, 0.015, 6500, "highpass");
  }
}

function formatRaceClock(sec) {
  const safe = Math.max(0, sec || 0);
  const mins = Math.floor(safe / 60);
  const remSec = safe % 60;
  const mm = String(mins).padStart(2, "0");
  const ss = String(Math.floor(remSec)).padStart(2, "0");
  const tenth = Math.floor((remSec * 10) % 10);
  return `${mm}:${ss}.${tenth}`;
}

function syncOuterChrome() {
  const countEl = document.getElementById("outerPlayerCount");
  const activeListEl = document.getElementById("sideActiveList");
  const bestEl = document.getElementById("sideBestTime");

  const activePlayers = [];
  for (let i = 0; i < LANE_COUNT; i++) {
    if (remoteSlots[i]) {
      activePlayers.push(slotNames[i] ? `#${i + 1} ${slotNames[i]}` : `#${i + 1} HP`);
    }
  }

  if (countEl) {
    countEl.textContent = `${activePlayers.length} / ${LANE_COUNT} HP TERHUBUNG`;
  }
  if (activeListEl) {
    activeListEl.textContent = activePlayers.length > 0 ? activePlayers.join(", ") : "Semua slot AI";
  }
  if (bestEl) {
    bestEl.textContent = bestRaceTime != null ? formatRaceClock(bestRaceTime) : "--:--.-";
  }
}

function renderJoinQr(url, qrDataUrl = "") {
  if (url) currentControllerUrl = url;
  if (qrDataUrl) currentQrDataUrl = qrDataUrl;

  const boxes = document.querySelectorAll(".qr-box");
  if (!boxes.length) return;

  const src = qrDataUrl || currentQrDataUrl;
  boxes.forEach((box) => {
    box.innerHTML = "";
    if (src) {
      const img = document.createElement("img");
      img.src = src;
      img.alt = "QR Controller";
      img.style.display = "block";
      box.appendChild(img);
    } else if (currentControllerUrl) {
      box.style.color = "#14171f";
      box.style.fontSize = "10px";
      box.style.maxWidth = "120px";
      box.textContent = currentControllerUrl;
    }
  });
}

function renderLobbySlots(slotList) {
  if (!slotGrid) return;
  slotGrid.innerHTML = "";

  slotList.forEach(({ slot, occupied, name }) => {
    const idx = slot - 1;
    const card = document.createElement("div");
    card.className = `slot-card ${occupied ? "occupied" : ""}`;

    const roleText = occupied
      ? `${name || "HP"} (HP)`
      : "AI";

    card.innerHTML = `
      <div class="slot-top">
        <span class="swatch" style="background:${COLORS[idx]}"></span>
        <span>KUDA #${slot}</span>
      </div>
      <div class="slot-sub">${roleText}</div>
    `;
    slotGrid.appendChild(card);
  });
}

function setLobbyVisible(visible) {
  if (!lobbyOverlay) return;
  lobbyOverlay.classList.toggle("hidden", !visible);
}

const bgmBtn = document.getElementById("bgmBtn");
let bgmEnabled = true;
let audioCtx = null;
let bgmTimerId = null;
let bgmStep = 0;
let activeBgmPhase = null;
let lastCountdownBeepSec = null;

// Frekuensi nada (Hz) untuk melodi retro/chiptune ringan
const NOTE = {
  C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.0
};

const BGM_PATTERNS = {
  LOBBY: {
    tempoMs: 110,
    playStep(ctx, masterGain, stepIndex) {
      playLobbyStep(ctx, masterGain, stepIndex);
    }
  },
  RACING: {
    tempoMs: 122, // ~123 BPM (pas, nggak kecepetan)
    playStep(ctx, masterGain, stepIndex) {
      playRacingStep(ctx, masterGain, stepIndex);
    }
  },
  FINISHED: {
    tempoMs: 130,
    playStep(ctx, masterGain, stepIndex) {
      playFinishedStep(ctx, masterGain, stepIndex);
    }
  }
};

function startBgmForPhase(phase) {
  stopBgmLoop();
  bgmStep = 0;

  const pattern = BGM_PATTERNS[phase];
  if (!pattern || !bgmEnabled) return;

  const stepInterval = pattern.tempoMs || pattern.stepMs || 135;

  const tick = () => {
    if (!bgmEnabled) return;

    if (typeof pattern.playStep === "function") {
      const ctxAudio = ensureAudioContext();
      if (ctxAudio && ctxAudio.state === "running") {
        pattern.playStep(ctxAudio, ctxAudio.destination, bgmStep);
        bgmStep++;
      }
      return;
    }

    if (Array.isArray(pattern.events)) {
      if (bgmStep >= pattern.events.length) {
        stopBgmLoop();
        return;
      }
      const ev = pattern.events[bgmStep];
      playTone(ev.freq, ev.dur, pattern.type, pattern.gain);
      if (ev.bass) {
        playTone(ev.bass, ev.dur, pattern.bassType || "sine", pattern.bassGain || 0.05);
      }
      if (ev.lead) {
        playTone(ev.lead, ev.dur * 0.9, pattern.leadType || "square", pattern.leadGain || 0.025);
      }
      bgmStep++;
      return;
    }

    const idx = bgmStep % pattern.notes.length;
    const dur = (stepInterval / 1000) * 0.85;
    playTone(pattern.notes[idx], dur, pattern.type, pattern.gain);

    if (pattern.bass) {
      playTone(
        pattern.bass[idx % pattern.bass.length],
        dur * 0.9,
        pattern.bassType || "sine",
        pattern.bassGain || 0.05
      );
    }

    bgmStep++;
  };

  tick();
  bgmTimerId = setInterval(tick, stepInterval);
}

function ensureAudioContext() {
  if (!bgmEnabled) return null;
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq, durationSec, type, volume) {
  if (!freq || !bgmEnabled) return;
  const ctxAudio = ensureAudioContext();
  if (!ctxAudio || ctxAudio.state !== "running") return;

  const now = ctxAudio.currentTime;
  const osc = ctxAudio.createOscillator();
  const gainNode = ctxAudio.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gainNode.gain.setValueAtTime(0.0001, now);
  gainNode.gain.exponentialRampToValueAtTime(volume, now + 0.015);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gainNode);
  gainNode.connect(ctxAudio.destination);

  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

function playCountdownTick(secNum) {
  if (!bgmEnabled) return;
  if (secNum === 3) playTone(NOTE.G4, 0.14, "triangle", 0.055);
  else if (secNum === 2) playTone(NOTE.A4, 0.14, "triangle", 0.055);
  else if (secNum === 1) playTone(NOTE.B4, 0.14, "triangle", 0.06);
}

function playCountdownGo() {
  if (!bgmEnabled) return;
  playTone(NOTE.C5, 0.45, "triangle", 0.065);
}

function stopBgmLoop() {
  if (bgmTimerId !== null) {
    clearInterval(bgmTimerId);
    bgmTimerId = null;
  }
}

function syncBgmWithPhase(force = false) {
  const nextPhase = state?.phase || "LOBBY";
  if (!bgmEnabled) {
    activeBgmPhase = null;
    lastCountdownBeepSec = null;
    stopBgmLoop();
    return;
  }

  if (nextPhase === "COUNTDOWN") {
    activeBgmPhase = "COUNTDOWN";
    stopBgmLoop();
    return;
  }

  if (force || nextPhase !== activeBgmPhase) {
    activeBgmPhase = nextPhase;
    startBgmForPhase(nextPhase);
  }
}

function updateBgmButtonLabel() {
  if (!bgmBtn) return;
  bgmBtn.textContent = bgmEnabled ? "BGM: ON" : "BGM: OFF";
}

bgmBtn?.addEventListener("click", () => {
  bgmEnabled = !bgmEnabled;
  updateBgmButtonLabel();
  if (bgmEnabled) {
    ensureAudioContext();
    syncBgmWithPhase(true);
    if (state?.phase === "COUNTDOWN" && lastCountdownBeepSec != null) {
      playCountdownTick(lastCountdownBeepSec);
    }
  } else {
    syncBgmWithPhase(false);
  }
});

// Buka kunci audio saat interaksi pertama user di halaman
["pointerdown", "keydown"].forEach((evtName) => {
  window.addEventListener(
    evtName,
    () => {
      if (bgmEnabled) {
        ensureAudioContext();
        syncBgmWithPhase(true);
        if (state?.phase === "COUNTDOWN") {
          const curSec = Math.max(1, Math.ceil(state.countdown));
          lastCountdownBeepSec = curSec;
          playCountdownTick(curSec);
        }
      }
    },
    { once: true }
  );
});

function createRace(initialPhase = "LOBBY") {
  const horses = Array.from({ length: LANE_COUNT }, (_, i) => ({
    id: i + 1,
    name: remoteSlots[i] && slotNames[i] ? slotNames[i] : `#${i + 1}`,
    color: COLORS[i],
    isAI: !remoteSlots[i],
    x: 120,
    lane: i,
    targetLane: i,
    yOffset: 0,
    vy: 0,
    isJumping: false,
    baseSpeed: i < 2 ? 168 : 154 + Math.random() * 24,
    sprintBonus: 98,
    stamina: 100,
    isSprinting: false,
    status: "RUNNING",
    windedTimer: 0,
    exhaustedTimer: 0,
    stumbleTimer: 0,
    animPhase: Math.random() * 10,
    finishRank: null,
    finishTime: null,
    eliminatedAtX: null,
    aiDecisionTimer: 0
  }));

  const obstacles = [];
  const carrots = [];

  for (let x = 580; x < TRACK_LENGTH - 360; x += 275) {
    const lanes = [0, 1, 2, 3, 4, 5, 6, 7].sort(() => Math.random() - 0.5);
    const count = Math.floor(Math.random() * 4) + 2;
    for (let j = 0; j < count; j++) {
      obstacles.push({
        x: x + (Math.random() * 36 - 18),
        lane: lanes[j],
        type: Math.random() < 0.65 ? "FENCE" : "MUD",
        triggered: false
      });
    }

    const usedLanes = new Set(lanes.slice(0, count));
    const freeLanes = [0, 1, 2, 3, 4, 5, 6, 7].filter((l) => !usedLanes.has(l));
    if (freeLanes.length > 0 && Math.random() < 0.7) {
      carrots.push({
        x: x + 90,
        lane: freeLanes[Math.floor(Math.random() * freeLanes.length)],
        collected: false
      });
    }
  }

  lastCountdownBeepSec = null;

  state = {
    phase: initialPhase,
    countdown: 3.0,
    raceTime: 0,
    cameraX: 0,
    horses,
    obstacles,
    carrots,
    nextRank: 1
  };

  setLobbyVisible(initialPhase === "LOBBY");
  syncBgmWithPhase();
  if (initialPhase === "COUNTDOWN") {
    const firstSec = Math.max(1, Math.ceil(state.countdown));
    lastCountdownBeepSec = firstSec;
    playCountdownTick(firstSec);
  }
}

function openLobby() {
  createRace("LOBBY");
  setLobbyVisible(true);
  if (currentControllerUrl || currentQrDataUrl) {
    renderJoinQr(currentControllerUrl, currentQrDataUrl);
  }
}

function startRaceFromLobby() {
  createRace("COUNTDOWN");
  setLobbyVisible(false);
}

startBtn?.addEventListener("click", startRaceFromLobby);
toLobbyBtn?.addEventListener("click", openLobby);

function triggerExhausted(horse) {
  horse.stamina = 0;
  horse.isSprinting = false;
  if (horse.status !== "EXHAUSTED" && horse.windedTimer <= 0) {
    horse.windedTimer = 0.4;
    horse.exhaustedTimer = 1.1; // total ~1.5s bersama fase melambat
  }
}

function triggerJump(horse) {
  if (!horse.isJumping && horse.status === "RUNNING") {
    horse.isJumping = true;
    horse.vy = -335;
    horse.stamina -= JUMP_STAMINA_COST;
    if (horse.stamina <= 0) {
      triggerExhausted(horse);
    }
  }
}

function moveLane(horse, delta) {
  if (horse.status === "ELIMINATED" || horse.status === "FINISHED") return;
  horse.targetLane = Math.max(0, Math.min(LANE_COUNT - 1, horse.targetLane + delta));
}

function syncSprintInputs() {
  if (!state) return;
  const active = state.phase === "RACING";
  state.horses[0].isSprinting = active && Boolean(keys[" "]);
  state.horses[1].isSprinting = active && Boolean(keys["enter"]);
}

function computeRanks(horses) {
  const ordered = [...horses].sort((a, b) => {
    if (a.finishRank !== null && b.finishRank !== null) return a.finishRank - b.finishRank;
    if (a.finishRank !== null) return -1;
    if (b.finishRank !== null) return 1;

    if (a.status === "ELIMINATED" && b.status !== "ELIMINATED") return 1;
    if (b.status === "ELIMINATED" && a.status !== "ELIMINATED") return -1;

    return b.x - a.x;
  });

  const rankMap = new Map();
  ordered.forEach((h, idx) => rankMap.set(h.id, idx + 1));
  return rankMap;
}

window.addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if ([" ", "arrowup", "arrowdown", "enter"].includes(k)) e.preventDefault();
  if (k === "r") return createRace("COUNTDOWN");

  if (state?.phase === "LOBBY" && k === "enter") {
    return startRaceFromLobby();
  }

  keys[k] = true;
});

const socket = typeof io !== "undefined" ? io() : null;

if (socket) {
  socket.on("connect", () => {
    socket.emit("register_host");
  });

  socket.on("host_info", ({ controllerUrl, qrDataUrl }) => {
    if (controllerUrl && joinUrlEl) joinUrlEl.textContent = controllerUrl;
    renderJoinQr(controllerUrl, qrDataUrl);
  });

  socket.on("host_slots_detail", (detailList) => {
    detailList.forEach(({ slot, socketId, name }) => {
      slotSocketIds[slot - 1] = socketId;
      slotNames[slot - 1] = name || null;
    });
    syncOuterChrome();
  });

  socket.on("slots_update", (slotList) => {
    renderLobbySlots(slotList);
    slotList.forEach(({ slot, occupied, name }) => {
      const idx = slot - 1;
      remoteSlots[idx] = occupied;
      slotNames[idx] = occupied ? name || null : null;
      if (state && state.horses[idx]) {
        state.horses[idx].isAI = !occupied;
        state.horses[idx].name = occupied && name ? name : `#${slot}`;
        if (!occupied) state.horses[idx].isSprinting = false;
      }
    });
    syncOuterChrome();
  });

  socket.on("player_input", ({ slotIndex, type, value }) => {
    if (!state || !state.horses[slotIndex]) return;
    const horse = state.horses[slotIndex];
    horse.isAI = false;

    if (type === "LANE") moveLane(horse, value);
    if (type === "JUMP") triggerJump(horse);
    if (type === "SPRINT") {
      horse.isSprinting = Boolean(value) && state.phase === "RACING";
    }
  });
}

function pushHudToControllers(now) {
  if (!socket || !state || now - lastHudPush < 100) return;
  lastHudPush = now;

  const rankMap = computeRanks(state.horses);

  state.horses.forEach((h, idx) => {
    const targetSocketId = slotSocketIds[idx];
    if (!targetSocketId) return;

    socket.emit("push_controller_state", {
      targetSocketId,
      hud: {
        phase: state.phase,
        stamina: Math.round(h.stamina),
        status: h.windedTimer > 0 ? "WINDED" : h.status,
        exhaustedTimer: Number((h.exhaustedTimer + h.windedTimer).toFixed(1)),
        rank: rankMap.get(h.id) ?? 1
      }
    });
  });
}

window.addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  keys[k] = false;
  syncSprintInputs();
});

function updateAI(horse, dt) {
  horse.aiDecisionTimer -= dt;
  if (horse.aiDecisionTimer > 0) return;
  horse.aiDecisionTimer = 0.2 + Math.random() * 0.28;

  const upcoming = state.obstacles.find(
    (obs) => !obs.triggered && Math.abs(obs.lane - horse.targetLane) < 0.5 && obs.x > horse.x && obs.x - horse.x < 95
  );
  if (upcoming) {
    if (upcoming.type === "FENCE" && horse.stamina >= JUMP_STAMINA_COST) {
      triggerJump(horse);
    } else {
      const dir = horse.targetLane > 3 ? -1 : 1;
      moveLane(horse, dir);
    }
  }

  const dangerLeft = horse.x - state.cameraX < 170;
  if (dangerLeft && horse.stamina > 8) {
    horse.isSprinting = true;
  } else if (!horse.isSprinting && horse.stamina > 65 && Math.random() < 0.45) {
    horse.isSprinting = true;
  } else if (horse.isSprinting && horse.stamina < 14 && Math.random() < 0.65) {
    horse.isSprinting = false;
  }
}

function update(rawDt) {
  const dt = Math.min(rawDt, 0.05);

  if (!state || state.phase === "LOBBY" || state.phase === "FINISHED") return;

  if (state.phase === "COUNTDOWN") {
    const currentSec = Math.max(1, Math.ceil(state.countdown));
    if (lastCountdownBeepSec !== currentSec) {
      lastCountdownBeepSec = currentSec;
      playCountdownTick(currentSec);
    }

    state.countdown -= dt;
    if (state.countdown <= 0) {
      lastCountdownBeepSec = null;
      playCountdownGo();
      state.phase = "RACING";
      syncSprintInputs();
      syncBgmWithPhase();
    }
    return;
  }

  if (state.phase === "RACING") {
    state.raceTime += dt;
  }

  for (const h of state.horses) {
    if (h.status === "ELIMINATED" || h.status === "FINISHED") continue;
    if (h.isAI) updateAI(h, dt);

    if (h.windedTimer > 0) {
      h.isSprinting = false;
      h.windedTimer -= dt;
      const t = Math.max(0, Math.min(1, h.windedTimer / 0.4));
      const windedSpeed = h.baseSpeed * (0.2 + 0.4 * t);
      h.x += windedSpeed * dt;
      h.animPhase += (6 + 6 * t) * dt;
      h.lane += (h.targetLane - h.lane) * Math.min(1, dt * 14);

      if (h.windedTimer <= 0) {
        h.windedTimer = 0;
        h.status = "EXHAUSTED";
      }
      continue;
    }

    if (h.status === "EXHAUSTED") {
      h.isSprinting = false;
      h.exhaustedTimer -= dt;
      const totalRest = 1.1;
      h.stamina = Math.min(100, ((totalRest - h.exhaustedTimer) / totalRest) * 100);
      if (h.exhaustedTimer <= 0) {
        h.exhaustedTimer = 0;
        h.stamina = 100;
        h.status = "RUNNING";
      }
      continue;
    }

    if (h.isSprinting && h.stamina > 0) {
      h.stamina -= 34 * dt;
      if (h.stamina <= 0) {
        triggerExhausted(h);
        continue;
      }
    } else {
      h.stamina = Math.min(100, h.stamina + 18 * dt);
    }

    let speed = h.baseSpeed + (h.isSprinting ? h.sprintBonus : 0);
    if (h.stumbleTimer > 0) {
      h.stumbleTimer -= dt;
      speed *= 0.45;
    }
    h.x += speed * dt;

    const strideRate = h.isSprinting ? 18 : 11;
    h.animPhase += strideRate * dt;

    h.lane += (h.targetLane - h.lane) * Math.min(1, dt * 14);

    if (h.isJumping) {
      h.yOffset += h.vy * dt;
      h.vy += 980 * dt;
      if (h.yOffset >= 0) {
        h.yOffset = 0;
        h.vy = 0;
        h.isJumping = false;
      }
    }

    for (const carrot of state.carrots) {
      if (carrot.collected) continue;
      if (Math.abs(carrot.lane - h.lane) < 0.4 && Math.abs(carrot.x - h.x) < 18) {
        carrot.collected = true;
        h.stamina = Math.min(100, h.stamina + CARROT_STAMINA_GAIN);
      }
    }

    for (const obs of state.obstacles) {
      if (obs.triggered) continue;
      const sameLane = Math.abs(obs.lane - h.lane) < 0.35;
      const hitX = Math.abs(obs.x - h.x) < 18;
      if (sameLane && hitX) {
        if (obs.type === "FENCE" && h.yOffset > -14) {
          h.stumbleTimer = 0.45;
          obs.triggered = true;
        } else if (obs.type === "MUD" && h.yOffset > -6) {
          h.stumbleTimer = 0.25;
        }
      }
    }

    if (h.x >= TRACK_LENGTH) {
      h.x = TRACK_LENGTH;
      h.status = "FINISHED";
      h.finishRank = state.nextRank++;
      h.finishTime = state.raceTime;
    }
  }

  const active = state.horses.filter((h) => h.status === "RUNNING" || h.status === "EXHAUSTED");
  if (active.length > 0) {
    const leaderX = Math.max(...active.map((h) => h.x));
    const targetCam = Math.max(0, leaderX - canvas.width * 0.72);
    if (targetCam > state.cameraX) {
      state.cameraX += (targetCam - state.cameraX) * Math.min(1, dt * 8);
    }
  }

  for (const h of state.horses) {
    if ((h.status === "RUNNING" || h.status === "EXHAUSTED") && h.x < state.cameraX - 16) {
      h.status = "ELIMINATED";
      h.eliminatedAtX = h.x;
    }
  }

  if (!state.horses.some((h) => h.status === "RUNNING" || h.status === "EXHAUSTED")) {
    const eliminated = state.horses
      .filter((h) => h.status === "ELIMINATED")
      .sort((a, b) => (b.eliminatedAtX ?? 0) - (a.eliminatedAtX ?? 0));
    for (const h of eliminated) {
      h.finishRank = state.nextRank++;
    }
    state.phase = "FINISHED";

    const finishedTimes = state.horses
      .filter((h) => h.status === "FINISHED" && h.finishTime != null)
      .map((h) => h.finishTime);
    if (finishedTimes.length > 0) {
      const fastest = Math.min(...finishedTimes);
      if (bestRaceTime == null || fastest < bestRaceTime) {
        bestRaceTime = fastest;
      }
    }
    syncOuterChrome();
    syncBgmWithPhase();
  }
}

function drawHorse(h, sx, sy, groundY) {
  ctx.fillStyle = "rgba(0,0,0,0.32)";
  ctx.fillRect(sx - 14, groundY + 7, 28, 5);

  const isExhausted = h.status === "EXHAUSTED";
  const bodyColor = isExhausted ? "#7f8c9b" : h.color;
  const darkColor = isExhausted ? "#586370" : "#2b1d14";
  const maneColor = isExhausted ? "#47505c" : "#3b2618";
  const hoofColor = isExhausted ? "#3b424c" : "#1c1917";
  const riderShirt = isExhausted ? "#94a3b8" : "#f8fafc";
  const riderAccent = isExhausted ? "#64748b" : h.color;

  const phase = h.animPhase;
  const bob = isExhausted
    ? 3
    : h.isSprinting
    ? Math.abs(Math.sin(phase)) * -2.5
    : Math.sin(phase) * -1.2;

  const tailSwing = isExhausted ? 0 : Math.cos(phase * 0.8) * 2;
  ctx.fillStyle = maneColor;
  ctx.fillRect(sx - 18, sy - 6 + bob, 3, 5);
  ctx.fillRect(sx - 21, sy - 4 + bob + tailSwing * 0.5, 3, 7);
  ctx.fillRect(sx - 22, sy + 1 + bob + tailSwing, 2, 5);

  function drawArticulatedLeg(hipX, hipY, swingAngle, liftAmount, isFront, isFar) {
    ctx.save();
    ctx.translate(hipX, hipY - liftAmount);
    ctx.rotate(swingAngle);

    ctx.fillStyle = isFar ? darkColor : bodyColor;
    ctx.fillRect(-2, 0, 4, 5);

    const kneeBend = isFront ? -0.35 : 0.35;
    ctx.translate(0, 5);
    ctx.rotate(kneeBend);

    ctx.fillStyle = isFar ? darkColor : bodyColor;
    ctx.fillRect(-1.5, 0, 3, 5);

    ctx.fillStyle = hoofColor;
    ctx.fillRect(-1.5, 4.5, 3.5, 2);

    ctx.restore();
  }

  const speedFactor = isExhausted ? 0 : h.isJumping ? 0.35 : h.isSprinting ? 0.72 : 0.52;

  drawArticulatedLeg(
    sx - 10,
    sy - 1 + bob,
    Math.sin(phase) * speedFactor,
    isExhausted || h.isJumping ? 0 : Math.max(0, -Math.cos(phase)) * 3.5,
    false,
    true
  );
  drawArticulatedLeg(
    sx - 8,
    sy - 1 + bob,
    Math.sin(phase + Math.PI * 0.65) * speedFactor,
    isExhausted || h.isJumping ? 0 : Math.max(0, -Math.cos(phase + Math.PI * 0.65)) * 3.5,
    false,
    false
  );

  drawArticulatedLeg(
    sx + 8,
    sy - 1 + bob,
    Math.sin(phase + Math.PI) * speedFactor,
    isExhausted || h.isJumping ? 2 : Math.max(0, Math.sin(phase + Math.PI * 0.5)) * 4.5,
    true,
    true
  );
  drawArticulatedLeg(
    sx + 10,
    sy - 1 + bob,
    Math.sin(phase + Math.PI * 0.35) * speedFactor,
    isExhausted || h.isJumping ? 3 : Math.max(0, Math.sin(phase + Math.PI * 0.85)) * 5,
    true,
    false
  );

  ctx.fillStyle = bodyColor;
  ctx.fillRect(sx - 13, sy - 7 + bob, 25, 8);
  ctx.fillRect(sx - 11, sy - 9 + bob, 21, 3);
  ctx.fillRect(sx - 12, sy - 2 + bob, 22, 3);

  ctx.fillStyle = "#5c3a21";
  ctx.fillRect(sx - 5, sy - 9 + bob, 7, 9);

  ctx.fillStyle = bodyColor;
  ctx.fillRect(sx + 7, sy - 15 + bob, 6, 9);
  ctx.fillRect(sx + 9, sy - 18 + bob, 6, 5);

  ctx.fillStyle = maneColor;
  ctx.fillRect(sx + 5, sy - 16 + bob, 3, 9);
  ctx.fillRect(sx + 7, sy - 19 + bob, 3, 4);

  ctx.fillStyle = bodyColor;
  ctx.fillRect(sx + 11, sy - 19 + bob, 10, 6);
  ctx.fillRect(sx + 18, sy - 17 + bob, 5, 4);

  ctx.fillStyle = bodyColor;
  ctx.fillRect(sx + 12, sy - 23 + bob, 2.5, 4);
  ctx.fillRect(sx + 15.5, sy - 23 + bob, 2.5, 4);

  ctx.fillStyle = "#11151d";
  ctx.fillRect(sx + 17, sy - 17 + bob, 2, 2);

  const rBob = bob + (h.isJumping ? -2 : Math.cos(phase) * -1);

  ctx.fillStyle = "#3b2618";
  ctx.fillRect(sx - 2, sy - 12 + rBob, 5, 2.5);
  ctx.fillRect(sx + 2, sy - 10 + rBob, 2.5, 3.5);

  ctx.fillStyle = riderShirt;
  ctx.fillRect(sx - 5, sy - 18 + rBob, 7, 7);
  ctx.fillStyle = riderAccent;
  ctx.fillRect(sx - 5, sy - 18 + rBob, 7, 2);

  ctx.fillStyle = "#f1c27d";
  ctx.fillRect(sx + 2, sy - 15 + rBob, 5, 2);

  ctx.fillStyle = "#f1c27d";
  ctx.fillRect(sx - 4, sy - 23 + rBob, 6, 5);
  ctx.fillStyle = riderAccent;
  ctx.fillRect(sx - 5, sy - 25 + rBob, 8, 3);
  ctx.fillRect(sx + 1, sy - 23 + rBob, 3, 2);

  if (h.isSprinting && h.status === "RUNNING") {
    ctx.fillStyle = "#ffd166";
    ctx.fillRect(sx - 26, sy - 6 + bob, 5, 2);
    ctx.fillRect(sx - 30, sy - 1 + bob, 7, 2);
  }

  ctx.fillStyle = "#fff";
  ctx.font = "bold 11px monospace";
  ctx.fillText(h.name, sx - 12, sy - 30 + rBob);

  if (h.status === "EXHAUSTED") {
    ctx.fillStyle = "#ff595e";
    ctx.fillText(`OUT OF GAS ${h.exhaustedTimer.toFixed(1)}s`, sx - 28, sy - 42 + rBob);
  } else if (h.stumbleTimer > 0) {
    ctx.fillStyle = "#ff9f1c";
    ctx.fillText("STUMBLE!", sx - 22, sy - 42 + rBob);
  }
}

function drawHorseStaminaBar(horse, sx, groundY) {
  const barW = 36;
  const barH = 5;
  const bx = sx - barW / 2;
  const by = groundY + 15;

  ctx.fillStyle = "rgba(17, 21, 29, 0.85)";
  ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);

  const ratio = Math.max(0, Math.min(1, horse.stamina / 100));
  ctx.fillStyle =
    horse.status === "EXHAUSTED"
      ? "#ff595e"
      : horse.stamina < 25
      ? "#ff9f1c"
      : "#52b788";
  ctx.fillRect(bx, by, barW * ratio, barH);
}

function drawCheckeredStrip(x, topY, height, width, sqSize) {
  ctx.save();
  ctx.globalAlpha = 0.55;
  for (let y = topY, row = 0; y < topY + height; y += sqSize, row++) {
    const h = Math.min(sqSize, topY + height - y);
    for (let col = 0; col < Math.ceil(width / sqSize); col++) {
      const w = Math.min(sqSize, width - col * sqSize);
      ctx.fillStyle = (row + col) % 2 === 0 ? "#f8fafc" : "#14171f";
      ctx.fillRect(Math.round(x + col * sqSize), Math.round(y), Math.ceil(w), Math.ceil(h));
    }
  }
  ctx.restore();
}

function drawBannerBadge(centerX, y, text, bgColor, textColor) {
  ctx.save();
  ctx.font = "bold 11px monospace";
  const padX = 8;
  const textW = ctx.measureText(text).width;
  const boxW = textW + padX * 2;
  const boxH = 18;
  const bx = Math.round(centerX - boxW / 2);
  const by = Math.round(y - boxH / 2);

  ctx.fillStyle = "#11151d";
  ctx.fillRect(bx - 1, by - 1, boxW + 2, boxH + 2);
  ctx.fillStyle = bgColor;
  ctx.fillRect(bx, by, boxW, boxH);

  ctx.fillStyle = textColor;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, Math.round(centerX), Math.round(y + 0.5));
  ctx.restore();
}

function drawTrackLineMarkers() {
  const trackHeight = LANE_COUNT * LANE_HEIGHT;

  const startX = 120 - state.cameraX;
  if (startX >= -36 && startX <= canvas.width + 36) {
    drawCheckeredStrip(startX, TRACK_TOP, trackHeight, 16, 8);
    drawBannerBadge(startX + 8, TRACK_TOP - 11, "START", "#06d6a0", "#111827");
  }

  const finishX = TRACK_LENGTH - state.cameraX;
  if (finishX >= -40 && finishX <= canvas.width + 40) {
    drawCheckeredStrip(finishX, TRACK_TOP, trackHeight, 24, 8);
    drawBannerBadge(finishX + 12, TRACK_TOP - 11, "FINISH", "#ffd166", "#111827");
  }
}

function drawStadiumScenery(now) {
  const trackBottom = TRACK_TOP + LANE_COUNT * LANE_HEIGHT;
  const scrollSlow = state.cameraX * 0.25;
  const scrollMid = state.cameraX * 0.55;

  const standW = 540;
  const standH = 52;
  const standX = 16;
  const standY = 8;

  ctx.fillStyle = "#252c3b";
  ctx.fillRect(standX, standY, standW, standH);

  const tierTops = [standY + 2, standY + 18, standY + 34];
  tierTops.forEach((ty, tIdx) => {
    ctx.fillStyle = tIdx % 2 === 0 ? "#333d52" : "#2b3346";
    ctx.fillRect(standX, ty, standW, 15);
    ctx.fillStyle = "#475569";
    ctx.fillRect(standX + 3, ty + 13, standW - 6, 2);
  });

  const crowdRows = [standY + 6, standY + 22, standY + 38];
  const hatColors = ["#f8fafc", "#ffd166", "#ff595e", "#4da6ff", "#a855f7", null];
  const hairColors = ["#2b1d14", "#7c3f1d", "#1e293b", "#d97706"];

  crowdRows.forEach((ry, rowIdx) => {
    for (let x = standX + 8; x < standX + standW - 12; x += 14) {
      const seed = Math.abs(Math.floor((x + rowIdx * 41 + Math.floor(scrollSlow * 0.12)) / 14));
      const shirtColor = COLORS[seed % COLORS.length];
      const hatColor = hatColors[(seed + rowIdx * 2) % hatColors.length];
      const hairColor = hairColors[seed % hairColors.length];

      const isCheering = state.phase === "RACING" && ((seed + rowIdx) % 3 === 0);
      const wave = state.phase === "RACING"
        ? Math.sin(now * 0.014 + seed * 0.9 + rowIdx) * (isCheering ? 2.2 : 1.0)
        : 0;
      const py = Math.round(ry + wave);

      if (isCheering || state.phase === "FINISHED") {
        ctx.fillStyle = "#f1c27d";
        ctx.fillRect(x - 2, py - 2, 2, 4);
        ctx.fillRect(x + 6, py - 2, 2, 4);
      }

      ctx.fillStyle = shirtColor;
      ctx.fillRect(x, py, 6, 6);

      ctx.fillStyle = "#f1c27d";
      ctx.fillRect(x + 1, py - 4, 4, 4);

      if (hatColor) {
        ctx.fillStyle = hatColor;
        ctx.fillRect(x, py - 6, 6, 2);
      } else {
        ctx.fillStyle = hairColor;
        ctx.fillRect(x + 1, py - 5, 4, 2);
      }
    }
  });

  if (state.phase === "RACING" || state.phase === "FINISHED") {
    for (let c = 0; c < 18; c++) {
      const cx = standX + ((c * 31 + Math.floor(now * 0.06)) % (standW - 12)) + 6;
      const cy = standY + ((c * 17 + Math.floor(now * 0.09)) % (standH - 6)) + 3;
      ctx.fillStyle = COLORS[c % COLORS.length];
      ctx.fillRect(cx, cy, 3, 3);
    }
  }

  const postSpacing = 36;
  const postOffset = -(state.cameraX % postSpacing);

  ctx.fillStyle = "#e2e8f0";
  ctx.fillRect(0, TRACK_TOP - 5, canvas.width, 2);
  ctx.fillRect(0, trackBottom + 3, canvas.width, 2);

  for (let px = postOffset; px < canvas.width + postSpacing; px += postSpacing) {
    ctx.fillStyle = "#cbd5e1";
    ctx.fillRect(Math.round(px), TRACK_TOP - 8, 3, 8);
    ctx.fillRect(Math.round(px), trackBottom, 3, 8);
  }

  const groundStripY = trackBottom + 8;
  const groundStripH = canvas.height - groundStripY;
  if (groundStripH > 0) {
    const floorY = canvas.height - 5;

    // Dasar rumput hutan + tepi atas & tanah bawah
    ctx.fillStyle = "#1f4226";
    ctx.fillRect(0, groundStripY, canvas.width, groundStripH);
    ctx.fillStyle = "#2b5933";
    ctx.fillRect(0, groundStripY, canvas.width, 3);
    ctx.fillStyle = "#152e1a";
    ctx.fillRect(0, floorY, canvas.width, 5);

    // 1. Layer belakang: siluet pepohonan jauh (statis)
    const backSpacing = 64;
    for (let bx = 8, bIdx = 0; bx < canvas.width; bx += backSpacing, bIdx++) {
      const bHash = Math.abs(bIdx * 29 + 7);
      const x = bx + (bHash % 14);

      ctx.fillStyle = bIdx % 2 === 0 ? "#18361f" : "#1b3d23";
      if (bHash % 3 === 0) {
        // Siluet cemara jauh
        ctx.fillRect(x + 4, floorY - 26, 12, 26);
        ctx.fillRect(x + 6, floorY - 32, 8, 8);
        ctx.fillRect(x + 8, floorY - 36, 4, 5);
      } else {
        // Siluet semak/pohon bulat jauh
        ctx.fillRect(x, floorY - 20, 22, 20);
        ctx.fillRect(x + 4, floorY - 25, 14, 7);
      }
    }

    // 2. Layer depan: variasi aset hutan & pinggir lintasan (statis)
    const propSpacing = 68;
    for (let gx = 10, idx = 0; gx < canvas.width; gx += propSpacing, idx++) {
      const hash = Math.abs(idx * 37 + 13);
      const variant = hash % 6;
      const jitterX = (hash % 12) - 4;
      const x = gx + jitterX;

      // Rumput kecil di sela-sela aset
      ctx.fillStyle = "#40916c";
      ctx.fillRect(x + 34, floorY - 4, 2, 4);
      ctx.fillRect(x + 37, floorY - 6, 2, 6);

      if (variant === 0 || variant === 4) {
        // Pohon Cemara (Pine)
        ctx.fillStyle = "#4a2e1b";
        ctx.fillRect(x + 7, floorY - 8, 4, 8);

        ctx.fillStyle = "#2d6a4f";
        ctx.fillRect(x + 1, floorY - 15, 16, 7);
        ctx.fillStyle = "#40916c";
        ctx.fillRect(x + 3, floorY - 22, 12, 8);
        ctx.fillStyle = "#52b788";
        ctx.fillRect(x + 5, floorY - 29, 8, 8);
        ctx.fillRect(x + 7, floorY - 33, 4, 5);
      } else if (variant === 1) {
        // Pohon Rindang (Oak)
        ctx.fillStyle = "#4a2e1b";
        ctx.fillRect(x + 8, floorY - 11, 5, 11);

        ctx.fillStyle = "#1b4332";
        ctx.fillRect(x + 1, floorY - 22, 19, 12);
        ctx.fillStyle = "#2d6a4f";
        ctx.fillRect(x + 2, floorY - 26, 17, 13);
        ctx.fillStyle = "#52b788";
        ctx.fillRect(x + 5, floorY - 29, 11, 6);
      } else if (variant === 2) {
        // Semak Berry & Bunga Liar
        ctx.fillStyle = "#2d6a4f";
        ctx.fillRect(x + 2, floorY - 11, 18, 11);
        ctx.fillStyle = "#40916c";
        ctx.fillRect(x + 4, floorY - 14, 14, 6);

        const berryColor = idx % 2 === 0 ? "#ff595e" : "#ffd166";
        ctx.fillStyle = berryColor;
        ctx.fillRect(x + 5, floorY - 10, 2, 2);
        ctx.fillRect(x + 10, floorY - 12, 2, 2);
        ctx.fillRect(x + 15, floorY - 9, 2, 2);
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(x + 8, floorY - 7, 2, 2);
      } else if (variant === 3) {
        // Batu Berlumut + Jamur Merah
        ctx.fillStyle = "#475569";
        ctx.fillRect(x + 2, floorY - 10, 14, 10);
        ctx.fillStyle = "#94a3b8";
        ctx.fillRect(x + 3, floorY - 9, 9, 3);
        ctx.fillStyle = "#52b788";
        ctx.fillRect(x + 4, floorY - 11, 7, 2);

        ctx.fillStyle = "#64748b";
        ctx.fillRect(x + 15, floorY - 6, 7, 6);

        // Jamur kecil
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(x + 26, floorY - 4, 2, 4);
        ctx.fillStyle = "#ff595e";
        ctx.fillRect(x + 24, floorY - 7, 6, 3);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(x + 26, floorY - 6, 1, 1);
      } else {
        // Tumpukan Jerami (Hay Bale) + Patok Kayu
        ctx.fillStyle = "#b07d3b";
        ctx.fillRect(x + 2, floorY - 11, 16, 11);
        ctx.fillStyle = "#e9c46a";
        ctx.fillRect(x + 3, floorY - 10, 14, 9);
        ctx.fillStyle = "#7f4f24";
        ctx.fillRect(x + 6, floorY - 10, 2, 9);
        ctx.fillRect(x + 12, floorY - 10, 2, 9);

        // Patok kayu kecil
        ctx.fillStyle = "#5c3a21";
        ctx.fillRect(x + 23, floorY - 13, 3, 13);
        ctx.fillStyle = "#ffd166";
        ctx.fillRect(x + 23, floorY - 11, 3, 2);
      }
    }
  }
}

function drawScoreboardConfetti(now, boxX, boxY, boxW, boxH) {
  ctx.save();
  const count = 36;
  for (let i = 0; i < count; i++) {
    const seedX = ((i * 73 + 19) % 100) / 100;
    const speedY = 0.045 + (i % 5) * 0.012;
    const sway = Math.sin(now * 0.005 + i * 1.3) * 10;

    const x = Math.round(boxX - 18 + seedX * (boxW + 36) + sway);
    const y = Math.round(boxY - 14 + ((now * speedY + i * 37) % (boxH + 28)));
    const w = i % 2 === 0 ? 5 : 4;
    const h = i % 3 === 0 ? 5 : 3;

    ctx.fillStyle = COLORS[i % COLORS.length];
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();
}

function drawCarrotItem(sx, sy, now) {
  const bob = Math.sin(now * 0.008 + sx * 0.05) * 1.5;
  const y = Math.round(sy + bob);
  const x = Math.round(sx);

  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  ctx.fillRect(x - 7, Math.round(sy + 6), 14, 3);

  ctx.fillStyle = "#2d6a4f";
  ctx.fillRect(x + 6, y - 5, 4, 3);
  ctx.fillRect(x + 6, y + 1, 4, 3);
  ctx.fillStyle = "#74c69d";
  ctx.fillRect(x + 8, y - 6, 4, 3);
  ctx.fillRect(x + 8, y + 2, 4, 3);

  ctx.fillStyle = "#14171f";
  ctx.fillRect(x - 9, y - 4, 16, 8);
  ctx.fillStyle = "#ff7b00";
  ctx.fillRect(x - 8, y - 3, 14, 6);
  ctx.fillRect(x - 10, y - 2, 3, 4);

  ctx.fillStyle = "#ffaa00";
  ctx.fillRect(x - 7, y - 3, 12, 2);

  ctx.restore();
}

function drawObstacleItem(obs, sx, sy) {
  const x = Math.round(sx);
  const y = Math.round(sy);

  ctx.save();
  if (obs.type === "FENCE") {
    const postColor = obs.triggered ? "#5c4028" : "#8c5327";
    const railColor = obs.triggered ? "#7a5638" : "#d9822b";
    const railTop = obs.triggered ? "#966b48" : "#f4a261";

    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.fillRect(x - 9, y + 8, 18, 3);

    ctx.fillStyle = "#14171f";
    ctx.fillRect(x - 8, y - 15, 4, 24);
    ctx.fillRect(x + 4, y - 15, 4, 24);
    ctx.fillRect(x - 10, y - 11, 20, 5);
    ctx.fillRect(x - 10, y - 2, 20, 5);

    ctx.fillStyle = postColor;
    ctx.fillRect(x - 7, y - 14, 2, 22);
    ctx.fillRect(x + 5, y - 14, 2, 22);

    ctx.fillStyle = railColor;
    ctx.fillRect(x - 9, y - 10, 18, 3);
    ctx.fillRect(x - 9, y - 1, 18, 3);

    ctx.fillStyle = railTop;
    ctx.fillRect(x - 9, y - 10, 18, 1);
    ctx.fillRect(x - 9, y - 1, 18, 1);
  } else {
    ctx.fillStyle = "#2b190d";
    ctx.fillRect(x - 18, y - 3, 36, 12);
    ctx.fillRect(x - 14, y - 5, 28, 16);

    ctx.fillStyle = "#4a2c18";
    ctx.fillRect(x - 16, y - 2, 32, 10);
    ctx.fillRect(x - 12, y - 4, 24, 14);

    ctx.fillStyle = "#382010";
    ctx.fillRect(x - 9, y, 18, 6);
    ctx.fillStyle = "#7f5539";
    ctx.fillRect(x - 10, y - 2, 7, 2);
  }
  ctx.restore();
}

function draw(now) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "#1f2430";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  drawStadiumScenery(now);

  for (let i = 0; i < LANE_COUNT; i++) {
    const y = TRACK_TOP + i * LANE_HEIGHT;
    ctx.fillStyle = i % 2 === 0 ? "#3a7d44" : "#336f3c";
    ctx.fillRect(0, y, canvas.width, LANE_HEIGHT);
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.beginPath();
    ctx.moveTo(0, y + LANE_HEIGHT);
    ctx.lineTo(canvas.width, y + LANE_HEIGHT);
    ctx.stroke();
  }

  const grad = ctx.createLinearGradient(0, 0, 46, 0);
  grad.addColorStop(0, "rgba(255, 77, 77, 0.35)");
  grad.addColorStop(1, "rgba(255, 77, 77, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, TRACK_TOP, 46, LANE_COUNT * LANE_HEIGHT);

  drawTrackLineMarkers();

  for (const carrot of state.carrots) {
    if (carrot.collected) continue;
    const sx = carrot.x - state.cameraX;
    if (sx < -30 || sx > canvas.width + 30) continue;
    const sy = TRACK_TOP + carrot.lane * LANE_HEIGHT + LANE_HEIGHT * 0.5;
    drawCarrotItem(sx, sy, now);
  }

  for (const obs of state.obstacles) {
    const sx = obs.x - state.cameraX;
    if (sx < -40 || sx > canvas.width + 40) continue;
    const sy = TRACK_TOP + obs.lane * LANE_HEIGHT + LANE_HEIGHT * 0.5;
    drawObstacleItem(obs, sx, sy);
  }

  state.horses.forEach((h, idx) => {
    if (h.status === "ELIMINATED") return;
    const sx = h.x - state.cameraX;
    const groundY = TRACK_TOP + h.lane * LANE_HEIGHT + LANE_HEIGHT * 0.5;
    const sy = groundY + h.yOffset;
    drawHorse(h, sx, sy, groundY);
    if (remoteSlots[idx]) {
      drawHorseStaminaBar(h, sx, groundY);
    }
  });

  const mapX = 565;
  const mapY = 22;
  const mapW = 370;
  const mapH = 10;

  ctx.save();
  ctx.fillStyle = "#94a3b8";
  ctx.font = "bold 9px monospace";
  ctx.fillText("START", mapX, mapY - 4);
  ctx.textAlign = "right";
  ctx.fillText("FINISH", mapX + mapW, mapY - 4);
  ctx.textAlign = "left";

  ctx.fillStyle = "#11151d";
  ctx.fillRect(mapX - 2, mapY - 2, mapW + 4, mapH + 4);
  ctx.fillStyle = "#2b3344";
  ctx.fillRect(mapX, mapY, mapW, mapH);

  ctx.fillStyle = "#ffd166";
  ctx.fillRect(mapX + mapW - 3, mapY, 3, mapH);

  const drawOrder = state.horses
    .map((h, idx) => ({ h, idx }))
    .filter(({ h }) => h.status !== "ELIMINATED")
    .sort((a, b) => Number(Boolean(remoteSlots[a.idx])) - Number(Boolean(remoteSlots[b.idx])));

  for (const { h, idx } of drawOrder) {
    const ratio = Math.max(0, Math.min(1, (h.x - 120) / (TRACK_LENGTH - 120)));
    const mx = Math.round(mapX + ratio * (mapW - 8));
    const my = Math.round(mapY - 2);
    const isPlayer = Boolean(remoteSlots[idx]);

    if (isPlayer) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(mx - 1, my - 1, 10, mapH + 6);
    }

    ctx.fillStyle = h.color;
    ctx.fillRect(mx, my, 8, mapH + 4);
  }
  ctx.restore();

  if (state.phase === "COUNTDOWN") {
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#ffd166";
    ctx.font = "bold 56px monospace";
    const num = Math.max(1, Math.ceil(state.countdown));
    ctx.fillText(String(num), canvas.width / 2 - 16, canvas.height / 2 + 18);
  }

  if (state.phase === "FINISHED") {
    const panelX = 220;
    const panelY = 75;
    const panelW = 520;
    const panelH = 330;

    ctx.fillStyle = "rgba(0,0,0,0.82)";
    ctx.fillRect(panelX, panelY, panelW, panelH);

    drawScoreboardConfetti(now, panelX, panelY, panelW, panelH);

    ctx.fillStyle = "#ffd166";
    ctx.font = "bold 18px monospace";
    ctx.fillText("HASIL BALAPAN", panelX + 28, panelY + 34);

    ctx.save();
    ctx.fillStyle = "#94a3b8";
    ctx.font = "bold 13px monospace";
    ctx.textAlign = "right";
    ctx.fillText(`TOTAL: ${formatRaceClock(state.raceTime)}`, panelX + panelW - 24, panelY + 33);
    ctx.restore();

    ctx.fillStyle = "#cbd5e1";
    ctx.font = "12px monospace";
    ctx.fillText("Tekan R untuk ulang", panelX + 28, panelY + 53);

    const ranked = [...state.horses].sort((a, b) => (a.finishRank ?? 99) - (b.finishRank ?? 99));
    ctx.font = "15px monospace";
    ranked.forEach((h, idx) => {
      ctx.fillStyle = h.color;
      const label = h.status === "FINISHED" ? "FINISH" : "OUT";
      const isHp = remoteSlots[h.id - 1];
      const tag = isHp ? "(Pemain)" : "(AI)";
      const displayName = isHp ? h.name : `Kuda ${h.name}`;
      const timeSuffix = h.finishTime != null ? ` [${formatRaceClock(h.finishTime)}]` : "";
      ctx.fillText(`#${idx + 1} ${displayName} ${tag} - ${label}${timeSuffix}`, panelX + 38, panelY + 78 + idx * 27);
    });
  }
}

let lastTime = performance.now();
function loop(now) {
  const dt = (now - lastTime) / 1000;
  lastTime = now;
  update(dt);
  draw(now);
  pushHudToControllers(now);
  requestAnimationFrame(loop);
}

createRace("LOBBY");
syncOuterChrome();
updateBgmButtonLabel();
requestAnimationFrame(loop);