(() => {
  "use strict";

  const LOGICAL_WIDTH = 960;
  const LOGICAL_HEIGHT = 540;
  const MAX_DELTA_SECONDS = 0.05;
  const MAX_RPM = 90;
  const DRUM_ACCEL_RPM = 110;
  const DRUM_DAMPING = 2.8;
  const MAX_ACTIVE_ORE = 42;

  const ORE_TYPES = Object.freeze([
    {
      id: "fine",
      name: "Fine Chaff",
      density: 0.45,
      targetRadius: 134,
      color: "#9fb5a9",
      stroke: "#dce8e1",
      shape: "circle",
      size: 4.5,
      points: 10,
    },
    {
      id: "grain",
      name: "Amber Grain",
      density: 0.75,
      targetRadius: 174,
      color: "#e0a542",
      stroke: "#f7dba0",
      shape: "diamond",
      size: 5.5,
      points: 15,
    },
    {
      id: "heavy",
      name: "Dense Iron",
      density: 1.0,
      targetRadius: 214,
      color: "#c96843",
      stroke: "#f0a988",
      shape: "hex",
      size: 6.2,
      points: 25,
    },
  ]);

  const SILO_ENTRY_ANGLES = [
    -Math.PI * 0.78, // Upper-left main silo feed
    -Math.PI * 0.22, // Upper-right main silo feed
    Math.PI * 0.84,  // Lower-left conveyor feed
    Math.PI * 0.16,  // Lower-right conveyor feed
  ];

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const GAME_STATES = Object.freeze({
    MENU: "MAIN_MENU",
    LEVEL_SELECT: "LEVEL_SELECTION",
    PLAYING: "PLAYING",
    PAUSED: "PAUSED",
    LEVEL_COMPLETE: "LEVEL_COMPLETED",
    GAME_OVER: "GAME_OVER",
    RESTART: "RESTART",
  });

  const LEVELS = [
    { number: 1, name: "Intake Terrace", rpm: 24, totalOre: 100 },
    { number: 2, name: "Separator Deck", rpm: 34, totalOre: 120 },
    { number: 3, name: "High Silo Crown", rpm: 46, totalOre: 140 },
  ];

  const ui = {
    hudBar: document.getElementById("hudBar"),
    levelLabel: document.getElementById("hudLevelLabel"),
    score: document.getElementById("statScore"),
    timer: document.getElementById("statTimer"),
    level: document.getElementById("statLevel"),
    separated: document.getElementById("statSeparated"),
    remaining: document.getElementById("statRemaining"),
    chute: document.getElementById("statChute"),
    throughput: document.getElementById("statThroughput"),
    efficiency: document.getElementById("statEfficiency"),
    efficiencyFill: document.getElementById("efficiencyFill"),
    pauseBtn: document.getElementById("btnPause"),
    resetBtn: document.getElementById("btnReset"),
    menuBtn: document.getElementById("btnMenu"),
    statusBadge: document.getElementById("statusBadge"),
    mainMenu: document.getElementById("mainMenu"),
    levelPanel: document.getElementById("levelPanel"),
    instructionsPanel: document.getElementById("instructionsPanel"),
    settingsPanel: document.getElementById("settingsPanel"),
    pausedPanel: document.getElementById("pausedPanel"),
    levelCompletePanel: document.getElementById("levelCompletePanel"),
    gameOverPanel: document.getElementById("gameOverPanel"),
    exitPanel: document.getElementById("exitPanel"),
    completeSummary: document.getElementById("completeSummary"),
    resStars: document.getElementById("resStars"),
    resScore: document.getElementById("resScore"),
    resAccuracy: document.getElementById("resAccuracy"),
    resRating: document.getElementById("resRating"),
    gameOverSummary: document.getElementById("gameOverSummary"),
    playBtn: document.getElementById("btnPlay"),
    levelsBtn: document.getElementById("btnLevels"),
    instructionsBtn: document.getElementById("btnInstructions"),
    settingsBtn: document.getElementById("btnSettings"),
    exitBtn: document.getElementById("btnExit"),
    returnMenuBtn: document.getElementById("btnReturnMenu"),
    resumeGameBtn: document.getElementById("btnResumeGame"),
    pausedRestartBtn: document.getElementById("btnPausedRestart"),
    pausedMenuBtn: document.getElementById("btnPausedMenu"),
    nextLevelBtn: document.getElementById("btnNextLevel"),
    completeRestartBtn: document.getElementById("btnCompleteRestart"),
    completeMenuBtn: document.getElementById("btnCompleteMenu"),
    gameOverRestartBtn: document.getElementById("btnGameOverRestart"),
    gameOverMenuBtn: document.getElementById("btnGameOverMenu"),
    settingParticles: document.getElementById("settingParticles"),
    settingSpeed: document.getElementById("settingSpeed"),
    settingMute: document.getElementById("settingMute"),
    settingVolume: document.getElementById("settingVolume"),
  };

  let settings = {
    particles: true,
    baseRpm: 24,
    muted: false,
    volume: 0.6,
  };

  // Lightweight Web Audio API procedural sound engine (zero external files)
  const AudioEngine = {
    ctx: null,
    masterGain: null,
    ambientOsc: null,
    ambientGain: null,

    ensure() {
      if (this.ctx) {
        if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
        return true;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = settings.muted ? 0 : settings.volume;
      this.masterGain.connect(this.ctx.destination);

      // Subtle industrial background hum
      this.ambientOsc = this.ctx.createOscillator();
      this.ambientGain = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 130;
      this.ambientOsc.type = "sawtooth";
      this.ambientOsc.frequency.value = 54;
      this.ambientGain.gain.value = 0.04;
      this.ambientOsc.connect(filter);
      filter.connect(this.ambientGain);
      this.ambientGain.connect(this.masterGain);
      this.ambientOsc.start();
      return true;
    },

    updateVolume() {
      if (!this.masterGain || !this.ctx) return;
      this.masterGain.gain.setTargetAtTime(
        settings.muted ? 0 : settings.volume,
        this.ctx.currentTime,
        0.04
      );
    },

    tone(freq, duration, type = "sine", gainPeak = 0.14, freqEnd = null) {
      if (settings.muted || !this.ensure()) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (freqEnd !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    },

    playSeparate(oreId) {
      const pitch = oreId === "fine" ? 660 : oreId === "grain" ? 520 : 390;
      this.tone(pitch, 0.12, "triangle", 0.11, pitch * 1.18);
    },

    playHopperAlarm() {
      this.tone(175, 0.18, "sawtooth", 0.11, 120);
    },

    playCollision() {
      this.tone(110, 0.08, "square", 0.05, 70);
    },

    playLevelComplete() {
      this.tone(440, 0.2, "triangle", 0.14);
      setTimeout(() => this.tone(554, 0.2, "triangle", 0.14), 120);
      setTimeout(() => this.tone(659, 0.35, "triangle", 0.16), 240);
    },
  };

  let currentLevel = {
    number: 1,
    name: "Intake Terrace",
    rpm: 24,
  };

  let input = {
    rotateLeft: false,
    rotateRight: false,
    dragging: false,
    lastDragAngle: 0,
  };

  function spawnOreParticle(entryIndex) {
    const oreType = ORE_TYPES[Math.floor(Math.random() * ORE_TYPES.length)];
    const angle =
      entryIndex !== undefined
        ? SILO_ENTRY_ANGLES[entryIndex % SILO_ENTRY_ANGLES.length]
        : SILO_ENTRY_ANGLES[Math.floor(Math.random() * SILO_ENTRY_ANGLES.length)];
    return {
      type: oreType,
      lane: Math.random() < 0.5 ? "A" : "B",
      angle: angle + (Math.random() - 0.5) * 0.12,
      radius: 214,
      targetRadius: oreType.targetRadius,
      angularSpeed: 0.35 + (1 - oreType.density) * 0.35,
      life: 0,
      settled: false,
      rotation: Math.random() * Math.PI * 2,
    };
  }

  function createInitialState() {
    const grains = [];
    const grainCount = 24;
    for (let i = 0; i < grainCount; i += 1) {
      const oreType = ORE_TYPES[i % ORE_TYPES.length];
      grains.push({
        type: oreType,
        angle: (Math.PI * 2 * i) / grainCount,
        radius: oreType.targetRadius,
        targetRadius: oreType.targetRadius,
        angularSpeed: 0.35 + (1 - oreType.density) * 0.35,
        life: 0,
        settled: true,
        rotation: (i * 0.7) % (Math.PI * 2),
      });
    }

    return {
      screen: "menu",
      paused: false,
      elapsed: 0,
      playTime: 0,
      spawnTimer: 0,
      supplyRate: 0,
      nextEntryIndex: 0,
      rotorAngle: 0,
      rpm: currentLevel.rpm,
      score: 0,
      totalOre: 80 + currentLevel.number * 20,
      separatedOre: 0,
      chuteStatus: "Clear",
      efficiency: 100,
      penalties: 0,
      ringCounts: { fine: 0, grain: 0, heavy: 0 },
      chutes: {
        A: { label: "Chute A", count: 0, capacity: Math.ceil((80 + currentLevel.number * 20) * 0.5), recent: 0, throughput: 0 },
        B: { label: "Chute B", count: 0, capacity: Math.ceil((80 + currentLevel.number * 20) * 0.5), recent: 0, throughput: 0 },
      },
      chuteSampleTimer: 0,
      penaltyFlash: 0,
      augerHoppers:
        currentLevel.number === 1
          ? [
              { angle: -Math.PI * 0.5, radius: 174, arcWidth: 0.34, cycleOffset: 0, cyclePeriod: 6.5, duty: 0.45, moveSpeed: 0, active: false, spin: 0 },
              { angle: Math.PI * 0.5, radius: 134, arcWidth: 0.38, cycleOffset: 3.2, cyclePeriod: 6.5, duty: 0.45, moveSpeed: 0, active: false, spin: 0 },
              { angle: 0, radius: 214, arcWidth: 0.28, cycleOffset: 1.6, cyclePeriod: 7.5, duty: 0.4, moveSpeed: 0, active: false, spin: 0 },
            ]
          : currentLevel.number === 2
          ? [
              { angle: -Math.PI * 0.5, radius: 174, arcWidth: 0.34, cycleOffset: 0, cyclePeriod: 4.8, duty: 0.5, moveSpeed: 0.28, active: false, spin: 0 },
              { angle: Math.PI * 0.5, radius: 134, arcWidth: 0.38, cycleOffset: 2.1, cyclePeriod: 4.2, duty: 0.48, moveSpeed: -0.34, active: false, spin: 0 },
              { angle: 0, radius: 214, arcWidth: 0.3, cycleOffset: 1.0, cyclePeriod: 5.2, duty: 0.52, moveSpeed: 0.22, active: false, spin: 0 },
              { angle: Math.PI, radius: 214, arcWidth: 0.3, cycleOffset: 3.6, cyclePeriod: 5.2, duty: 0.48, moveSpeed: 0.22, active: false, spin: 0 },
            ]
          : [
              { angle: -Math.PI * 0.5, radius: 174, arcWidth: 0.36, cycleOffset: 0, cyclePeriod: 3.8, duty: 0.55, moveSpeed: 0.42, active: false, spin: 0 },
              { angle: Math.PI * 0.5, radius: 134, arcWidth: 0.4, cycleOffset: 1.2, cyclePeriod: 3.4, duty: 0.52, moveSpeed: -0.48, active: false, spin: 0 },
              { angle: 0, radius: 214, arcWidth: 0.32, cycleOffset: 0.8, cyclePeriod: 4.0, duty: 0.54, moveSpeed: 0.36, active: false, spin: 0 },
              { angle: Math.PI, radius: 214, arcWidth: 0.32, cycleOffset: 2.6, cyclePeriod: 4.0, duty: 0.54, moveSpeed: 0.36, active: false, spin: 0 },
              { angle: Math.PI * 0.25, radius: 174, arcWidth: 0.32, cycleOffset: 2.0, cyclePeriod: 3.6, duty: 0.5, moveSpeed: -0.3, active: false, spin: 0 },
            ],
      grains,
      effects: [],
      sparks: [],
      pointer: {
        x: LOGICAL_WIDTH / 2,
        y: LOGICAL_HEIGHT / 2,
        active: false,
      },
      fps: 60,
      fpsAccumTime: 0,
      fpsFrames: 0,
      lastTimestamp: 0,
    };
  }

  let state = createInitialState();

  function spawnSparks(angle, radius, color, count) {
    if (!state.sparks) state.sparks = [];
    const cx = LOGICAL_WIDTH / 2;
    const cy = LOGICAL_HEIGHT / 2;
    const sx = cx + Math.cos(angle) * radius;
    const sy = cy + Math.sin(angle) * radius;
    for (let i = 0; i < count; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const speed = 38 + Math.random() * 78;
      state.sparks.push({
        x: sx,
        y: sy,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 18,
        color,
        life: 0,
        duration: 0.35 + Math.random() * 0.25,
        size: 1.8 + Math.random() * 1.6,
      });
    }
    if (state.sparks.length > 90) {
      state.sparks.splice(0, state.sparks.length - 90);
    }
  }

  function formatTimer(seconds) {
    const total = Math.max(0, Math.floor(seconds));
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = LOGICAL_WIDTH * dpr;
    canvas.height = LOGICAL_HEIGHT * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function updateHud() {
    const separated = Math.floor(state.separatedOre);
    const remaining = Math.max(0, state.totalOre - separated);
    const eff = Math.round(state.efficiency);

    ui.levelLabel.textContent = `Level ${currentLevel.number} · ${currentLevel.name}`;
    ui.score.textContent = Math.floor(state.score).toString();
    ui.timer.textContent = formatTimer(state.playTime);
    ui.level.textContent = currentLevel.number.toString();
    ui.separated.textContent = separated.toString();
    ui.remaining.textContent = remaining.toString();

    ui.chute.textContent = state.chuteStatus;
    ui.chute.classList.toggle("status-clear", state.chuteStatus === "Clear");
    ui.chute.classList.toggle("status-busy", state.chuteStatus !== "Clear");

    if (ui.throughput) {
      ui.throughput.textContent = `${(state.supplyRate || 0).toFixed(1)}/s`;
    }

    ui.efficiency.textContent = `${eff}%`;
    ui.efficiencyFill.style.width = `${eff}%`;

    ui.pauseBtn.textContent = state.paused ? "Resume" : "Pause";
    ui.statusBadge.textContent = state.paused
      ? "Paused · Press Space or Resume to continue"
      : "A/D or Arrows or Drag drum to spin · Space: Pause · R: Reset";
  }

  function hideAllOverlays() {
    ui.mainMenu.classList.add("hidden");
    ui.levelPanel.classList.add("hidden");
    ui.instructionsPanel.classList.add("hidden");
    ui.settingsPanel.classList.add("hidden");
    ui.pausedPanel.classList.add("hidden");
    ui.levelCompletePanel.classList.add("hidden");
    ui.gameOverPanel.classList.add("hidden");
    ui.exitPanel.classList.add("hidden");
  }

  function setGameState(nextState, payload) {
    hideAllOverlays();

    if (nextState === GAME_STATES.RESTART) {
      state = createInitialState();
      state.screen = GAME_STATES.PLAYING;
      state.paused = false;
      state.rpm = currentLevel.rpm || settings.baseRpm;
      ui.hudBar.classList.remove("hidden");
      ui.statusBadge.classList.remove("hidden");
      updateHud();
      return;
    }

    if (nextState === GAME_STATES.LEVEL_SELECT) {
      state.screen = GAME_STATES.LEVEL_SELECT;
      state.paused = false;
      ui.hudBar.classList.add("hidden");
      ui.statusBadge.classList.add("hidden");
      ui.levelPanel.classList.remove("hidden");
      updateHud();
      return;
    }

    if (nextState === GAME_STATES.MENU) {
      state.screen = GAME_STATES.MENU;
      state.paused = false;
      ui.hudBar.classList.add("hidden");
      ui.statusBadge.classList.add("hidden");
      ui.mainMenu.classList.remove("hidden");
      updateHud();
      return;
    }

    if (nextState === GAME_STATES.PLAYING) {
      if (payload && payload.level) {
        currentLevel = payload.level;
        state = createInitialState();
        state.rpm = currentLevel.rpm || settings.baseRpm;
      }
      state.screen = GAME_STATES.PLAYING;
      state.paused = false;
      ui.hudBar.classList.remove("hidden");
      ui.statusBadge.classList.remove("hidden");
      updateHud();
      return;
    }

    if (nextState === GAME_STATES.PAUSED) {
      state.screen = GAME_STATES.PAUSED;
      state.paused = true;
      ui.hudBar.classList.remove("hidden");
      ui.statusBadge.classList.remove("hidden");
      ui.pausedPanel.classList.remove("hidden");
      updateHud();
      return;
    }

    if (nextState === GAME_STATES.LEVEL_COMPLETE) {
      state.screen = GAME_STATES.LEVEL_COMPLETE;
      state.paused = true;
      ui.hudBar.classList.remove("hidden");
      ui.statusBadge.classList.add("hidden");

      const separated = Math.floor(state.separatedOre);
      const penalties = state.penalties || 0;
      const attempts = Math.max(1, separated + penalties);
      const accuracy = Math.round((separated / attempts) * 100);

      // Bonus scoring breakdown: accuracy, remaining time, throughput balance, obstacle avoidance
      const parTime = 90 + (currentLevel.number - 1) * 15;
      const timeBonus = Math.max(0, Math.round((parTime - state.playTime) * 4));
      const imbalance = state.chutes
        ? Math.abs(state.chutes.A.count - state.chutes.B.count)
        : 0;
      const balanceBonus = Math.max(0, Math.round((20 - imbalance) * 10));
      const avoidanceBonus = penalties === 0 ? 250 : Math.max(0, 150 - penalties * 25);
      const accuracyBonus = Math.round(accuracy * 3);
      const finalScore = Math.floor(state.score) + timeBonus + balanceBonus + avoidanceBonus + accuracyBonus;

      let rating = "C";
      let medal = "Bronze";
      let stars = "★☆☆";
      if (accuracy >= 92 && state.efficiency >= 82) {
        rating = "S";
        medal = "Gold";
        stars = "★★★";
      } else if (accuracy >= 82 && state.efficiency >= 68) {
        rating = "A";
        medal = "Silver";
        stars = "★★☆";
      } else if (accuracy >= 68) {
        rating = "B";
        medal = "Bronze";
        stars = "★★☆";
      }

      ui.completeSummary.textContent = `Time +${timeBonus} · Balance +${balanceBonus} · Avoid +${avoidanceBonus} · Eff ${Math.round(state.efficiency)}%`;
      if (ui.resStars) ui.resStars.textContent = stars;
      if (ui.resScore) ui.resScore.textContent = finalScore.toString();
      if (ui.resAccuracy) ui.resAccuracy.textContent = `${accuracy}%`;
      if (ui.resRating) ui.resRating.textContent = `${medal} · ${rating}`;

      const hasNext = currentLevel.number < LEVELS.length;
      ui.nextLevelBtn.classList.toggle("hidden", !hasNext);
      ui.levelCompletePanel.classList.remove("hidden");
      AudioEngine.playLevelComplete();
      updateHud();
      return;
    }

    if (nextState === GAME_STATES.GAME_OVER) {
      state.screen = GAME_STATES.GAME_OVER;
      state.paused = true;
      ui.hudBar.classList.remove("hidden");
      ui.statusBadge.classList.add("hidden");
      ui.gameOverSummary.textContent = `Final score: ${Math.floor(state.score)} · Separated ${Math.floor(state.separatedOre)} / ${state.totalOre} ore.`;
      ui.gameOverPanel.classList.remove("hidden");
      updateHud();
    }
  }

  function showMenu() {
    setGameState(GAME_STATES.MENU);
  }

  function startGame(level) {
    setGameState(GAME_STATES.PLAYING, level ? { level } : undefined);
  }

  function togglePause() {
    if (state.screen === GAME_STATES.PLAYING) {
      setGameState(GAME_STATES.PAUSED);
    } else if (state.screen === GAME_STATES.PAUSED) {
      setGameState(GAME_STATES.PLAYING);
    }
  }

  function resetGame() {
    if (
      state.screen === GAME_STATES.PLAYING ||
      state.screen === GAME_STATES.PAUSED ||
      state.screen === GAME_STATES.LEVEL_COMPLETE ||
      state.screen === GAME_STATES.GAME_OVER
    ) {
      setGameState(GAME_STATES.RESTART);
    }
  }

  function update(dt) {
    if (state.screen === GAME_STATES.PLAYING && state.paused) return;
    if (
      state.screen === GAME_STATES.PAUSED ||
      state.screen === GAME_STATES.LEVEL_COMPLETE ||
      state.screen === GAME_STATES.GAME_OVER
    ) {
      return;
    }

    state.elapsed += dt;

    if (state.screen === GAME_STATES.PLAYING) {
      // Player-controlled smooth rotation with acceleration, inertia & speed limits
      if (input.rotateRight && !input.rotateLeft) {
        state.rpm += DRUM_ACCEL_RPM * dt;
      } else if (input.rotateLeft && !input.rotateRight) {
        state.rpm -= DRUM_ACCEL_RPM * dt;
      } else if (!input.dragging) {
        // Gently settle toward the level's idle base spin when no key is held
        const targetRpm = currentLevel.rpm || settings.baseRpm;
        state.rpm += (targetRpm - state.rpm) * Math.min(1, DRUM_DAMPING * dt);
      }
      state.rpm = Math.max(-MAX_RPM, Math.min(MAX_RPM, state.rpm));
    }

    const angularVelocity = (state.rpm * Math.PI * 2) / 60;
    state.rotorAngle += angularVelocity * dt;
    if (state.screen === GAME_STATES.PLAYING || state.screen === "playing") {
      state.playTime += dt;
      const remaining = Math.max(0, state.totalOre - state.separatedOre);
      if (remaining > 0) {
        const rate = Math.max(0.5, Math.abs(state.rpm) / 12);
        const deltaOre = Math.min(remaining, rate * dt);
        state.separatedOre += deltaOre;
        state.score += deltaOre * 10;
        state.chuteStatus = remaining < state.totalOre * 0.2 ? "Active" : "Clear";
      } else {
        state.chuteStatus = "Clear";
        setGameState(GAME_STATES.LEVEL_COMPLETE);
      }
      state.efficiency = Math.max(
        55,
        Math.min(100, 78 + (Math.abs(state.rpm) / MAX_RPM) * 22 + Math.sin(state.elapsed * 0.6) * 4)
      );
    }

    // Silo supply mechanism: controlled continuous release with anti-accumulation throttling
    if (state.screen === GAME_STATES.PLAYING) {
      const remainingToFeed = Math.max(0, state.totalOre - state.separatedOre);
      const loadRatio = state.grains.length / MAX_ACTIVE_ORE;

      if (remainingToFeed <= 0 || state.grains.length >= MAX_ACTIVE_ORE) {
        state.supplyRate = 0;
        if (state.grains.length >= MAX_ACTIVE_ORE) {
          state.chuteStatus = "Full";
        }
      } else {
        // Adaptive supply rate based on level speed, gently throttled as drum fills
        const baseRate = 1.6 + (currentLevel.number - 1) * 0.9;
        const throttle = Math.max(0.35, 1 - loadRatio * 0.65);
        state.supplyRate = baseRate * throttle;
        const spawnInterval = 1 / state.supplyRate;

        state.spawnTimer += dt;
        if (state.spawnTimer >= spawnInterval) {
          state.spawnTimer -= spawnInterval;
          state.grains.push(spawnOreParticle(state.nextEntryIndex));
          state.nextEntryIndex = (state.nextEntryIndex + 1) % SILO_ENTRY_ANGLES.length;
          // On Level 2+, occasionally release a paired ore from the opposite intake
          if (
            currentLevel.number >= 2 &&
            state.grains.length < MAX_ACTIVE_ORE - 1 &&
            Math.random() < 0.28
          ) {
            state.grains.push(spawnOreParticle(state.nextEntryIndex + 2));
          }
        }
      }
    } else {
      state.supplyRate = 0;
    }

    // Update clogged auger hoppers (disabled during Level 1 initial tutorial section)
    const inTutorialSafePhase =
      currentLevel.number === 1 && state.separatedOre < state.totalOre * 0.6;
    if (state.augerHoppers) {
      for (const hopper of state.augerHoppers) {
        if (inTutorialSafePhase) {
          hopper.active = false;
          hopper.spin += dt * 0.8;
        } else {
          const phase = ((state.elapsed + hopper.cycleOffset) % hopper.cyclePeriod) / hopper.cyclePeriod;
          const activeThreshold = 1 - (hopper.duty || 0.45);
          hopper.active = phase > activeThreshold;
          hopper.spin += dt * (hopper.active ? 10.5 : 1.6);
          if (hopper.moveSpeed) {
            hopper.angle += hopper.moveSpeed * dt;
          }
        }
      }
    }

    const activeGrains = [];
    for (const grain of state.grains) {
      grain.life += dt;
      const ore = grain.type || ORE_TYPES[1];
      const densityFactor = ore.density;

      // Angular physics driven by drum rotation and ore density
      grain.angle += (angularVelocity * 0.42 * densityFactor + grain.angularSpeed) * dt;
      grain.rotation += dt * (1.2 + densityFactor);

      // Collision check against active clogged auger hoppers
      let hitHopper = false;
      if (state.screen === GAME_STATES.PLAYING && state.augerHoppers) {
        for (const hopper of state.augerHoppers) {
          if (!hopper.active) continue;
          const radialDist = Math.abs(grain.radius - hopper.radius);
          if (radialDist < 16) {
            let angleDiff = Math.abs(
              ((grain.angle - hopper.angle + Math.PI * 3) % (Math.PI * 2)) - Math.PI
            );
            if (angleDiff < hopper.arcWidth * 0.5) {
              // Bounce ore away and apply clogged hopper penalty
              grain.radius = Math.max(106, grain.radius - 18);
              grain.angularSpeed = -grain.angularSpeed * 0.9;
              grain.angle += grain.angularSpeed > 0 ? 0.14 : -0.14;
              state.efficiency = Math.max(0, state.efficiency - 3.5);
              state.score = Math.max(0, state.score - 10);
              state.penalties = (state.penalties || 0) + 1;
              state.penaltyFlash = 0.35;
              state.chuteStatus = "Clogged";
              if (state.efficiency <= 30) {
                setGameState(GAME_STATES.GAME_OVER);
                return;
              }
              state.effects.push({
                angle: grain.angle,
                radius: grain.radius,
                color: "#e05a47",
                life: 0,
                duration: 0.4,
              });
              spawnSparks(grain.angle, grain.radius, "#ff9f8f", 7);
              AudioEngine.playHopperAlarm();
              hitHopper = true;
              break;
            }
          }
        }
      }
      if (hitHopper) {
        activeGrains.push(grain);
        continue;
      }

      // Radial centrifugal drift toward the ore's target collector ring
      const diff = grain.targetRadius - grain.radius;
      if (Math.abs(diff) > 1.5) {
        const pull = 1.6 + (Math.abs(state.rpm) / MAX_RPM) * 2.8;
        grain.radius += diff * Math.min(1, pull * dt);
        activeGrains.push(grain);
        continue;
      }

      grain.radius = grain.targetRadius;

      // During gameplay, check alignment with the rotating collector gate arcs
      if (state.screen === GAME_STATES.PLAYING && grain.life > 0.6) {
        const gateCount = 3;
        const gateArc = Math.PI * 0.44;
        const gateOffset = ore.id === "heavy" ? -0.12 : ore.id === "grain" ? 0.16 : -0.2;
        const baseRot = state.rotorAngle * gateOffset;

        let aligned = false;
        const normAngle = ((grain.angle - baseRot) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        for (let s = 0; s < gateCount; s += 1) {
          const start = (Math.PI * 2 * s) / gateCount;
          if (normAngle >= start && normAngle <= start + gateArc) {
            aligned = true;
            break;
          }
        }

        if (aligned) {
          // Successful ore-to-collector separation routed to competing Chute A (left) or Chute B (right)
          if (state.separatedOre < state.totalOre) {
            const targetKey = Math.cos(grain.angle) < 0 ? "A" : "B";
            const otherKey = targetKey === "A" ? "B" : "A";
            const laneMatched = !grain.lane || grain.lane === targetKey;
            const chuteObj =
              state.chutes && state.chutes[targetKey].count < state.chutes[targetKey].capacity
                ? state.chutes[targetKey]
                : state.chutes
                ? state.chutes[otherKey]
                : null;
            if (chuteObj && chuteObj.count < chuteObj.capacity) {
              chuteObj.count += 1;
              chuteObj.recent += 1;
            }
            state.separatedOre = Math.min(state.totalOre, state.separatedOre + 1);
            state.score += ore.points + (laneMatched ? 5 : 0);
            state.efficiency = Math.max(
              0,
              Math.min(100, state.efficiency + (laneMatched ? 1.5 : -0.5))
            );
            if (state.ringCounts && state.ringCounts[ore.id] !== undefined) {
              state.ringCounts[ore.id] += 1;
            }
          }
          state.effects.push({
            angle: grain.angle,
            radius: grain.radius,
            color: ore.stroke,
            life: 0,
            duration: 0.45,
          });
          spawnSparks(grain.angle, grain.radius, ore.stroke, 6);
          AudioEngine.playSeparate(ore.id);
          // Do not keep collected particle
          continue;
        } else if (grain.life > (currentLevel.number >= 2 ? 2.4 : 3.2)) {
          // Incorrect placement penalty: tighter reaction window on Level 2+
          grain.radius -= 12;
          grain.angularSpeed = -grain.angularSpeed * 0.8;
          grain.life = 1.0;
          state.efficiency = Math.max(0, state.efficiency - 2.0);
          state.score = Math.max(0, state.score - 5);
          state.penalties = (state.penalties || 0) + 1;
          state.penaltyFlash = 0.25;
          AudioEngine.playCollision();
        }
      }

      activeGrains.push(grain);
    }
    state.grains = activeGrains;

    // Update per-chute throughput sample every second & enforce Level 2+ balance check
    state.chuteSampleTimer = (state.chuteSampleTimer || 0) + dt;
    if (state.chuteSampleTimer >= 1.0 && state.chutes) {
      state.chutes.A.throughput = state.chutes.A.recent / state.chuteSampleTimer;
      state.chutes.B.throughput = state.chutes.B.recent / state.chuteSampleTimer;
      state.chutes.A.recent = 0;
      state.chutes.B.recent = 0;
      state.chuteSampleTimer = 0;

      if (currentLevel.number >= 2 && state.screen === GAME_STATES.PLAYING) {
        const imbalance = Math.abs(state.chutes.A.count - state.chutes.B.count);
        if (imbalance > 12) {
          state.efficiency = Math.max(0, state.efficiency - 1.5);
          state.chuteStatus = "Unbalanced";
        }
      }
    }

    // Update collection burst effects and penalty flash
    if (state.penaltyFlash > 0) {
      state.penaltyFlash = Math.max(0, state.penaltyFlash - dt);
    }
    if (state.effects) {
      state.effects = state.effects.filter((fx) => {
        fx.life += dt;
        return fx.life < fx.duration;
      });
    }
    if (state.sparks) {
      state.sparks = state.sparks.filter((sp) => {
        sp.life += dt;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vy += 120 * dt; // Gravity
        return sp.life < sp.duration;
      });
    }
  }

  function drawAtmosphere() {
    // Warm industrial dusk sky
    const sky = ctx.createLinearGradient(0, 0, 0, LOGICAL_HEIGHT);
    sky.addColorStop(0, "#1d1a18");
    sky.addColorStop(0.45, "#2b231c");
    sky.addColorStop(0.8, "#3a2a1d");
    sky.addColorStop(1, "#1e1610");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // Subtle warm horizon glow behind the elevator
    const glow = ctx.createRadialGradient(
      LOGICAL_WIDTH * 0.5,
      LOGICAL_HEIGHT * 0.52,
      40,
      LOGICAL_WIDTH * 0.5,
      LOGICAL_HEIGHT * 0.52,
      480
    );
    glow.addColorStop(0, "rgba(217, 155, 56, 0.16)");
    glow.addColorStop(0.6, "rgba(181, 118, 42, 0.06)");
    glow.addColorStop(1, "rgba(24, 18, 12, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // Distant factory skyline silhouettes
    ctx.fillStyle = "rgba(20, 16, 13, 0.65)";
    const buildings = [
      [0, 320, 85, 220],
      [75, 285, 65, 255],
      [130, 340, 100, 200],
      [720, 305, 70, 235],
      [785, 265, 85, 275],
      [865, 315, 95, 225],
    ];
    for (const [x, y, w, h] of buildings) {
      ctx.fillRect(x, y, w, h);
    }

    // Drifting steam plumes from background stacks
    const t = state.elapsed;
    ctx.fillStyle = "rgba(220, 200, 175, 0.05)";
    for (let i = 0; i < 6; i += 1) {
      const drift = (t * 14 + i * 28) % 160;
      const sx = 98 + drift * 0.45 + Math.sin(t * 0.6 + i) * 6;
      const sy = 278 - drift * 0.55;
      const sr = 14 + drift * 0.18;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawGear(cx, cy, outerR, teeth, angle, color) {
    const innerR = outerR - 8;
    const holeR = outerR * 0.42;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < teeth; i += 1) {
      const a0 = (Math.PI * 2 * i) / teeth;
      const a1 = a0 + Math.PI / teeth * 0.45;
      const a2 = a0 + Math.PI / teeth * 0.95;
      const a3 = a0 + (Math.PI * 2) / teeth;
      if (i === 0) {
        ctx.moveTo(Math.cos(a0) * innerR, Math.sin(a0) * innerR);
      } else {
        ctx.lineTo(Math.cos(a0) * innerR, Math.sin(a0) * innerR);
      }
      ctx.lineTo(Math.cos(a1) * outerR, Math.sin(a1) * outerR);
      ctx.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
      ctx.lineTo(Math.cos(a3) * innerR, Math.sin(a3) * innerR);
    }
    ctx.closePath();
    ctx.moveTo(holeR, 0);
    ctx.arc(0, 0, holeR, 0, Math.PI * 2, true);
    ctx.fill("evenodd");
    ctx.restore();
  }

  function drawMechanicalBackdrop() {
    const t = state.elapsed;

    // Background rotating industrial gears
    drawGear(255, 225, 58, 12, t * 0.25, "rgba(62, 50, 38, 0.7)");
    drawGear(325, 178, 36, 9, -t * 0.4 + 0.3, "rgba(56, 44, 34, 0.75)");
    drawGear(700, 210, 66, 14, -t * 0.22, "rgba(62, 50, 38, 0.7)");
    drawGear(632, 266, 38, 10, t * 0.38, "rgba(56, 44, 34, 0.75)");

    // Structural vertical steel beams & cross-bracing
    ctx.strokeStyle = "rgba(88, 72, 54, 0.55)";
    ctx.lineWidth = 4;
    const pillars = [190, 315, 645, 770];
    for (const px of pillars) {
      ctx.beginPath();
      ctx.moveTo(px, 80);
      ctx.lineTo(px, 500);
      ctx.stroke();
    }

    // Overhead gantry beam
    ctx.fillStyle = "#2f261e";
    ctx.fillRect(150, 74, 660, 12);
    ctx.strokeStyle = "#5c4935";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(150, 74, 660, 12);

    // X-bracing
    ctx.strokeStyle = "rgba(92, 73, 53, 0.38)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(190, 90);
    ctx.lineTo(315, 210);
    ctx.moveTo(315, 90);
    ctx.lineTo(190, 210);
    ctx.moveTo(645, 90);
    ctx.lineTo(770, 210);
    ctx.moveTo(770, 90);
    ctx.lineTo(645, 210);
    ctx.stroke();
  }

  function drawSilo(x, y, width, height, fillRatio) {
    // Cylindrical shaded body
    const bodyGrad = ctx.createLinearGradient(x, 0, x + width, 0);
    bodyGrad.addColorStop(0, "#3d352d");
    bodyGrad.addColorStop(0.28, "#726456");
    bodyGrad.addColorStop(0.55, "#877766");
    bodyGrad.addColorStop(0.85, "#4a4037");
    bodyGrad.addColorStop(1, "#2f2822");

    ctx.fillStyle = bodyGrad;
    ctx.fillRect(x, y, width, height);

    // Conical cap
    ctx.beginPath();
    ctx.moveTo(x - 4, y);
    ctx.lineTo(x + width / 2, y - 22);
    ctx.lineTo(x + width + 4, y);
    ctx.closePath();
    ctx.fillStyle = "#5a4a3a";
    ctx.fill();
    ctx.strokeStyle = "#2b221a";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Conical bottom hopper
    ctx.beginPath();
    ctx.moveTo(x, y + height);
    ctx.lineTo(x + width, y + height);
    ctx.lineTo(x + width * 0.68, y + height + 26);
    ctx.lineTo(x + width * 0.32, y + height + 26);
    ctx.closePath();
    ctx.fillStyle = "#3c3229";
    ctx.fill();
    ctx.stroke();

    // Horizontal steel reinforcement bands
    ctx.strokeStyle = "rgba(38, 30, 24, 0.7)";
    ctx.lineWidth = 2;
    for (let by = y + 26; by < y + height; by += 28) {
      ctx.beginPath();
      ctx.moveTo(x, by);
      ctx.lineTo(x + width, by);
      ctx.stroke();
    }

    // Grain level sight-glass window
    const gw = 10;
    const gh = Math.max(24, height - 34);
    const gx = x + width / 2 - gw / 2;
    const gy = y + 17;
    ctx.fillStyle = "#1c1611";
    ctx.fillRect(gx, gy, gw, gh);
    const grainH = gh * fillRatio;
    ctx.fillStyle = "#d99b38";
    ctx.fillRect(gx + 1, gy + gh - grainH, gw - 2, grainH);
    ctx.strokeStyle = "#b5a48a";
    ctx.lineWidth = 1;
    ctx.strokeRect(gx, gy, gw, gh);

    // Outer outline
    ctx.strokeStyle = "#241d17";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, width, height);
  }

  function drawPlatform(x, y, width, hasRailing = true) {
    // Support deck I-beam
    ctx.fillStyle = "#3b322a";
    ctx.fillRect(x, y, width, 10);
    ctx.fillStyle = "#5c4d3f";
    ctx.fillRect(x, y, width, 3);
    ctx.strokeStyle = "#1d1712";
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, width, 10);

    // Steel grating ticks
    ctx.strokeStyle = "rgba(24, 18, 13, 0.45)";
    for (let tx = x + 12; tx < x + width; tx += 14) {
      ctx.beginPath();
      ctx.moveTo(tx, y + 3);
      ctx.lineTo(tx, y + 10);
      ctx.stroke();
    }

    if (hasRailing) {
      ctx.strokeStyle = "#8a755c";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, y - 16);
      ctx.lineTo(x + width, y - 16);
      ctx.moveTo(x, y - 8);
      ctx.lineTo(x + width, y - 8);
      for (let rx = x; rx <= x + width; rx += 28) {
        ctx.moveTo(rx, y);
        ctx.lineTo(rx, y - 16);
      }
      ctx.stroke();
    }
  }

  function drawTerracedStructures() {
    // Left upper headhouse & silo bank
    drawSilo(38, 128, 56, 152, 0.78);
    drawSilo(102, 112, 62, 168, 0.62);
    drawSilo(170, 142, 48, 138, 0.85);

    // Right mid-upper silo bank
    drawSilo(748, 122, 54, 158, 0.68);
    drawSilo(808, 106, 62, 174, 0.82);
    drawSilo(876, 138, 52, 142, 0.54);

    // Terraced concrete foundations (3 stepped levels)
    const terraces = [
      // Left upper concrete ledge
      [0, 306, 250, 234, "#352c24", "#4f4236"],
      // Right upper concrete ledge
      [710, 306, 250, 234, "#352c24", "#4f4236"],
      // Mid central centrifuge terrace
      [190, 384, 580, 156, "#2c241d", "#45392e"],
      // Lower receiving bay floor
      [0, 468, 960, 72, "#241d17", "#3d3126"],
    ];
    for (const [x, y, w, h, fill, top] of terraces) {
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = top;
      ctx.fillRect(x, y, w, 6);
      ctx.strokeStyle = "#1a140f";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, w, h);
    }

    // Metal platforms / catwalks bridging the terraces
    drawPlatform(22, 300, 210, true);
    drawPlatform(728, 300, 210, true);
    drawPlatform(224, 378, 512, true);
    drawPlatform(20, 462, 190, true);
    drawPlatform(750, 462, 190, true);

    // Level 2+ expanded terraced grain elevator: additional silos & split lanes
    if (currentLevel.number >= 2) {
      // Auxiliary mid-level silos
      drawSilo(226, 200, 38, 96, 0.72);
      drawSilo(696, 200, 38, 96, 0.66);

      // Split lane diverter steel chutes feeding the lower terrace
      ctx.save();
      ctx.strokeStyle = "#8a755c";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(220, 390);
      ctx.lineTo(135, 462);
      ctx.moveTo(740, 390);
      ctx.lineTo(825, 462);
      ctx.stroke();

      // Secondary auxiliary pre-separator drums on left and right terraces
      const auxPositions = [
        [215, 315],
        [745, 315],
      ];
      auxPositions.forEach(([ax, ay], i) => {
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(state.rotorAngle * (i === 0 ? -0.75 : 0.75));
        ctx.fillStyle = "#342a20";
        ctx.strokeStyle = "#d99b38";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = "#b58b4e";
        ctx.lineWidth = 2;
        for (let b = 0; b < 4; b += 1) {
          const a = (Math.PI * b) / 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * -18, Math.sin(a) * -18);
          ctx.lineTo(Math.cos(a) * 18, Math.sin(a) * 18);
          ctx.stroke();
        }
        ctx.restore();
      });
      ctx.restore();
    }
  }

  function drawGrainPipe(x1, y1, x2, y2, width) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);

    ctx.save();
    ctx.translate(x1, y1);
    ctx.rotate(angle);

    // Pipe body
    const pipeGrad = ctx.createLinearGradient(0, -width / 2, 0, width / 2);
    pipeGrad.addColorStop(0, "#4c4034");
    pipeGrad.addColorStop(0.45, "#877560");
    pipeGrad.addColorStop(1, "#332a22");
    ctx.fillStyle = pipeGrad;
    ctx.fillRect(0, -width / 2, len, width);

    ctx.strokeStyle = "#221b15";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(0, -width / 2, len, width);

    // Animated grain flow dashes inside a center sight-strip
    if (!state.paused || state.elapsed >= 0) {
      const flowOffset = (state.elapsed * 46) % 24;
      ctx.strokeStyle = "rgba(240, 201, 119, 0.72)";
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 17]);
      ctx.lineDashOffset = -flowOffset;
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(len - 8, 0);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Flanges
    ctx.fillStyle = "#5c4b3a";
    for (let fx = 0; fx <= len; fx += Math.max(46, len / 2)) {
      ctx.fillRect(fx - 3, -width / 2 - 3, 6, width + 6);
    }

    ctx.restore();
  }

  function drawConveyor(x1, y1, x2, y2, speedDir = 1) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);

    ctx.save();
    ctx.translate(x1, y1);
    ctx.rotate(angle);

    // Steel truss frame
    ctx.fillStyle = "#2b241e";
    ctx.fillRect(0, -6, len, 12);
    ctx.strokeStyle = "#6c5944";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(0, -6, len, 12);

    // Animated moving belt slats
    const offset = ((state.elapsed * 38 * speedDir) % 16 + 16) % 16;
    ctx.strokeStyle = "#4b4036";
    ctx.lineWidth = 2;
    for (let bx = offset; bx < len - 4; bx += 16) {
      ctx.beginPath();
      ctx.moveTo(bx, -5);
      ctx.lineTo(bx, 5);
      ctx.stroke();
    }

    // Moving golden grain mounds on top of belt
    ctx.fillStyle = "#e0a542";
    const gOffset = ((state.elapsed * 38 * speedDir) % 34 + 34) % 34;
    for (let gx = gOffset; gx < len - 8; gx += 34) {
      ctx.beginPath();
      ctx.arc(gx, -7, 4, Math.PI, 0);
      ctx.fill();
    }

    // End rollers
    ctx.fillStyle = "#b5a48a";
    ctx.beginPath();
    ctx.arc(0, 0, 6, 0, Math.PI * 2);
    ctx.arc(len, 0, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawPipingAndConveyors() {
    // Grain discharge pipes from silos toward the centrifuge
    drawGrainPipe(133, 286, 360, 210, 14);
    drawGrainPipe(839, 286, 600, 210, 14);
    drawGrainPipe(194, 286, 345, 250, 10);
    drawGrainPipe(775, 286, 615, 250, 10);

    // Conveyor belts connecting lower bays and mid terrace
    drawConveyor(85, 456, 315, 368, 1);
    drawConveyor(875, 456, 645, 368, -1);
    drawConveyor(290, 492, 670, 492, 1);
  }

  function drawDustMotes() {
    if (!settings.particles) return;
    const t = state.elapsed;
    ctx.fillStyle = "rgba(240, 201, 119, 0.25)";
    for (let i = 0; i < 18; i += 1) {
      const mx = ((i * 97 + t * (8 + (i % 5) * 2)) % LOGICAL_WIDTH);
      const my = 70 + ((i * 61 + Math.sin(t * 0.7 + i) * 18) % 410);
      ctx.beginPath();
      ctx.arc(mx, my, 1.4 + (i % 2) * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawBackground() {
    drawAtmosphere();
    drawMechanicalBackdrop();
    drawTerracedStructures();
    drawPipingAndConveyors();
  }

  function drawCentrifuge() {
    const cx = LOGICAL_WIDTH / 2;
    const cy = LOGICAL_HEIGHT / 2;
    const t = state.elapsed;

    // Split lane divider cue on Level 2+
    if (currentLevel.number >= 2) {
      ctx.save();
      ctx.strokeStyle = "rgba(217, 155, 56, 0.24)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 8]);
      ctx.beginPath();
      ctx.moveTo(cx, cy - 246);
      ctx.lineTo(cx, cy + 246);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = "600 10px 'Segoe UI', system-ui, sans-serif";
      ctx.fillStyle = "rgba(240, 201, 119, 0.55)";
      ctx.textAlign = "right";
      ctx.fillText("LANE A", cx - 10, cy + 242);
      ctx.textAlign = "left";
      ctx.fillText("LANE B", cx + 10, cy + 242);
      ctx.restore();
    }

    // 1. Outer collector rings (segmented density sorting zones)
    const collectorRings = [
      { id: "heavy", r: 214, width: 12, color: "rgba(201, 104, 67, 0.28)", accent: "#e07b55", label: "HEAVY" },
      { id: "grain", r: 174, width: 10, color: "rgba(224, 165, 66, 0.24)", accent: "#f0c977", label: "GRAIN" },
      { id: "fine", r: 134, width: 8, color: "rgba(159, 181, 169, 0.22)", accent: "#b8d0c3", label: "FINE" },
    ];

    // Level 2+ outer auxiliary stabilizing collector ring
    if (currentLevel.number >= 2) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, 236, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(217, 155, 56, 0.22)";
      ctx.lineWidth = 4;
      ctx.setLineDash([18, 12]);
      ctx.lineDashOffset = -state.rotorAngle * 24;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    collectorRings.forEach((ring, idx) => {
      // Base recessed track
      ctx.beginPath();
      ctx.arc(cx, cy, ring.r, 0, Math.PI * 2);
      ctx.strokeStyle =
        state.penaltyFlash > 0
          ? `rgba(210, 72, 60, ${0.45 * (state.penaltyFlash / 0.25)})`
          : "rgba(24, 18, 13, 0.72)";
      ctx.lineWidth = ring.width + 4;
      ctx.stroke();

      // Colored collector channel
      ctx.beginPath();
      ctx.arc(cx, cy, ring.r, 0, Math.PI * 2);
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = ring.width;
      ctx.stroke();

      // Segmented active arcs rotating slowly opposite to drum with subtle glow
      const segCount = 3;
      const segAngle = Math.PI * 0.44;
      const baseRot = (idx % 2 === 0 ? -1 : 1) * state.rotorAngle * (0.12 + idx * 0.04);
      ctx.save();
      ctx.strokeStyle = ring.accent;
      ctx.lineWidth = 2.6;
      ctx.shadowColor = ring.accent;
      ctx.shadowBlur = 8;
      for (let s = 0; s < segCount; s += 1) {
        const start = baseRot + (Math.PI * 2 * s) / segCount;
        ctx.beginPath();
        ctx.arc(cx, cy, ring.r, start, start + segAngle);
        ctx.stroke();
      }
      ctx.restore();

      // On-canvas ore requirement label & collected count at the top of each ring
      if (state.screen === GAME_STATES.PLAYING) {
        const count = (state.ringCounts && state.ringCounts[ring.id]) || 0;
        ctx.save();
        ctx.font = "600 10px 'Segoe UI', system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const labelText = `${ring.label} · ${count}`;
        const ly = cy - ring.r;
        ctx.fillStyle = "rgba(20, 15, 11, 0.85)";
        ctx.fillRect(cx - 32, ly - 8, 64, 16);
        ctx.strokeStyle = ring.accent;
        ctx.lineWidth = 1;
        ctx.strokeRect(cx - 32, ly - 8, 64, 16);
        ctx.fillStyle = ring.accent;
        ctx.fillText(labelText, cx, ly + 0.5);
        ctx.restore();
      }
    });

    // 2. Multiple ore entry points (4 flanged intake hoppers around the drum)
    const entryPoints = [
      { angle: -Math.PI * 0.78, dist: 214 }, // Upper-left main silo feed
      { angle: -Math.PI * 0.22, dist: 214 }, // Upper-right main silo feed
      { angle: Math.PI * 0.84, dist: 214 },  // Lower-left conveyor feed
      { angle: Math.PI * 0.16, dist: 214 },  // Lower-right conveyor feed
    ];

    entryPoints.forEach((entry, idx) => {
      const ex = cx + Math.cos(entry.angle) * entry.dist;
      const ey = cy + Math.sin(entry.angle) * entry.dist;
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(entry.angle + Math.PI);

      // Intake nozzle funnel
      ctx.fillStyle = "#4d3f31";
      ctx.strokeStyle = "#d99b38";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-12, -11);
      ctx.lineTo(14, -7);
      ctx.lineTo(14, 7);
      ctx.lineTo(-12, 11);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Animated ore feed pulse inside nozzle
      const pulse = (t * 2.2 + idx * 0.45) % 1;
      const px = -8 + pulse * 18;
      ctx.fillStyle = "#f0c977";
      ctx.beginPath();
      ctx.arc(px, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    });

    // 3. Central rotating density drum
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(state.rotorAngle);

    // Outer drum casing
    const drumR = 98;
    const drumGrad = ctx.createRadialGradient(-16, -16, 12, 0, 0, drumR);
    drumGrad.addColorStop(0, "#63513e");
    drumGrad.addColorStop(0.6, "#3a2e22");
    drumGrad.addColorStop(1, "#221a13");
    ctx.fillStyle = drumGrad;
    ctx.beginPath();
    ctx.arc(0, 0, drumR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#d99b38";
    ctx.lineWidth = 4;
    ctx.stroke();

    // Inner density baffle vanes & spoke chambers
    const spokeCount = 6;
    for (let i = 0; i < spokeCount; i += 1) {
      const angle = (Math.PI * 2 * i) / spokeCount;
      ctx.save();
      ctx.rotate(angle);

      // Curved density baffle
      ctx.strokeStyle = "#b58b4e";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(34, 0);
      ctx.quadraticCurveTo(64, 18, 92, 6);
      ctx.stroke();

      // Outer sorting arm extending to collector ring
      ctx.strokeStyle = "#7a582b";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(96, 0);
      ctx.lineTo(198, 0);
      ctx.stroke();

      // Collector pod scoop
      ctx.fillStyle = "#3a2d1f";
      ctx.strokeStyle = "#d99b38";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(198, 0, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    }

    // Center turbine hub
    const hubGrad = ctx.createRadialGradient(-8, -8, 4, 0, 0, 42);
    hubGrad.addColorStop(0, "#f0c977");
    hubGrad.addColorStop(0.55, "#b77c26");
    hubGrad.addColorStop(1, "#5c3c13");
    ctx.fillStyle = hubGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 38, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#2b1d0d";
    ctx.lineWidth = 3;
    ctx.stroke();

    // Rivet dots around drum rim
    ctx.fillStyle = "#e8c47a";
    for (let r = 0; r < 12; r += 1) {
      const ra = (Math.PI * 2 * r) / 12;
      ctx.beginPath();
      ctx.arc(Math.cos(ra) * (drumR - 8), Math.sin(ra) * (drumR - 8), 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // 4. Orbiting mixed ore particles sorted toward their target collector rings
    for (const grain of state.grains) {
      const ore = grain.type || ORE_TYPES[1];
      const gx = cx + Math.cos(grain.angle) * grain.radius;
      const gy = cy + Math.sin(grain.angle) * grain.radius;
      const s = ore.size;

      ctx.save();
      ctx.translate(gx, gy);
      ctx.rotate(grain.rotation);
      ctx.fillStyle = ore.color;
      ctx.strokeStyle = ore.stroke;
      ctx.lineWidth = 1.2;

      ctx.beginPath();
      if (ore.shape === "diamond") {
        ctx.moveTo(0, -s * 1.15);
        ctx.lineTo(s * 0.9, 0);
        ctx.lineTo(0, s * 1.15);
        ctx.lineTo(-s * 0.9, 0);
        ctx.closePath();
      } else if (ore.shape === "hex") {
        for (let i = 0; i < 6; i += 1) {
          const a = (Math.PI * 2 * i) / 6;
          const px = Math.cos(a) * s;
          const py = Math.sin(a) * s;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      } else {
        ctx.arc(0, 0, s, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 4.5. Animated clogged auger hopper obstacles
    if (state.augerHoppers) {
      for (const hopper of state.augerHoppers) {
        const hx = cx + Math.cos(hopper.angle) * hopper.radius;
        const hy = cy + Math.sin(hopper.angle) * hopper.radius;

        // Hazard zone arc when clogged
        if (hopper.active) {
          ctx.save();
          ctx.strokeStyle = "rgba(224, 90, 71, 0.55)";
          ctx.lineWidth = 14;
          ctx.beginPath();
          ctx.arc(
            cx,
            cy,
            hopper.radius,
            hopper.angle - hopper.arcWidth * 0.5,
            hopper.angle + hopper.arcWidth * 0.5
          );
          ctx.stroke();
          ctx.restore();
        }

        // Hopper housing & spinning auger blades
        ctx.save();
        ctx.translate(hx, hy);

        ctx.fillStyle = hopper.active ? "#4a1f1a" : "#2e261f";
        ctx.strokeStyle = hopper.active ? "#e05a47" : "#8a755c";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Rotating auger vanes
        ctx.rotate(hopper.spin);
        ctx.strokeStyle = hopper.active ? "#ff9f8f" : "#b5a48a";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(-8, 0);
        ctx.lineTo(8, 0);
        ctx.moveTo(0, -8);
        ctx.lineTo(0, 8);
        ctx.stroke();

        ctx.restore();
      }
    }

    // 5. Collection burst effects & mechanical sparks
    if (state.effects && state.effects.length > 0) {
      for (const fx of state.effects) {
        const progress = fx.life / fx.duration;
        const ex = cx + Math.cos(fx.angle) * fx.radius;
        const ey = cy + Math.sin(fx.angle) * fx.radius;
        ctx.save();
        ctx.globalAlpha = 1 - progress;
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ex, ey, 6 + progress * 16, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    if (state.sparks && state.sparks.length > 0) {
      for (const sp of state.sparks) {
        const alpha = Math.max(0, 1 - sp.life / sp.duration);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = sp.color;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sp.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  function drawOverlay() {
    if (state.pointer.active) {
      ctx.strokeStyle = "rgba(240, 201, 119, 0.45)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(state.pointer.x, state.pointer.y, 12, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Controlled Level 1 tutorial banner
    if (state.screen === GAME_STATES.PLAYING && currentLevel.number === 1) {
      let tip = "";
      if (state.separatedOre < 8) {
        tip = "Tutorial 1/3 · Rotate the drum with A/D, Arrow keys, or Drag";
      } else if (state.separatedOre < state.totalOre * 0.6) {
        tip = "Tutorial 2/3 · Match FINE (inner), GRAIN (mid), and HEAVY (outer) rings";
      } else {
        tip = "Tutorial 3/3 · Auger hoppers online! Watch for red clogged zones";
      }
      ctx.save();
      ctx.fillStyle = "rgba(24, 18, 13, 0.84)";
      ctx.strokeStyle = "rgba(240, 201, 119, 0.55)";
      ctx.lineWidth = 1.2;
      const bw = 460;
      const bx = (LOGICAL_WIDTH - bw) / 2;
      const by = 14;
      ctx.fillRect(bx, by, bw, 28);
      ctx.strokeRect(bx, by, bw, 28);
      ctx.fillStyle = "#f0c977";
      ctx.font = "600 12px 'Segoe UI', system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(tip, LOGICAL_WIDTH / 2, by + 14.5);
      ctx.restore();
    }

    // Competing output chute throughput & capacity gauges (Chute A left, Chute B right)
    if (state.screen === GAME_STATES.PLAYING && state.chutes) {
      const panels = [
        { x: 18, y: 404, data: state.chutes.A },
        { x: LOGICAL_WIDTH - 158, y: 404, data: state.chutes.B },
      ];
      for (const p of panels) {
        const ratio = Math.min(1, p.data.count / Math.max(1, p.data.capacity));
        const isFull = p.data.count >= p.data.capacity;
        ctx.save();
        ctx.fillStyle = "rgba(24, 18, 13, 0.86)";
        ctx.strokeStyle = isFull ? "#e05a47" : "rgba(217, 155, 56, 0.55)";
        ctx.lineWidth = 1.2;
        ctx.fillRect(p.x, p.y, 140, 52);
        ctx.strokeRect(p.x, p.y, 140, 52);

        ctx.fillStyle = isFull ? "#ff9f8f" : "#f0c977";
        ctx.font = "700 11px 'Segoe UI', system-ui, sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(isFull ? `${p.data.label} · FULL` : p.data.label, p.x + 8, p.y + 16);

        ctx.fillStyle = "#d9cdb8";
        ctx.font = "600 10px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText(`${p.data.count}/${p.data.capacity}`, p.x + 8, p.y + 32);
        ctx.textAlign = "right";
        ctx.fillText(`${p.data.throughput.toFixed(1)}/s`, p.x + 132, p.y + 32);

        // Capacity bar
        ctx.fillStyle = "#140f0b";
        ctx.fillRect(p.x + 8, p.y + 40, 124, 5);
        ctx.fillStyle = isFull ? "#e05a47" : "#d99b38";
        ctx.fillRect(p.x + 8, p.y + 40, 124 * ratio, 5);
        ctx.restore();
      }
    }

    if (state.paused) {
      ctx.fillStyle = "rgba(17, 13, 10, 0.55)";
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

      ctx.fillStyle = "#f0c977";
      ctx.font = "600 32px 'Segoe UI', system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("PAUSED", LOGICAL_WIDTH / 2, LOGICAL_HEIGHT / 2);
    }
  }

  function render() {
    drawBackground();
    drawCentrifuge();
    drawDustMotes();
    drawOverlay();
  }

  function gameLoop(timestamp) {
    if (state.lastTimestamp === 0) {
      state.lastTimestamp = timestamp;
    }

    const rawDt = (timestamp - state.lastTimestamp) / 1000;
    state.lastTimestamp = timestamp;
    const dt = Math.min(Math.max(rawDt, 0), MAX_DELTA_SECONDS);

    // FPS tracking
    state.fpsAccumTime += rawDt;
    state.fpsFrames += 1;
    if (state.fpsAccumTime >= 0.5) {
      state.fps = Math.round(state.fpsFrames / state.fpsAccumTime);
      state.fpsAccumTime = 0;
      state.fpsFrames = 0;
    }

    update(dt);
    render();
    updateHud();

    window.requestAnimationFrame(gameLoop);
  }

  function bindEvents() {
    ui.pauseBtn.addEventListener("click", togglePause);
    ui.resetBtn.addEventListener("click", resetGame);
    ui.menuBtn.addEventListener("click", showMenu);

    // Interactive instructions guide tabs
    const guideTopics = {
      rotation: {
        badge: "Controls & Alignment",
        title: "Drum Rotation",
        text: "Hold A/D or ArrowLeft/ArrowRight, drag on the canvas, or scroll the mouse wheel to spin the density drum smoothly up to ±90 RPM.",
        chips: [
          { label: "A / ← Anticlockwise", cls: "chip" },
          { label: "D / → Clockwise", cls: "chip" },
          { label: "Drag / Wheel", cls: "chip" },
        ],
      },
      density: {
        badge: "Ore Types",
        title: "Ore Density",
        text: "Mixed ores enter from the four silo intakes. Lighter ore orbits faster near the center; heavier ore drifts outward toward the outer rings.",
        chips: [
          { label: "● Fine Chaff (0.45)", cls: "chip chip-fine" },
          { label: "◆ Amber Grain (0.75)", cls: "chip chip-grain" },
          { label: "⬢ Dense Iron (1.00)", cls: "chip chip-heavy" },
        ],
      },
      rings: {
        badge: "Target Scoring",
        title: "Collector Rings",
        text: "Guide each ore into its color-matched rotating gate arc to earn points and raise efficiency. Unaligned ores bounce back with a penalty.",
        chips: [
          { label: "Inner: FINE (+10)", cls: "chip chip-fine" },
          { label: "Mid: GRAIN (+15)", cls: "chip chip-grain" },
          { label: "Outer: HEAVY (+25)", cls: "chip chip-heavy" },
        ],
      },
      hoppers: {
        badge: "Obstacles",
        title: "Clogged Auger Hoppers",
        text: "Red-highlighted hoppers activate periodically and block ore movement. Keep them clear during Level 1's safe tutorial, then avoid them once online.",
        chips: [
          { label: "Idle: Dark Brass (Safe)", cls: "chip" },
          { label: "Active: Red Glow (-10 pts)", cls: "chip chip-hazard" },
        ],
      },
    };

    const guideBadge = document.getElementById("guideBadge");
    const guideTitle = document.getElementById("guideTitle");
    const guideText = document.getElementById("guideText");
    const guideVisual = document.getElementById("guideVisual");
    const guideDemoBtn = document.getElementById("btnGuideDemo");

    document.querySelectorAll(".guide-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        const data = guideTopics[tab.dataset.topic];
        if (!data) return;
        document.querySelectorAll(".guide-tab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        guideBadge.textContent = data.badge;
        guideTitle.textContent = data.title;
        guideText.textContent = data.text;
        guideVisual.innerHTML = data.chips
          .map((c) => `<span class="${c.cls}">${c.label}</span>`)
          .join("");
      });
    });

    if (guideDemoBtn) {
      guideDemoBtn.addEventListener("click", () => startGame(LEVELS[0]));
    }

    ui.playBtn.addEventListener("click", () => startGame(currentLevel));
    ui.levelsBtn.addEventListener("click", () => setGameState(GAME_STATES.LEVEL_SELECT));
    ui.instructionsBtn.addEventListener("click", () => {
      hideAllOverlays();
      ui.instructionsPanel.classList.remove("hidden");
    });
    ui.settingsBtn.addEventListener("click", () => {
      hideAllOverlays();
      ui.settingsPanel.classList.remove("hidden");
    });
    ui.exitBtn.addEventListener("click", () => {
      hideAllOverlays();
      ui.exitPanel.classList.remove("hidden");
    });
    ui.returnMenuBtn.addEventListener("click", showMenu);

    ui.resumeGameBtn.addEventListener("click", () => setGameState(GAME_STATES.PLAYING));
    ui.pausedRestartBtn.addEventListener("click", () => setGameState(GAME_STATES.RESTART));
    ui.pausedMenuBtn.addEventListener("click", showMenu);

    ui.nextLevelBtn.addEventListener("click", () => {
      const next = LEVELS.find((lvl) => lvl.number === currentLevel.number + 1);
      if (next) startGame(next);
      else showMenu();
    });
    ui.completeRestartBtn.addEventListener("click", () => setGameState(GAME_STATES.RESTART));
    ui.completeMenuBtn.addEventListener("click", showMenu);

    ui.gameOverRestartBtn.addEventListener("click", () => setGameState(GAME_STATES.RESTART));
    ui.gameOverMenuBtn.addEventListener("click", showMenu);

    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", showMenu);
    });

    document.querySelectorAll(".level-tile").forEach((tile) => {
      tile.addEventListener("click", () => {
        startGame({
          number: Number(tile.dataset.level),
          name: tile.dataset.name,
          rpm: Number(tile.dataset.rpm),
        });
      });
    });

    ui.settingParticles.addEventListener("change", (event) => {
      settings.particles = event.target.checked;
    });

    ui.settingSpeed.addEventListener("input", (event) => {
      const value = Number(event.target.value);
      settings.baseRpm = value;
      currentLevel.rpm = value;
      state.rpm = value;
    });

    if (ui.settingMute) {
      ui.settingMute.addEventListener("change", (event) => {
        settings.muted = event.target.checked;
        AudioEngine.updateVolume();
      });
    }

    if (ui.settingVolume) {
      ui.settingVolume.addEventListener("input", (event) => {
        settings.volume = Number(event.target.value) / 100;
        AudioEngine.ensure();
        AudioEngine.updateVolume();
      });
    }

    window.addEventListener("resize", resizeCanvas);

    function getPointerCanvasPos(event) {
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((event.clientX - rect.left) / rect.width) * LOGICAL_WIDTH,
        y: ((event.clientY - rect.top) / rect.height) * LOGICAL_HEIGHT,
      };
    }

    function normalizeAngleDelta(delta) {
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      return delta;
    }

    window.addEventListener("keydown", (event) => {
      if (event.code === "Space") {
        if (state.screen === GAME_STATES.PLAYING || state.screen === GAME_STATES.PAUSED) {
          event.preventDefault();
          togglePause();
        }
      } else if (event.key === "r" || event.key === "R") {
        resetGame();
      } else if (event.code === "ArrowLeft" || event.key === "a" || event.key === "A") {
        input.rotateLeft = true;
      } else if (event.code === "ArrowRight" || event.key === "d" || event.key === "D") {
        input.rotateRight = true;
      }
    });

    window.addEventListener("keyup", (event) => {
      if (event.code === "ArrowLeft" || event.key === "a" || event.key === "A") {
        input.rotateLeft = false;
      } else if (event.code === "ArrowRight" || event.key === "d" || event.key === "D") {
        input.rotateRight = false;
      }
    });

    canvas.addEventListener("pointerdown", (event) => {
      if (state.screen !== GAME_STATES.PLAYING) return;
      const pos = getPointerCanvasPos(event);
      input.dragging = true;
      input.lastDragAngle = Math.atan2(pos.y - LOGICAL_HEIGHT / 2, pos.x - LOGICAL_WIDTH / 2);
      canvas.setPointerCapture(event.pointerId);
    });

    canvas.addEventListener("pointermove", (event) => {
      const pos = getPointerCanvasPos(event);
      state.pointer.x = pos.x;
      state.pointer.y = pos.y;
      state.pointer.active = true;

      if (input.dragging && state.screen === GAME_STATES.PLAYING) {
        const currentAngle = Math.atan2(pos.y - LOGICAL_HEIGHT / 2, pos.x - LOGICAL_WIDTH / 2);
        const delta = normalizeAngleDelta(currentAngle - input.lastDragAngle);
        state.rotorAngle += delta;
        // Convert drag motion into smooth angular velocity clamped to speed limits
        state.rpm = Math.max(-MAX_RPM, Math.min(MAX_RPM, delta * 360));
        input.lastDragAngle = currentAngle;
      }
    });

    canvas.addEventListener("pointerup", () => {
      input.dragging = false;
    });

    canvas.addEventListener("pointercancel", () => {
      input.dragging = false;
    });

    canvas.addEventListener("pointerleave", () => {
      state.pointer.active = false;
    });

    canvas.addEventListener(
      "wheel",
      (event) => {
        if (state.screen !== GAME_STATES.PLAYING) return;
        event.preventDefault();
        const impulse = event.deltaY > 0 ? 12 : -12;
        state.rpm = Math.max(-MAX_RPM, Math.min(MAX_RPM, state.rpm + impulse));
      },
      { passive: false }
    );
  }

  function init() {
    resizeCanvas();
    bindEvents();
    updateHud();
    window.requestAnimationFrame(gameLoop);
  }

  init();
})();
