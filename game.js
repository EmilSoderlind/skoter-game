(() => {
  "use strict";

  const canvas = document.querySelector("#game");
  const ctx = canvas.getContext("2d");
  const minimap = document.querySelector("#minimap");
  const mapCtx = minimap.getContext("2d");
  const speedValue = document.querySelector("#speed-value");
  const trackDistance = document.querySelector("#track-distance");
  const rideTime = document.querySelector("#ride-time");
  const locationName = document.querySelector("#location-name");
  const intro = document.querySelector("#intro");
  const startButton = document.querySelector("#start-button");
  const joystick = document.querySelector("#joystick");
  const joystickKnob = document.querySelector("#joystick-knob");

  const WORLD_SIZE = 5200;
  const TRACK_CHUNK_SIZE = 320;
  const SNOWMOBILE_LENGTH = 62;
  const TRACK_GAUGE = 19;
  const TRAIL_MATCH_DISTANCE = 30;
  const TRAIL_SIGN_SPACING = SNOWMOBILE_LENGTH * 5;
  const RECENT_TRACK_EXCLUSION = 90;
  const keys = new Set();
  const tracks = [];
  const trackChunks = new Map();
  const trailSigns = [];
  const snowDust = [];
  const mapTrail = document.createElement("canvas");
  const mapTrailCtx = mapTrail.getContext("2d");
  let running = false;
  let lastFrame = performance.now();
  let elapsed = 0;
  let distance = 0;
  let trackAccumulator = 0;
  let retracedDistance = 0;
  let nextTrailSignDistance = TRAIL_SIGN_SPACING;
  let audioEngine = null;
  let cameraShake = 0;
  let screenWidth = 0;
  let screenHeight = 0;
  let pixelRatio = 1;
  const joystickInput = { x: 0, y: 0, pointerId: null };

  const rider = {
    x: WORLD_SIZE / 2,
    y: WORLD_SIZE / 2,
    angle: -Math.PI / 2,
    velocityX: 0,
    velocityY: 0,
    speed: 0,
    steer: 0,
  };

  const lakes = [
    { x: 920, y: 1900, radiusX: 480, radiusY: 270, angle: -0.28, name: "STORISEN" },
    { x: 3650, y: 920, radiusX: 390, radiusY: 210, angle: 0.42, name: "KALLSJÖN" },
    { x: 4100, y: 3450, radiusX: 570, radiusY: 320, angle: -0.18, name: "BLÅISEN" },
    { x: 2050, y: 4200, radiusX: 300, radiusY: 170, angle: 0.14, name: "LILLTJÄRN" },
  ];
  const camera = { x: rider.x, y: rider.y };
  const scenery = generateScenery();
  const cabins = [
    { x: 1380, y: 1170, angle: 0.2 },
    { x: 3920, y: 1450, angle: -0.35 },
    { x: 1050, y: 3940, angle: 0.55 },
  ];
  const locations = [
    { x: 2600, y: 2600, name: "FROSTMYREN" },
    { x: 1380, y: 1170, name: "NORRSKENSSTUGAN" },
    { x: 3920, y: 1450, name: "ISDALEN" },
    { x: 1050, y: 3940, name: "TALLBRANTEN" },
    { x: 4050, y: 3980, name: "VITFJÄLLET" },
    ...lakes.map((lake) => ({ x: lake.x, y: lake.y, name: lake.name })),
  ];
  mapTrail.width = minimap.width;
  mapTrail.height = minimap.height;

  function seededRandom(seed) {
    const value = Math.sin(seed * 997.31) * 43758.5453;
    return value - Math.floor(value);
  }

  function isInsideLake(x, y, lake, margin = 0) {
    const cosine = Math.cos(-lake.angle);
    const sine = Math.sin(-lake.angle);
    const offsetX = x - lake.x;
    const offsetY = y - lake.y;
    const localX = offsetX * cosine - offsetY * sine;
    const localY = offsetX * sine + offsetY * cosine;
    return (localX * localX) / ((lake.radiusX + margin) ** 2)
      + (localY * localY) / ((lake.radiusY + margin) ** 2) < 1;
  }

  function generateScenery() {
    const items = [];
    for (let index = 0; index < 900; index += 1) {
      const x = 100 + seededRandom(index * 2 + 1) * (WORLD_SIZE - 200);
      const y = 100 + seededRandom(index * 2 + 2) * (WORLD_SIZE - 200);
      const centerDistance = Math.hypot(x - WORLD_SIZE / 2, y - WORLD_SIZE / 2);
      const typeRoll = seededRandom(index * 5 + 8);
      if (centerDistance < 420 && typeRoll < 0.85) continue;
      if (lakes.some((lake) => isInsideLake(x, y, lake, 50))) continue;
      items.push({
        x,
        y,
        type: typeRoll > 0.88 ? "rock" : "tree",
        size: typeRoll > 0.88 ? 10 + seededRandom(index + 40) * 17 : 22 + seededRandom(index + 30) * 34,
        tint: seededRandom(index + 99),
      });
    }
    return items;
  }

  function resize() {
    pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    screenWidth = window.innerWidth;
    screenHeight = window.innerHeight;
    canvas.width = Math.floor(screenWidth * pixelRatio);
    canvas.height = Math.floor(screenHeight * pixelRatio);
    canvas.style.width = `${screenWidth}px`;
    canvas.style.height = `${screenHeight}px`;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  }

  function startGame() {
    running = true;
    intro.classList.add("is-hidden");
    startAudio();
  }

  function setKey(key, active) {
    if (active) keys.add(key);
    else keys.delete(key);
    if (active && key.startsWith("Arrow")) startGame();
  }

  window.addEventListener("keydown", (event) => {
    if (event.key.startsWith("Arrow")) event.preventDefault();
    setKey(event.key, true);
  });
  window.addEventListener("keyup", (event) => setKey(event.key, false));
  window.addEventListener("blur", () => keys.clear());
  window.addEventListener("resize", resize);
  startButton.addEventListener("click", startGame);

  joystick.addEventListener("pointerdown", beginJoystick);
  joystick.addEventListener("pointermove", moveJoystick);
  joystick.addEventListener("pointerup", endJoystick);
  joystick.addEventListener("pointercancel", endJoystick);

  function beginJoystick(event) {
    event.preventDefault();
    joystickInput.pointerId = event.pointerId;
    joystick.setPointerCapture(event.pointerId);
    joystick.classList.add("is-active");
    startGame();
    updateJoystick(event);
  }

  function moveJoystick(event) {
    if (event.pointerId !== joystickInput.pointerId) return;
    event.preventDefault();
    updateJoystick(event);
  }

  function endJoystick(event) {
    if (event.pointerId !== joystickInput.pointerId) return;
    joystickInput.pointerId = null;
    joystickInput.x = 0;
    joystickInput.y = 0;
    joystick.classList.remove("is-active");
    joystickKnob.style.transform = "translate(-50%, -50%)";
  }

  function updateJoystick(event) {
    const bounds = joystick.getBoundingClientRect();
    const radius = bounds.width * 0.28;
    let x = event.clientX - (bounds.left + bounds.width / 2);
    let y = event.clientY - (bounds.top + bounds.height / 2);
    const distance = Math.hypot(x, y);
    if (distance > radius) {
      x = (x / distance) * radius;
      y = (y / distance) * radius;
    }
    const deadZone = 0.12;
    joystickInput.x = Math.abs(x / radius) > deadZone ? x / radius : 0;
    joystickInput.y = Math.abs(y / radius) > deadZone ? y / radius : 0;
    joystickKnob.style.transform = `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`;
  }

  function update(delta) {
    if (!running) return;
    elapsed += delta;

    const forward = { x: Math.cos(rider.angle), y: Math.sin(rider.angle) };
    const right = { x: -forward.y, y: forward.x };
    const forwardSpeed = rider.velocityX * forward.x + rider.velocityY * forward.y;
    const lateralSpeed = rider.velocityX * right.x + rider.velocityY * right.y;
    const joystickThrottle = Math.max(0, -joystickInput.y);
    const joystickBrake = Math.max(0, joystickInput.y);
    const accelerating = keys.has("ArrowUp") || joystickThrottle > 0;
    const braking = keys.has("ArrowDown") || joystickBrake > 0;
    const keyboardSteer = Number(keys.has("ArrowRight")) - Number(keys.has("ArrowLeft"));
    const steer = keyboardSteer || joystickInput.x;
    const steerEase = 1 - Math.pow(0.00004, delta);
    rider.steer += (steer - rider.steer) * steerEase;

    let acceleration = 0;
    if (accelerating) acceleration = 265 * (keys.has("ArrowUp") ? 1 : joystickThrottle);
    if (braking) acceleration = (forwardSpeed > 20 ? -380 : -125) * (keys.has("ArrowDown") ? 1 : joystickBrake);

    rider.velocityX += forward.x * acceleration * delta;
    rider.velocityY += forward.y * acceleration * delta;

    const speedRatio = Math.min(Math.abs(forwardSpeed) / 190, 1);
    if (Math.abs(forwardSpeed) > 5) {
      rider.angle += steer * (1.25 + speedRatio * 1.05) * delta * Math.sign(forwardSpeed);
    }

    const onIce = lakes.some((lake) => isInsideLake(rider.x, rider.y, lake, -12));
    const gripStrength = onIce ? 1.35 : 4.2;
    const lateralGrip = Math.max(0, 1 - (gripStrength - speedRatio * (onIce ? 0.45 : 2.3)) * delta);
    rider.velocityX -= right.x * lateralSpeed * (1 - lateralGrip);
    rider.velocityY -= right.y * lateralSpeed * (1 - lateralGrip);

    const drag = Math.pow(accelerating ? 0.45 : 0.26, delta);
    rider.velocityX *= drag;
    rider.velocityY *= drag;

    const maxSpeed = 330;
    const totalSpeed = Math.hypot(rider.velocityX, rider.velocityY);
    if (totalSpeed > maxSpeed) {
      rider.velocityX = (rider.velocityX / totalSpeed) * maxSpeed;
      rider.velocityY = (rider.velocityY / totalSpeed) * maxSpeed;
    }

    const oldX = rider.x;
    const oldY = rider.y;
    rider.x += rider.velocityX * delta;
    rider.y += rider.velocityY * delta;
    rider.x = Math.max(55, Math.min(WORLD_SIZE - 55, rider.x));
    rider.y = Math.max(55, Math.min(WORLD_SIZE - 55, rider.y));
    if (rider.x === 55 || rider.x === WORLD_SIZE - 55) rider.velocityX *= -0.3;
    if (rider.y === 55 || rider.y === WORLD_SIZE - 55) rider.velocityY *= -0.3;

    rider.speed = Math.hypot(rider.velocityX, rider.velocityY);
    const moved = Math.hypot(rider.x - oldX, rider.y - oldY);
    distance += moved;
    trackAccumulator += moved;
    updateRetracedTrail(moved);

    if (trackAccumulator > 4 && rider.speed > 8) {
      addTrackPoint();
      trackAccumulator = 0;
    }

    if (rider.speed > 55 && Math.random() < delta * rider.speed * 0.16) {
      addSnowDust();
    }
    updateSnowDust(delta);

    const lookAhead = Math.min(rider.speed * 0.42, 110);
    const targetX = rider.x + forward.x * lookAhead;
    const targetY = rider.y + forward.y * lookAhead;
    const cameraEase = 1 - Math.pow(0.0008, delta);
    camera.x += (targetX - camera.x) * cameraEase;
    camera.y += (targetY - camera.y) * cameraEase;
    cameraShake = Math.max(0, cameraShake - delta * 3);

    updateAudio(accelerating, braking);
    updateHud();
  }

  function addTrackPoint() {
    const forward = { x: Math.cos(rider.angle), y: Math.sin(rider.angle) };
    const right = { x: -forward.y, y: forward.x };
    const skiX = rider.x + forward.x * 18;
    const skiY = rider.y + forward.y * 18;
    const beltX = rider.x - forward.x * 18;
    const beltY = rider.y - forward.y * 18;
    const track = {
      x: rider.x,
      y: rider.y,
      beltX,
      beltY,
      leftX: skiX - right.x * TRACK_GAUGE,
      leftY: skiY - right.y * TRACK_GAUGE,
      rightX: skiX + right.x * TRACK_GAUGE,
      rightY: skiY + right.y * TRACK_GAUGE,
      angle: rider.angle,
      index: tracks.length,
    };
    const previous = tracks[tracks.length - 1];
    tracks.push(track);

    const chunkKey = trackChunkKey(track.x, track.y);
    if (!trackChunks.has(chunkKey)) trackChunks.set(chunkKey, []);
    trackChunks.get(chunkKey).push({ track, previous });
    addTrackToMinimap(track, previous);
  }

  function trackChunkKey(x, y) {
    return `${Math.floor(x / TRACK_CHUNK_SIZE)},${Math.floor(y / TRACK_CHUNK_SIZE)}`;
  }

  function updateRetracedTrail(moved) {
    if (moved <= 0 || rider.speed < 12) return;
    const matchedTrack = findMatchingOldTrack();
    if (!matchedTrack) {
      retracedDistance = 0;
      nextTrailSignDistance = TRAIL_SIGN_SPACING;
      return;
    }

    retracedDistance += moved;
    if (retracedDistance < nextTrailSignDistance) return;
    placeTrailSign(matchedTrack);
    nextTrailSignDistance += TRAIL_SIGN_SPACING;
  }

  function findMatchingOldTrack() {
    const chunkX = Math.floor(rider.x / TRACK_CHUNK_SIZE);
    const chunkY = Math.floor(rider.y / TRACK_CHUNK_SIZE);
    const newestAllowedIndex = tracks.length - RECENT_TRACK_EXCLUSION;
    let nearest = null;
    let nearestDistance = TRAIL_MATCH_DISTANCE;

    for (let x = chunkX - 1; x <= chunkX + 1; x += 1) {
      for (let y = chunkY - 1; y <= chunkY + 1; y += 1) {
        const segments = trackChunks.get(`${x},${y}`);
        if (!segments) continue;
        for (const { track } of segments) {
          if (track.index > newestAllowedIndex) continue;
          const candidateDistance = Math.hypot(rider.x - track.x, rider.y - track.y);
          const directionAlignment = Math.abs(Math.cos(rider.angle - track.angle));
          if (candidateDistance < nearestDistance && directionAlignment > 0.78) {
            nearest = track;
            nearestDistance = candidateDistance;
          }
        }
      }
    }
    return nearest;
  }

  function placeTrailSign(track) {
    const side = trailSigns.length % 2 === 0 ? 1 : -1;
    const rightX = -Math.sin(track.angle);
    const rightY = Math.cos(track.angle);
    const x = track.x + rightX * side * 58;
    const y = track.y + rightY * side * 58;
    const tooClose = trailSigns.some((sign) => Math.hypot(sign.x - x, sign.y - y) < TRAIL_SIGN_SPACING * 0.7);
    if (!tooClose) trailSigns.push({ x, y, angle: track.angle, side });
  }

  function addTrackToMinimap(track, previous) {
    if (!previous || Math.hypot(track.leftX - previous.leftX, track.leftY - previous.leftY) >= 26) return;
    const scale = minimap.width / WORLD_SIZE;
    mapTrailCtx.strokeStyle = "rgba(97,213,239,0.55)";
    mapTrailCtx.lineWidth = 1;
    mapTrailCtx.beginPath();
    mapTrailCtx.moveTo(previous.x * scale, previous.y * scale);
    mapTrailCtx.lineTo(track.x * scale, track.y * scale);
    mapTrailCtx.stroke();
  }

  function startAudio() {
    if (audioEngine) {
      audioEngine.context.resume();
      return;
    }
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;

    const context = new AudioContext();
    const master = context.createGain();
    const motorGain = context.createGain();
    const exhaustGain = context.createGain();
    const filter = context.createBiquadFilter();
    const motor = context.createOscillator();
    const exhaust = context.createOscillator();

    master.gain.value = 0.16;
    motorGain.gain.value = 0.05;
    exhaustGain.gain.value = 0.035;
    filter.type = "lowpass";
    filter.frequency.value = 1200;
    filter.Q.value = 2.4;
    motor.type = "sawtooth";
    exhaust.type = "square";
    motor.frequency.value = 42;
    exhaust.frequency.value = 21;

    motor.connect(motorGain).connect(filter);
    exhaust.connect(exhaustGain).connect(filter);
    filter.connect(master).connect(context.destination);
    motor.start();
    exhaust.start();
    audioEngine = { context, master, motorGain, exhaustGain, filter, motor, exhaust };
  }

  function updateAudio(accelerating, braking) {
    if (!audioEngine) return;
    const now = audioEngine.context.currentTime;
    const throttle = accelerating ? 1 : braking ? 0.35 : 0;
    const rpm = 38 + rider.speed * 0.42 + throttle * 38;
    audioEngine.motor.frequency.setTargetAtTime(rpm, now, 0.045);
    audioEngine.exhaust.frequency.setTargetAtTime(rpm * 0.5, now, 0.06);
    audioEngine.motorGain.gain.setTargetAtTime(0.035 + throttle * 0.08 + rider.speed * 0.00012, now, 0.08);
    audioEngine.exhaustGain.gain.setTargetAtTime(0.02 + throttle * 0.055, now, 0.08);
    audioEngine.filter.frequency.setTargetAtTime(720 + rpm * 14, now, 0.06);
  }

  function addSnowDust() {
    const forward = { x: Math.cos(rider.angle), y: Math.sin(rider.angle) };
    const right = { x: -forward.y, y: forward.x };
    const spread = (Math.random() - 0.5) * 26;
    snowDust.push({
      x: rider.x - forward.x * 30 + right.x * spread,
      y: rider.y - forward.y * 30 + right.y * spread,
      velocityX: -forward.x * (30 + Math.random() * 65) + right.x * spread,
      velocityY: -forward.y * (30 + Math.random() * 65) + right.y * spread,
      life: 1,
      size: 3 + Math.random() * 6,
    });
  }

  function updateSnowDust(delta) {
    for (let index = snowDust.length - 1; index >= 0; index -= 1) {
      const particle = snowDust[index];
      particle.x += particle.velocityX * delta;
      particle.y += particle.velocityY * delta;
      particle.life -= delta * 1.25;
      particle.size += delta * 7;
      if (particle.life <= 0) snowDust.splice(index, 1);
    }
  }

  function updateHud() {
    speedValue.textContent = String(Math.round(rider.speed * 0.72));
    trackDistance.textContent = distance < 1000
      ? `${Math.round(distance)} m`
      : `${(distance / 1000).toFixed(1)} km`;
    const minutes = Math.floor(elapsed / 60).toString().padStart(2, "0");
    const seconds = Math.floor(elapsed % 60).toString().padStart(2, "0");
    rideTime.textContent = `${minutes}:${seconds}`;

    let nearest = locations[0];
    let nearestDistance = Infinity;
    for (const location of locations) {
      const candidateDistance = Math.hypot(rider.x - location.x, rider.y - location.y);
      if (candidateDistance < nearestDistance) {
        nearest = location;
        nearestDistance = candidateDistance;
      }
    }
    locationName.textContent = nearest.name;
  }

  function worldToScreen(x, y) {
    return {
      x: x - camera.x + screenWidth / 2,
      y: y - camera.y + screenHeight / 2,
    };
  }

  function isVisible(x, y, margin = 80) {
    const point = worldToScreen(x, y);
    return point.x > -margin && point.x < screenWidth + margin
      && point.y > -margin && point.y < screenHeight + margin;
  }

  function drawSnow() {
    ctx.fillStyle = "#dceef2";
    ctx.fillRect(0, 0, screenWidth, screenHeight);

    const grid = 110;
    const startX = Math.floor((camera.x - screenWidth / 2) / grid) * grid;
    const startY = Math.floor((camera.y - screenHeight / 2) / grid) * grid;
    for (let x = startX; x < camera.x + screenWidth / 2 + grid; x += grid) {
      for (let y = startY; y < camera.y + screenHeight / 2 + grid; y += grid) {
        const point = worldToScreen(x, y);
        const noise = seededRandom(x * 0.013 + y * 0.071);
        ctx.fillStyle = noise > 0.5 ? "rgba(255,255,255,0.17)" : "rgba(90,151,168,0.055)";
        ctx.beginPath();
        ctx.ellipse(point.x + noise * 45, point.y + noise * 35, 34 + noise * 35, 10 + noise * 11, noise * 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawWorldBorder();
  }

  function drawWorldBorder() {
    const topLeft = worldToScreen(0, 0);
    ctx.strokeStyle = "rgba(29,83,100,0.35)";
    ctx.lineWidth = 8;
    ctx.strokeRect(topLeft.x, topLeft.y, WORLD_SIZE, WORLD_SIZE);
  }

  function drawLakes() {
    for (const lake of lakes) {
      if (!isVisible(lake.x, lake.y, Math.max(lake.radiusX, lake.radiusY) + 100)) continue;
      const point = worldToScreen(lake.x, lake.y);
      ctx.save();
      ctx.translate(point.x, point.y);
      ctx.rotate(lake.angle);

      ctx.fillStyle = "rgba(68,121,139,0.18)";
      ctx.beginPath();
      ctx.ellipse(8, 10, lake.radiusX + 24, lake.radiusY + 24, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#b8dce4";
      ctx.beginPath();
      ctx.ellipse(0, 0, lake.radiusX + 12, lake.radiusY + 12, 0, 0, Math.PI * 2);
      ctx.fill();

      const iceGradient = ctx.createRadialGradient(
        -lake.radiusX * 0.25,
        -lake.radiusY * 0.3,
        10,
        0,
        0,
        lake.radiusX,
      );
      iceGradient.addColorStop(0, "#e7f5f7");
      iceGradient.addColorStop(0.62, "#c9e5ea");
      iceGradient.addColorStop(1, "#a9d1da");
      ctx.fillStyle = iceGradient;
      ctx.beginPath();
      ctx.ellipse(0, 0, lake.radiusX, lake.radiusY, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "rgba(255,255,255,0.62)";
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.ellipse(-4, -4, lake.radiusX - 10, lake.radiusY - 10, 0, Math.PI * 1.03, Math.PI * 1.83);
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(0, 0, lake.radiusX, lake.radiusY, 0, 0, Math.PI * 2);
      ctx.clip();
      drawIceCracks(lake);
      ctx.fillStyle = "rgba(39,89,106,0.44)";
      ctx.font = "800 11px Inter, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(lake.name, 0, 4);
      ctx.restore();
    }
  }

  function drawIceCracks(lake) {
    ctx.strokeStyle = "rgba(72,131,148,0.24)";
    ctx.lineWidth = 1.4;
    for (let index = 0; index < 12; index += 1) {
      const seed = lake.x * 0.01 + index * 7;
      const startX = (seededRandom(seed) - 0.5) * lake.radiusX * 1.35;
      const startY = (seededRandom(seed + 1) - 0.5) * lake.radiusY * 1.2;
      const length = 18 + seededRandom(seed + 2) * 50;
      const angle = seededRandom(seed + 3) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(startX + Math.cos(angle) * length * 0.55, startY + Math.sin(angle) * length * 0.55);
      ctx.lineTo(startX + Math.cos(angle + 0.18) * length, startY + Math.sin(angle + 0.18) * length);
      ctx.stroke();
    }
  }

  function drawTracks() {
    if (tracks.length < 2) return;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const minChunkX = Math.floor((camera.x - screenWidth / 2 - 100) / TRACK_CHUNK_SIZE);
    const maxChunkX = Math.floor((camera.x + screenWidth / 2 + 100) / TRACK_CHUNK_SIZE);
    const minChunkY = Math.floor((camera.y - screenHeight / 2 - 100) / TRACK_CHUNK_SIZE);
    const maxChunkY = Math.floor((camera.y + screenHeight / 2 + 100) / TRACK_CHUNK_SIZE);

    for (let chunkX = minChunkX; chunkX <= maxChunkX; chunkX += 1) {
      for (let chunkY = minChunkY; chunkY <= maxChunkY; chunkY += 1) {
        const segments = trackChunks.get(`${chunkX},${chunkY}`);
        if (!segments) continue;
        drawTrackSegments(segments);
      }
    }
  }

  function drawTrackSegments(segments) {
    const drawRail = (xKey, yKey, color, width) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (const { track, previous } of segments) {
        if (!previous || Math.hypot(track.leftX - previous.leftX, track.leftY - previous.leftY) >= 26) continue;
        const start = worldToScreen(previous[xKey], previous[yKey]);
        const end = worldToScreen(track[xKey], track[yKey]);
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
      }
      ctx.stroke();
    };
    drawRail("beltX", "beltY", "rgba(70,108,120,0.2)", 18);
    drawRail("beltX", "beltY", "rgba(72,110,122,0.34)", 11);
    drawRail("leftX", "leftY", "rgba(82,125,139,0.18)", 6);
    drawRail("rightX", "rightY", "rgba(82,125,139,0.18)", 6);
    drawRail("leftX", "leftY", "rgba(76,115,128,0.38)", 2);
    drawRail("rightX", "rightY", "rgba(76,115,128,0.38)", 2);

    ctx.strokeStyle = "rgba(61,99,112,0.3)";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (const { track } of segments) {
      if (track.index % 3 !== 0) continue;
      const point = worldToScreen(track.beltX, track.beltY);
      const rightX = -Math.sin(track.angle);
      const rightY = Math.cos(track.angle);
      ctx.moveTo(point.x - rightX * 6, point.y - rightY * 6);
      ctx.lineTo(point.x + rightX * 6, point.y + rightY * 6);
    }
    ctx.stroke();
  }

  function drawScenery() {
    const visible = scenery
      .filter((item) => isVisible(item.x, item.y, 100))
      .sort((a, b) => a.y - b.y);
    for (const item of visible) {
      if (item.type === "tree") drawTree(item);
      else drawRock(item);
    }
    for (const cabin of cabins) {
      if (isVisible(cabin.x, cabin.y, 180)) drawCabin(cabin);
    }
  }

  function drawTrailSigns() {
    for (const sign of trailSigns) {
      if (!isVisible(sign.x, sign.y, 80)) continue;
      const point = worldToScreen(sign.x, sign.y);
      ctx.save();
      ctx.translate(point.x, point.y);
      ctx.rotate(sign.angle);
      ctx.fillStyle = "rgba(38,72,83,0.18)";
      ctx.beginPath();
      ctx.ellipse(7, 7, 11, 5, 0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#b72227";
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, 10);
      ctx.lineTo(0, -19);
      ctx.moveTo(-10, -15);
      ctx.lineTo(10, -5);
      ctx.moveTo(10, -15);
      ctx.lineTo(-10, -5);
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,245,225,0.9)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-7, -13.5);
      ctx.lineTo(7, -6.5);
      ctx.moveTo(7, -13.5);
      ctx.lineTo(-7, -6.5);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawTree(tree) {
    const point = worldToScreen(tree.x, tree.y);
    const size = tree.size;
    ctx.save();
    ctx.translate(point.x, point.y);
    ctx.fillStyle = "rgba(51,92,103,0.18)";
    ctx.beginPath();
    ctx.ellipse(size * 0.45, size * 0.42, size * 0.48, size * 0.18, 0.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = tree.tint > 0.5 ? "#345b60" : "#2b5057";
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.95);
    ctx.lineTo(-size * 0.5, size * 0.35);
    ctx.lineTo(size * 0.5, size * 0.35);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#416c70";
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.7);
    ctx.lineTo(-size * 0.7, size * 0.62);
    ctx.lineTo(size * 0.7, size * 0.62);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "rgba(239,250,252,0.9)";
    ctx.beginPath();
    ctx.moveTo(-size * 0.2, -size * 0.47);
    ctx.lineTo(-size * 0.58, size * 0.48);
    ctx.lineTo(-size * 0.33, size * 0.41);
    ctx.lineTo(-size * 0.08, -size * 0.31);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    const point = worldToScreen(rock.x, rock.y);
    ctx.fillStyle = "rgba(39,75,87,0.16)";
    ctx.beginPath();
    ctx.ellipse(point.x + 8, point.y + 7, rock.size, rock.size * 0.42, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#8aa9ae";
    ctx.beginPath();
    ctx.ellipse(point.x, point.y, rock.size * 0.68, rock.size * 0.45, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(244,252,253,0.85)";
    ctx.beginPath();
    ctx.ellipse(point.x - 2, point.y - 3, rock.size * 0.52, rock.size * 0.2, -0.35, Math.PI, Math.PI * 2);
    ctx.fill();
  }

  function drawCabin(cabin) {
    const point = worldToScreen(cabin.x, cabin.y);
    ctx.save();
    ctx.translate(point.x, point.y);
    ctx.rotate(cabin.angle);
    ctx.fillStyle = "rgba(41,75,86,0.2)";
    ctx.fillRect(-45, -25, 105, 75);
    ctx.fillStyle = "#753f30";
    ctx.fillRect(-42, -32, 84, 64);
    ctx.fillStyle = "#4b2d29";
    ctx.beginPath();
    ctx.moveTo(-52, -28);
    ctx.lineTo(0, -60);
    ctx.lineTo(52, -28);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#ecf7f7";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(-47, -31);
    ctx.lineTo(0, -57);
    ctx.lineTo(47, -31);
    ctx.stroke();
    ctx.fillStyle = "#ffd26e";
    ctx.fillRect(-25, -13, 18, 20);
    ctx.fillRect(8, -13, 18, 20);
    ctx.restore();
  }

  function drawSnowDust() {
    for (const particle of snowDust) {
      const point = worldToScreen(particle.x, particle.y);
      ctx.fillStyle = `rgba(250,255,255,${particle.life * 0.55})`;
      ctx.beginPath();
      ctx.arc(point.x, point.y, particle.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawSnowmobile() {
    const point = worldToScreen(rider.x, rider.y);
    ctx.save();
    ctx.translate(point.x, point.y);
    ctx.rotate(rider.angle + Math.PI / 2);

    ctx.fillStyle = "rgba(25,60,73,0.22)";
    ctx.beginPath();
    ctx.ellipse(7, 10, 29, 44, -0.18, 0, Math.PI * 2);
    ctx.fill();

    drawSki(-19, -27, rider.steer * 0.48);
    drawSki(19, -27, rider.steer * 0.48);

    ctx.strokeStyle = "#3e4c4f";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-11, -10);
    ctx.lineTo(-19, -27);
    ctx.moveTo(11, -10);
    ctx.lineTo(19, -27);
    ctx.stroke();

    ctx.fillStyle = "#102f3d";
    ctx.beginPath();
    ctx.roundRect(-15, 6, 30, 34, 9);
    ctx.fill();

    ctx.fillStyle = "#c96b16";
    ctx.beginPath();
    ctx.moveTo(0, -36);
    ctx.lineTo(-19, -8);
    ctx.lineTo(-14, 19);
    ctx.lineTo(14, 19);
    ctx.lineTo(19, -8);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#e5952a";
    ctx.beginPath();
    ctx.moveTo(0, -31);
    ctx.lineTo(-13, -8);
    ctx.lineTo(0, -13);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#112a36";
    ctx.beginPath();
    ctx.roundRect(-10, -3, 20, 27, 8);
    ctx.fill();

    ctx.fillStyle = "#263d48";
    ctx.beginPath();
    ctx.arc(0, -5, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e8f5f7";
    ctx.beginPath();
    ctx.arc(0, -6, 5.5, Math.PI, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#213e4a";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-15, 1);
    ctx.lineTo(15, 1);
    ctx.stroke();

    ctx.fillStyle = "#fff5b9";
    ctx.beginPath();
    ctx.arc(0, -28, 3.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#f7dfab";
    ctx.font = "700 4px Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("OCKELBO 300", 0, 14);
    ctx.restore();
  }

  function drawSki(x, y, steeringAngle) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(steeringAngle);
    ctx.strokeStyle = "#172f37";
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(0, 10);
    ctx.lineTo(0, -10);
    ctx.quadraticCurveTo(0, -15, 4, -17);
    ctx.stroke();
    ctx.strokeStyle = "#d8e8e7";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 8);
    ctx.lineTo(0, -11);
    ctx.stroke();
    ctx.restore();
  }

  function drawMinimap() {
    const size = minimap.width;
    const scale = size / WORLD_SIZE;
    mapCtx.clearRect(0, 0, size, size);
    mapCtx.save();
    mapCtx.beginPath();
    mapCtx.arc(size / 2, size / 2, size / 2 - 3, 0, Math.PI * 2);
    mapCtx.clip();
    mapCtx.fillStyle = "#173c4b";
    mapCtx.fillRect(0, 0, size, size);

    mapCtx.fillStyle = "rgba(184,224,231,0.3)";
    for (let index = 0; index < scenery.length; index += 5) {
      const item = scenery[index];
      mapCtx.fillRect(item.x * scale, item.y * scale, 1.2, 1.2);
    }
    mapCtx.fillStyle = "rgba(157,218,230,0.72)";
    for (const lake of lakes) {
      mapCtx.save();
      mapCtx.translate(lake.x * scale, lake.y * scale);
      mapCtx.rotate(lake.angle);
      mapCtx.beginPath();
      mapCtx.ellipse(0, 0, lake.radiusX * scale, lake.radiusY * scale, 0, 0, Math.PI * 2);
      mapCtx.fill();
      mapCtx.restore();
    }
    mapCtx.drawImage(mapTrail, 0, 0);
    mapCtx.fillStyle = "#d4493f";
    for (const sign of trailSigns) {
      mapCtx.fillRect(sign.x * scale - 1, sign.y * scale - 1, 2, 2);
    }

    mapCtx.translate(rider.x * scale, rider.y * scale);
    mapCtx.rotate(rider.angle + Math.PI / 2);
    mapCtx.fillStyle = "#ff6049";
    mapCtx.beginPath();
    mapCtx.moveTo(0, -6);
    mapCtx.lineTo(-4, 5);
    mapCtx.lineTo(4, 5);
    mapCtx.closePath();
    mapCtx.fill();
    mapCtx.restore();

    mapCtx.strokeStyle = "rgba(227,249,255,0.38)";
    mapCtx.lineWidth = 2;
    mapCtx.beginPath();
    mapCtx.arc(size / 2, size / 2, size / 2 - 4, 0, Math.PI * 2);
    mapCtx.stroke();
  }

  function render() {
    ctx.save();
    if (cameraShake > 0) ctx.translate((Math.random() - 0.5) * cameraShake, (Math.random() - 0.5) * cameraShake);
    drawSnow();
    drawLakes();
    drawTracks();
    drawScenery();
    drawTrailSigns();
    drawSnowDust();
    drawSnowmobile();
    ctx.restore();
    drawMinimap();
  }

  function frame(now) {
    const delta = Math.min((now - lastFrame) / 1000, 0.035);
    lastFrame = now;
    update(delta);
    render();
    requestAnimationFrame(frame);
  }

  resize();
  updateHud();
  requestAnimationFrame(frame);
})();
