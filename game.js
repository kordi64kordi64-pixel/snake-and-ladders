"use strict";

const byId = id => document.getElementById(id);
const canvas = byId("board");
const ctx = canvas.getContext("2d");
const backdrop = document.createElement("canvas");
backdrop.width = backdrop.height = 1000;
const base = backdrop.getContext("2d");
const preview = new Image();
const pawnCutouts = [
  new Path2D("M89 574 C103 574 113 584 112 598 C111 606 106 612 100 615 L104 631 L117 649 L118 669 Q91 682 57 667 L58 650 L71 631 L77 614 Q64 606 65 595 Q66 578 89 574Z"),
  new Path2D("M160 573 C174 572 184 583 184 595 Q184 607 173 615 L178 631 L194 651 L195 668 Q164 682 127 669 L129 651 L141 630 L150 614 Q139 605 140 594 Q140 580 160 573Z")
];
let previewReady = false;
const number = new Intl.NumberFormat("fa-IR", { useGrouping: false });
const fa = value => number.format(value);
const ladders = [[19, 41], [4, 45], [13, 67], [69, 92], [42, 81]];
const rewards = new Map([
  [18, { advance: 10 }],
  [46, { advance: 20 }],
  [57, { kind: "eliminate" }]
]);
const penaltyCell = 83;
// Targets in clockwise order around the head, with one active at any instant.
const snakes = [
  { targets: [96, 95, 86, 85], tail: 2, color: "#ea43be", phase: 3, bend: 79 },
  { targets: [74, 73, 68, 67], tail: 49, color: "#a673ff", phase: 0, bend: 35 },
  { targets: [79, 78, 63, 62], tail: 58, color: "#41e990", phase: 1, bend: 32 },
  { targets: [35, 34, 27, 26], tail: 5, color: "#e5a56d", phase: 1, bend: 33 },
  { targets: [29, 30, 11, 12], tail: 9, color: "#39d9ef", phase: 0, bend: 24 }
];
const pips = [[], [5], [1,9], [1,5,9], [1,3,7,9], [1,3,5,7,9], [1,3,4,6,7,9]];
// Each pair gives the X and Y rotations of a cube face.
const dieFaces = [null, [0, 0], [0, 90], [90, 0], [-90, 0], [0, -90], [0, 180]];
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const color = i => `hsl(${(189 + i * 73) % 360} 91% 67%)`;
const local = cell => (cell - 1) % 100 + 1;
const level = cell => Math.floor((cell - 1) / 100);
const name = i => `بازیکن ${fa(i + 1)}`;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const lerp = (a, b, t) => a + (b - a) * t;
const biteDuration = 650;
let game;
let audio;
let windBuffer;
let rewardChoice;
const savedWins = new Map();
const scoreKey = count => `mar-va-pelle:wins:${count}`;

function enableAudio() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  try {
    audio ??= new Audio();
    if (audio.state === "suspended") audio.resume().catch(() => {});
  } catch {
    audio = null;
  }
}

function playTone(from, to, start, duration, volume, type) {
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(from, start);
  oscillator.frequency.exponentialRampToValueAtTime(to, start + duration);
  gain.gain.setValueAtTime(.001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + .02);
  gain.gain.exponentialRampToValueAtTime(.001, start + duration);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(start);
  oscillator.stop(start + duration);
}

function playNoise(from, to, start, duration, volume, decay = .25) {
  if (!windBuffer) {
    windBuffer = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
    const samples = windBuffer.getChannelData(0);
    let seed = 0x6a09e667;
    for (let i = 0; i < samples.length; i++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      samples[i] = (seed >>> 0) / 0x80000000 - 1;
    }
  }
  const noise = audio.createBufferSource();
  const filter = audio.createBiquadFilter();
  const gain = audio.createGain();
  noise.buffer = windBuffer;
  filter.type = "bandpass";
  filter.Q.value = .65;
  filter.frequency.setValueAtTime(from, start);
  filter.frequency.exponentialRampToValueAtTime(to, start + duration);
  gain.gain.setValueAtTime(.001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + duration * decay);
  gain.gain.exponentialRampToValueAtTime(.001, start + duration);
  noise.connect(filter).connect(gain).connect(audio.destination);
  noise.start(start);
  noise.stop(start + duration);
}

function playStep(cell) {
  if (audio?.state !== "running") return;
  const start = audio.currentTime;
  const pitch = cell % 2 ? 165 : 195;
  playTone(pitch, 74, start, .045, .12, "triangle");
  playNoise(1100, 410, start, .038, .09, .12);
}

function playClimbSound() {
  if (audio?.state !== "running") return;
  const start = audio.currentTime;
  playNoise(260, 2600, start, .77, .25, .48);
  playTone(235, 810, start + .08, .58, .055, "sine");
}

function playBite() {
  if (audio?.state !== "running") return;
  const start = audio.currentTime;
  playTone(680, 165, start, .24, .12, "triangle");
  playTone(210, 62, start + .14, .26, .12, "sine");
}

function playFallSound(delay) {
  if (audio?.state !== "running") return;
  const start = audio.currentTime + delay;
  playNoise(2100, 160, start, .69, .26, .36);
  playTone(530, 87, start, .59, .08, "triangle");
  playNoise(540, 105, start + .61, .095, .22, .1);
}

function playVictory() {
  if (audio?.state !== "running") return;
  const start = audio.currentTime;
  [523.25, 659.25, 783.99, 1046.5].forEach((pitch, i) => {
    playTone(pitch, pitch, start + i * .15, i === 3 ? .55 : .22, .095, "triangle");
  });
  playTone(523.25, 523.25, start + .45, .55, .055, "sine");
  playTone(659.25, 659.25, start + .45, .55, .04, "sine");
}

function point(cell) {
  const row = Math.floor((cell - 1) / 10);
  const step = (cell - 1) % 10;
  return { x: 50 + 100 * (row % 2 ? 9 - step : step), y: 950 - 100 * row };
}

for (const snake of snakes) {
  const corners = snake.targets.map(point);
  snake.anchor = {
    x: corners.reduce((sum, p) => sum + p.x, 0) / 4,
    y: corners.reduce((sum, p) => sum + p.y, 0) / 4
  };
}

function activeTarget(snake, floor, now) {
  const held = game.heldTargets;
  const time = held?.floor === floor ? held.time : now;
  const phase = (Math.max(0, time - game.started) / 2700 + snake.phase + floor) % 4;
  return { index: Math.floor(phase), fraction: phase % 1 };
}

function drawBackdrop() {
  base.fillStyle = "#0a1025";
  base.fillRect(0, 0, 1000, 1000);
  for (let cell = 1; cell <= 100; cell++) {
    const { x, y } = point(cell);
    const special = cell === 1 || cell === 100;
    const tint = cell === 100 ? "#ffc873" : (cell + Math.floor((cell - 1) / 10)) % 2 ? "#50daff" : "#b17cff";
    const tile = base.createLinearGradient(x - 45, y - 45, x + 36, y + 47);
    tile.addColorStop(0, "#394974");
    tile.addColorStop(.12, "#1c294b");
    tile.addColorStop(.65, "#091027");
    tile.addColorStop(1, "#171b3b");
    base.beginPath();
    base.roundRect(x - 47, y - 44, 94, 94, 12);
    base.fillStyle = "#030616";
    base.fill();
    base.beginPath();
    base.roundRect(x - 47, y - 48, 94, 92, 12);
    base.fillStyle = tile;
    base.fill();
    base.strokeStyle = tint;
    base.shadowColor = tint;
    base.shadowBlur = special ? 17 : 7;
    base.lineWidth = special ? 3 : 1.8;
    base.stroke();
    base.shadowBlur = 0;
    base.beginPath();
    base.moveTo(x - 31, y - 43);
    base.lineTo(x + 26, y - 43);
    base.strokeStyle = "#d8efff88";
    base.lineWidth = 1.4;
    base.stroke();
    if (previewReady && !special) {
      // Sample the glass around the printed numbers so every tile gets a live label.
      const sourceX = tint === "#50daff" ? 767 : 655;
      base.save();
      base.beginPath();
      base.roundRect(x - 43, y - 45, 86, 85, 10);
      base.clip();
      base.drawImage(preview, sourceX, 32, 23, 69, x - 43, y - 45, 45, 85);
      base.drawImage(preview, sourceX + 73, 32, 20, 69, x + 2, y - 45, 41, 85);
      base.restore();
    }
  }
  for (const [bottom, top] of ladders) drawLadder(point(bottom), point(top), bottom === 42 ? "#57ffd3" : bottom % 2 ? "#36e7ff" : "#ba77ff");
}

function drawLadder(from, to, tint) {
  base.save();
  base.translate(from.x, from.y);
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  base.rotate(angle);
  base.beginPath();
  for (const y of [-13, 13]) {
    base.moveTo(0, y);
    base.lineTo(length, y);
  }
  for (let x = 14; x < length - 8; x += 32) {
    base.moveTo(x, -13);
    base.lineTo(x, 13);
  }
  base.lineCap = "round";
  base.strokeStyle = "#070c1e";
  base.shadowColor = "#000";
  base.shadowBlur = 7;
  base.shadowOffsetY = 8;
  base.lineWidth = 16;
  base.stroke();
  base.shadowOffsetY = 0;
  base.strokeStyle = tint;
  base.shadowColor = tint;
  base.shadowBlur = 12;
  base.lineWidth = 8;
  base.stroke();
  base.shadowBlur = 0;
  base.strokeStyle = "#f4ffff";
  base.lineWidth = 2.4;
  base.stroke();
  base.restore();
}

function snakePose(snake, now) {
  const { index, fraction } = activeTarget(snake, game.floor, now);
  const target = point(snake.targets[index]);
  const next = point(snake.targets[(index + 1) % 4]);
  const { anchor } = snake;
  const angle0 = Math.atan2(target.y - anchor.y, target.x - anchor.x);
  const angle1 = Math.atan2(next.y - anchor.y, next.x - anchor.x);
  const delta = Math.atan2(Math.sin(angle1 - angle0), Math.cos(angle1 - angle0));
  const sweep = Math.max(0, (fraction - .45) / .55);
  const swing = reducedMotion.matches ? 0 : sweep * sweep * (3 - 2 * sweep);
  const angle = angle0 + delta * swing;
  const attack = game.attack?.snake === snake ? game.attack : null;
  const elapsed = attack ? Math.max(0, now - attack.at) : 0;
  const lunge = Math.max(0, Math.min(1, elapsed / 160, (biteDuration - elapsed) / 210));
  const attackAngle = attack ? Math.atan2(attack.y - anchor.y, attack.x - anchor.x) : angle;
  const facing = attack ? attackAngle : angle;
  const contact = attack ? Math.max(25, Math.hypot(attack.x - anchor.x, attack.y - anchor.y) - 16) : 25;
  const reach = reducedMotion.matches ? 25 : lerp(25, contact, lunge);
  return { cell: snake.targets[index], target, attack, facing, x: anchor.x + Math.cos(facing) * reach, y: anchor.y + Math.sin(facing) * reach };
}

function drawSnake(snake, pose) {
  const tail = point(snake.tail);
  const start = { x: tail.x + 18, y: tail.y + 27 };
  const dx = pose.x - start.x;
  const dy = pose.y - start.y;
  const length = Math.hypot(dx, dy) || 1;
  const normal = { x: -dy / length, y: dx / length };
  const facing = { x: Math.cos(pose.facing), y: Math.sin(pose.facing) };
  const handle = Math.min(120, length * .35);
  const alignment = (dx * facing.x + dy * facing.y) / length;
  const turnWidth = handle * Math.max(0, -alignment);
  const firstControl = {
    x: start.x + dx / 3 + normal.x * turnWidth,
    y: start.y + dy / 3 + normal.y * turnWidth
  };
  const lastControl = {
    x: pose.x - facing.x * handle,
    y: pose.y - facing.y * handle
  };
  const steps = Math.max(24, Math.ceil((length + handle) / 5));
  const bend = Math.min(snake.bend, length * .16);
  const points = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const v = 1 - t;
    const wave = Math.sin(t * Math.PI * 4) * Math.sin(t * Math.PI) ** 2 * bend;
    return {
      x: v ** 3 * start.x + 3 * v * v * t * firstControl.x + 3 * v * t * t * lastControl.x + t ** 3 * pose.x + normal.x * wave,
      y: v ** 3 * start.y + 3 * v * v * t * firstControl.y + 3 * v * t * t * lastControl.y + t ** 3 * pose.y + normal.y * wave
    };
  });
  const body = points.map((point, i) => {
    const previous = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const tangentX = i === points.length - 1 ? facing.x : next.x - previous.x;
    const tangentY = i === points.length - 1 ? facing.y : next.y - previous.y;
    const size = Math.hypot(tangentX, tangentY) || 1;
    const t = i / steps;
    return {
      ...point,
      nx: -tangentY / size,
      ny: tangentX / size,
      radius: (1 + Math.pow(t, .7) * (snake.tail === 2 ? 19 : 14)) * (1 - .25 * t ** 4)
    };
  });
  const head = body[steps];
  const headPoint = (along, across) => [
    head.x + facing.x * along + head.nx * across,
    head.y + facing.y * along + head.ny * across
  ];
  function ribbon(left, right, color, withHead = false) {
    ctx.beginPath();
    for (const p of body) ctx.lineTo(p.x + p.nx * p.radius * left, p.y + p.ny * p.radius * left);
    if (withHead) {
      const radius = head.radius * right;
      ctx.bezierCurveTo(...headPoint(12, -radius), ...headPoint(31, -radius - 11), ...headPoint(33, 0));
      ctx.bezierCurveTo(...headPoint(31, radius + 11), ...headPoint(12, radius), ...headPoint(0, radius));
    }
    for (let i = body.length - 1; i >= 0; i--) {
      const p = body[i];
      ctx.lineTo(p.x + p.nx * p.radius * right, p.y + p.ny * p.radius * right);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.save();
  ctx.shadowColor = "#000c";
  ctx.shadowOffsetY = 8;
  ctx.shadowBlur = 9;
  ribbon(-1, 1, "#11091f", true);
  ctx.restore();
  ribbon(-.91, .91, snake.color, true);
  ribbon(.41, .91, "#14092669");
  ribbon(-.67, -.27, "#ffffff66");
  ctx.strokeStyle = "#130b2e68";
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  for (let i = 2; i < body.length - 1; i += 2) {
    const p = body[i];
    ctx.moveTo(p.x - p.nx * p.radius * .83, p.y - p.ny * p.radius * .83);
    ctx.quadraticCurveTo(p.x - p.ny * 10, p.y + p.nx * 10, p.x + p.nx * p.radius * .83, p.y + p.ny * p.radius * .83);
  }
  ctx.stroke();
  ctx.save();
  ctx.translate(pose.x, pose.y);
  ctx.rotate(pose.facing);
  ctx.fillStyle = "#ffffff66";
  ctx.beginPath();
  ctx.ellipse(17, -10, 7, 2, -.15, 0, Math.PI * 2);
  ctx.fill();
  for (const y of [-9, 9]) {
    ctx.fillStyle = "#ffdd72";
    ctx.beginPath();
    ctx.ellipse(10, y, 5, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#252129";
    ctx.fillRect(10, y - 2, 2, 4);
  }
  ctx.fillStyle = "#15081d";
  for (const y of [-4, 4]) {
    ctx.beginPath();
    ctx.ellipse(24, y, 2.3, 1.4, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawThreat(pose) {
  const { x, y } = pose.attack || pose.target;
  ctx.save();
  ctx.shadowColor = "#ffad30";
  ctx.shadowBlur = pose.attack ? 27 : 13;
  ctx.strokeStyle = "#ffc560";
  ctx.fillStyle = pose.attack ? "#ffac4f88" : "#ffad302a";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(x - 44, y - 44, 88, 88, 12);
  ctx.fill();
  ctx.stroke();
  if (pose.attack) {
    ctx.beginPath();
    ctx.moveTo(pose.x, pose.y);
    ctx.quadraticCurveTo((pose.x + x) / 2, y + 20, x, y);
    ctx.lineWidth = 11;
    ctx.stroke();
    ctx.strokeStyle = "#fff2bc";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 15, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function pawn(x, y, i, size) {
  const tint = color(i);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  ctx.shadowColor = tint;
  ctx.shadowBlur = 16;
  ctx.fillStyle = "#13233c";
  ctx.strokeStyle = "#f4fcff";
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.ellipse(0, 15, 23, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  if (previewReady) {
    const variant = i % 2;
    ctx.scale(.54, .54);
    ctx.translate(variant ? -161 : -87, -626);
    ctx.clip(pawnCutouts[variant]);
    ctx.filter = i > 1 ? `brightness(1.38) hue-rotate(${(i - variant) * 73}deg)` : "brightness(1.38)";
    const left = variant ? 125 : 55;
    ctx.drawImage(preview, left, 572, 72, 110, left, 572, 72, 110);
    ctx.restore();
    return;
  }
  ctx.translate(0, 7);
  ctx.shadowColor = tint;
  ctx.shadowBlur = 10;
  const sheen = ctx.createLinearGradient(-14, -30, 15, 11);
  sheen.addColorStop(0, "#fff");
  sheen.addColorStop(.32, tint);
  sheen.addColorStop(1, "#131944");
  ctx.fillStyle = sheen;
  ctx.beginPath();
  ctx.ellipse(0, 6, 19, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-15, 4);
  ctx.lineTo(-7, -15);
  ctx.lineTo(7, -15);
  ctx.lineTo(15, 4);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, -20, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function frame(now) {
  if (!game.busy) checkStandingPawns(now);
  ctx.drawImage(backdrop, 0, 0, 1000, 1000);
  const poses = snakes.map(snake => snakePose(snake, now));
  game.visibleTargets = { floor: game.floor, time: game.heldTargets?.time ?? now };
  poses.forEach((pose, i) => drawSnake(snakes[i], pose));
  poses.forEach(drawThreat);
  const occupiedTiles = new Map();
  for (const [i, cell] of game.positions.entries()) {
    if (level(cell) !== game.floor || game.slide?.player === i) continue;
    if (!occupiedTiles.has(cell) || i === game.turn) occupiedTiles.set(cell, i);
  }
  for (const [cell, player] of occupiedTiles) drawOccupiedTile(point(local(cell)), player);
  const glow = reducedMotion.matches ? .7 : .5 - .5 * Math.cos(now * Math.PI / 850);
  for (const cell of rewards.keys()) drawSpecialMarker(cell, glow);
  drawSpecialMarker(penaltyCell, glow, true);
  const groups = new Map();
  for (const cell of game.positions) groups.set(cell, (groups.get(cell) || 0) + 1);
  const occupied = new Map();
  game.positions.forEach((cell, i) => {
    if (level(cell) !== game.floor) return;
    const stack = occupied.get(cell) || 0;
    occupied.set(cell, stack + 1);
    const slide = game.slide?.player === i ? game.slide : null;
    const origin = point(local(slide?.origin ?? cell));
    const destination = slide ? point(local(slide.destination)) : origin;
    const progress = slide ? Math.max(0, Math.min(1, (now - slide.at) / slide.duration)) : 0;
    const t = progress * progress * (3 - 2 * progress);
    const x = lerp(origin.x, destination.x, t);
    const y = lerp(origin.y, destination.y, t);
    if (slide?.climbing) drawClimb(origin, destination, x, y, progress);
    if (slide?.falling && progress > 0) drawFall(x, y, progress);
    const count = slide ? 1 : groups.get(cell);
    const columns = Math.min(count, 5);
    const rows = Math.ceil(count / columns);
    const row = slide ? 0 : Math.floor(stack / columns);
    const inRow = Math.min(columns, count - row * columns);
    const column = slide ? 0 : stack % columns;
    const spacing = count > 4 ? 15 : 23;
    const size = count === 1 ? 1 : count > 4 ? .49 : .65;
    pawn(x + (column - (inRow - 1) / 2) * spacing, y + (row - (rows - 1) / 2) * spacing, i, size);
  });
  ctx.save();
  ctx.font = "bold 28px Tahoma";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = 5;
  ctx.strokeStyle = "#070b1c";
  ctx.fillStyle = "#eaf2ff";
  for (let cell = 1; cell <= 100; cell++) {
    const { x, y } = point(cell);
    const label = fa(game.floor * 100 + cell);
    ctx.strokeText(label, x, y);
    ctx.fillText(label, x, y);
  }
  ctx.restore();
  requestAnimationFrame(frame);
}

function drawSpecialMarker(cell, glow, penalty = false) {
  const { x, y } = point(cell);
  ctx.save();
  ctx.globalAlpha = .15 + glow * .65;
  ctx.strokeStyle = penalty ? "#ff829e" : "#df9fff";
  ctx.shadowColor = ctx.strokeStyle;
  ctx.shadowBlur = 7 + glow * 19;
  ctx.lineWidth = 2 + glow * 2;
  ctx.beginPath();
  ctx.roundRect(x - 43, y - 43, 86, 86, 10);
  ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.translate(x + 27, y + 26);
  ctx.fillStyle = penalty ? "#73243e" : "#53278d";
  ctx.strokeStyle = penalty ? "#ff9aae" : "#e4c0ff";
  ctx.shadowColor = ctx.strokeStyle;
  ctx.shadowBlur = 4 + glow * 19;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-15, -15, 30, 30, 7);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "#fff4ff";
  if (penalty) {
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(0, 3);
    ctx.moveTo(0, 6);
    ctx.lineTo(0, 8);
    ctx.stroke();
  } else {
    ctx.strokeRect(-8, -3, 16, 11);
    ctx.beginPath();
    ctx.moveTo(-10, -3);
    ctx.lineTo(10, -3);
    ctx.moveTo(0, -3);
    ctx.lineTo(0, 8);
    ctx.moveTo(0, -3);
    ctx.quadraticCurveTo(-11, -7, -6, -10);
    ctx.quadraticCurveTo(-3, -11, 0, -3);
    ctx.quadraticCurveTo(3, -11, 6, -10);
    ctx.quadraticCurveTo(11, -7, 0, -3);
    ctx.stroke();
  }
  ctx.restore();
}

function drawFall(x, y, progress) {
  ctx.save();
  ctx.strokeStyle = "#ffb95f";
  ctx.shadowColor = "#ff8b38";
  ctx.shadowBlur = 18;
  ctx.globalAlpha = 1 - progress * .65;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.ellipse(x, y + 10, 25 + progress * 13, 14 + progress * 9, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawOccupiedTile({ x, y }, player) {
  const tint = color(player);
  ctx.save();
  ctx.shadowColor = tint;
  ctx.shadowBlur = 18;
  ctx.strokeStyle = tint;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.roundRect(x - 36, y - 36, 72, 72, 9);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "#effaff";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.globalAlpha = .48;
  const light = ctx.createRadialGradient(x, y, 4, x, y, 49);
  light.addColorStop(0, "#f2fbff");
  light.addColorStop(.4, tint);
  light.addColorStop(1, "#243858");
  ctx.fillStyle = light;
  ctx.fill();
  ctx.restore();
}

function drawClimb(origin, destination, x, y, progress) {
  ctx.save();
  ctx.shadowColor = "#7efff4";
  ctx.shadowBlur = 15;
  ctx.lineCap = "round";
  ctx.strokeStyle = "#7efff4a8";
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(origin.x, origin.y);
  ctx.lineTo(x, y);
  ctx.stroke();
  ctx.fillStyle = "#edfffa";
  for (let i = 0; i < 10; i++) {
    const angle = i * Math.PI * 2 / 10 + progress * 5;
    const radius = 23 + 13 * Math.sin(progress * Math.PI);
    ctx.beginPath();
    ctx.arc(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, i % 2 ? 2 : 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = progress;
  ctx.strokeStyle = "#d8fff6";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(destination.x - 42, destination.y - 42, 84, 84, 12);
  ctx.stroke();
  ctx.restore();
}

const die = byId("die");
for (let value = 1; value <= 6; value++) {
  const face = document.createElement("span");
  const [x, y] = dieFaces[value];
  face.className = "die-face";
  face.setAttribute("aria-hidden", "true");
  face.style.transform = `rotateX(${x}deg) rotateY(${y}deg) translateZ(var(--die-depth))`;
  face.replaceChildren(...pips[value].map(index => {
    const pip = document.createElement("span");
    pip.className = "pip";
    pip.style.gridArea = `${Math.ceil(index / 3)} / ${(index - 1) % 3 + 1}`;
    return pip;
  }));
  die.append(face);
}

function dieRotation(value, turns = 0) {
  const [x, y] = dieFaces[value];
  return `rotateY(${turns - y}deg) rotateX(${turns - x}deg)`;
}

function showDie(value) {
  die.dataset.value = value;
  die.setAttribute("aria-label", `تاس: ${fa(value)}`);
  die.style.transform = dieRotation(value);
}

function showFloor(floor) {
  game.floor = floor;
  Array.from(byId("floors").children).forEach((button, i) => {
    button.setAttribute("aria-pressed", String(i === floor));
  });
}

function showPlayers() {
  byId("players").replaceChildren(...game.positions.map((cell, i) => {
    const player = document.createElement("div");
    const eliminated = game.eliminated.has(i);
    player.className = eliminated ? "player eliminated" : i === game.turn ? "player active" : "player";
    player.style.setProperty("--pawn", color(i));
    player.textContent = `${name(i)} · ${eliminated ? "حذف شد" : cell ? fa(cell) : "شروع"}`;
    return player;
  }));
}

function loadWins(count) {
  if (savedWins.has(count)) return savedWins.get(count);
  let stored;
  try {
    stored = JSON.parse(localStorage.getItem(scoreKey(count)));
  } catch {
    byId("standings-note").hidden = false;
  }
  const wins = Array.from({ length: count }, (_, i) => {
    const value = stored?.[i];
    return Number.isSafeInteger(value) && value >= 0 ? value : 0;
  });
  savedWins.set(count, wins);
  return wins;
}

function showStandings(wins) {
  byId("standings-title").textContent = `جدول بردها · ${fa(wins.length)} بازیکن`;
  const sorted = wins.map((count, player) => ({ count, player }));
  sorted.sort((a, b) => b.count - a.count || a.player - b.player);
  let rank = 1;
  byId("standings").replaceChildren(...sorted.map(({ count, player }, i) => {
    if (i > 0 && count !== sorted[i - 1].count) rank = i + 1;
    const row = document.createElement("tr");
    const cells = [fa(rank), name(player), fa(count)].map(text => {
      const cell = document.createElement("td");
      cell.textContent = text;
      return cell;
    });
    row.replaceChildren(...cells);
    return row;
  }));
}

function recordWin(current) {
  const wins = loadWins(current.positions.length);
  wins[current.turn]++;
  try {
    localStorage.setItem(scoreKey(wins.length), JSON.stringify(wins));
  } catch {
    byId("standings-note").hidden = false;
  }
  showStandings(wins);
}

function start() {
  if (rewardChoice) finishRewardChoice(null);
  for (const animation of die.getAnimations()) animation.cancel();
  const input = byId("count");
  const count = Math.min(24, Math.max(1, Math.trunc(input.valueAsNumber || 2)));
  input.value = count;
  const floors = Math.ceil(count / 2);
  game = { positions: Array(count).fill(0), eliminated: new Set(), last: floors * 100, floor: 0, turn: 0, started: performance.now(), busy: false, attack: null };
  for (const [i, button] of countButtons.entries()) {
    button.setAttribute("aria-pressed", String(count === i + 1));
  }
  for (const first of [1, 3, 5]) {
    byId(`preset-${first}`).setAttribute("aria-pressed", String(count === first || count === first + 1));
  }
  if (count > 6) byId("more-players").open = true;
  byId("board-size").textContent = `${fa(game.last)} خانه`;
  byId("floors").replaceChildren(...Array.from({ length: floors > 1 ? floors : 0 }, (_, i) => {
    const button = document.createElement("button");
    button.textContent = `${fa(i * 100 + 1)} تا ${fa((i + 1) * 100)}`;
    button.addEventListener("click", () => { if (!game.busy) showFloor(i); });
    return button;
  }));
  showFloor(0);
  showPlayers();
  showStandings(loadWins(count));
  showDie(1);
  byId("victory").hidden = true;
  byId("winner").textContent = "";
  byId("status").textContent = `نوبت ${name(0)}`;
  byId("roll").disabled = false;
}

function selectCount(count) {
  if (count === game.positions.length) return;
  byId("count").value = count;
  start();
}

const countButtons = Array.from({ length: 24 }, (_, i) => {
  const count = i + 1;
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = fa(count);
  button.setAttribute("aria-label", `${fa(count)} بازیکن`);
  button.addEventListener("click", () => selectCount(count));
  return button;
});

function move(cell, player = game.turn) {
  game.positions[player] = cell;
  showFloor(level(cell));
  showPlayers();
}

async function checkStandingPawns(now) {
  const current = game;
  const hits = [];
  for (const [player, cell] of current.positions.entries()) {
    if (!cell) continue;
    const floor = level(cell);
    const snake = snakes.find(item => item.targets[activeTarget(item, floor, now).index] === local(cell));
    if (snake) hits.push({ player, cell, snake, floor });
  }
  if (!hits.length) return;
  current.busy = true;
  byId("roll").disabled = true;
  const results = [];
  for (const { player, cell, snake, floor } of hits) {
    current.heldTargets = { floor, time: now };
    const result = await bite(current, cell, snake, player);
    if (result === null) return;
    results.push(`${name(player)}: ${result}`);
  }
  current.heldTargets = null;
  current.busy = false;
  byId("roll").disabled = false;
  byId("status").textContent = `${results.join("")}نوبت ${name(current.turn)}`;
}

async function roll() {
  if (game.busy) return;
  const current = game;
  current.busy = true;
  byId("roll").disabled = true;
  const value = Math.floor(Math.random() * 6) + 1;
  if (!reducedMotion.matches) {
    const animation = die.animate([
      { transform: dieRotation(Number(die.dataset.value)) },
      { transform: dieRotation(value, 360) }
    ], { duration: 540, easing: "cubic-bezier(.28,.65,.36,1)", fill: "forwards" });
    await animation.finished.catch(() => {});
    if (game !== current) return;
    animation.cancel();
  }
  showDie(value);
  const origin = current.positions[current.turn];
  const destination = origin + value;
  let result = "";
  if (destination <= current.last) {
    for (let cell = origin + 1; cell <= destination; cell++) {
      await pause(reducedMotion.matches && audio?.state !== "running" ? 20 : 95);
      if (game !== current) return;
      move(cell);
      playStep(cell);
    }
    if (destination === current.last) {
      finishGame(current, `${name(current.turn)} به خانهٔ ${fa(current.last)} رسید و برنده شد!`);
      return;
    }
    const floor = level(destination);
    const offset = 100 * floor;
    const tile = local(destination);
    const target = lockBiteTarget(destination);
    const ladder = ladders.find(([bottom]) => bottom === tile);
    if (target) {
      result = await bite(current, destination, target);
      if (result === null) return;
    } else if (ladder) {
      current.heldTargets = null;
      const top = offset + ladder[1];
      playClimbSound();
      if (!await slideTo(current, top, 820, true)) return;
      result = `صعود به خانهٔ ${fa(top)}. `;
      const snake = lockBiteTarget(top);
      if (snake) {
        const fall = await bite(current, top, snake);
        if (fall === null) return;
        result += fall;
      } else {
        result += await safeLanding(current, top);
      }
    } else {
      const reward = rewards.get(tile);
      if (reward) result = await useReward(current, destination, reward);
      else if (tile === penaltyCell) result = await applyRetreatPenalty(current, destination);
      else result = await safeLanding(current, destination);
      if (result === null) return;
    }
  } else {
    result = "برای رسیدن به خانهٔ آخر، عدد دقیق لازم است. ";
  }
  if (game !== current) return;
  current.heldTargets = null;
  do {
    current.turn = (current.turn + 1) % current.positions.length;
  } while (current.eliminated.has(current.turn));
  showPlayers();
  byId("status").textContent = `${result}نوبت ${name(current.turn)}`;
  current.busy = false;
  byId("roll").disabled = false;
}

function finishGame(current, message) {
  recordWin(current);
  byId("status").textContent = message;
  byId("winner").textContent = message;
  byId("victory").hidden = false;
  byId("next-round").focus();
  playVictory();
}

async function useReward(current, cell, reward) {
  current.heldTargets = null;
  if (reward.advance) {
    const target = Math.min(current.last, cell + reward.advance);
    await askReward("", `مهره‌ات ${fa(target - cell)} خانه جلو می‌رود!`);
    if (game !== current) return null;
    if (!await slideTo(current, target, 620, true)) return null;
    if (target === current.last) {
      finishGame(current, `${name(current.turn)} با جایزه به خانهٔ ${fa(target)} رسید و برنده شد!`);
      return null;
    }
    return `جایزه: ${fa(target - cell)} خانه جلو. `;
  }
  if (reward.kind === "eliminate") {
    const choices = current.positions.map((_, i) => i + 1)
      .filter(n => n !== current.turn + 1 && !current.eliminated.has(n - 1));
    if (!choices.length) {
      await askReward("", "جایزهٔ حذف بازیکن را گرفتی. بازیکن دیگری برای حذف وجود ندارد.");
      return game === current ? "بازیکن دیگری برای حذف باقی نمانده است. " : null;
    }
    const choice = await askReward("شمارهٔ بازیکن برای حذف", `شماره‌های مجاز: ${choices.map(fa).join("، ")}`, n => choices.includes(n));
    if (game !== current) return null;
    if (choice === null) return "جایزه رد شد. ";
    current.eliminated.add(choice - 1);
    current.positions[choice - 1] = 0;
    showPlayers();
    if (current.eliminated.size === current.positions.length - 1) {
      finishGame(current, `${name(current.turn)} آخرین بازیکن باقی‌مانده است و برنده شد!`);
      return null;
    }
    return `${name(choice - 1)} از این دور حذف شد. `;
  }
}

async function applyRetreatPenalty(current, cell) {
  current.heldTargets = null;
  const maximum = cell - 1;
  const distance = await askReward("مهره‌ات چند خانه عقب برود؟", `عددی از ${fa(1)} تا ${fa(maximum)} وارد کن.`, n => n >= 1 && n <= maximum, true);
  if (game !== current) return null;
  if (!await slideTo(current, cell - distance, 620)) return null;
  return `تنبیه: ${fa(distance)} خانه عقب. `;
}

function askReward(label, help, isAllowed, penalty = false) {
  const input = byId("reward-value");
  const apply = byId("reward-apply");
  const hasInput = Boolean(isAllowed);
  const popup = byId("reward-popup");
  popup.classList.toggle("penalty", penalty);
  byId("reward-title").textContent = penalty ? "تنبیه عقب‌گرد" : "جایزهٔ مخفی";
  byId("reward-label").textContent = label;
  byId("reward-label").hidden = !hasInput;
  byId("reward-help").textContent = help;
  byId("reward-error").textContent = "";
  input.value = "";
  input.hidden = !hasInput;
  byId("skip-reward").hidden = !hasInput || penalty;
  apply.textContent = hasInput ? "اعمال" : "ادامه";
  popup.hidden = false;
  (hasInput ? input : apply).focus();
  return new Promise(resolve => { rewardChoice = { resolve, isAllowed }; });
}

function finishRewardChoice(value) {
  if (!rewardChoice) return;
  const { resolve } = rewardChoice;
  rewardChoice = null;
  byId("reward-popup").hidden = true;
  resolve(value);
}

function lockBiteTarget(cell) {
  const floor = level(cell);
  const visible = game.visibleTargets;
  const time = visible?.floor === floor ? visible.time : performance.now();
  game.heldTargets = { floor, time };
  return snakes.find(snake => snake.targets[activeTarget(snake, floor, time).index] === local(cell));
}

async function safeLanding(current, cell) {
  if (!snakes.some(snake => snake.targets.includes(local(cell)))) return "";
  const message = `خانهٔ ${fa(cell)} فعلاً هدف نیش نیست.`;
  byId("status").textContent = message;
  await pause(500);
  if (game !== current) return "";
  return message + " ";
}

async function bite(current, cell, snake, player = current.turn) {
  const target = level(cell) * 100 + snake.tail;
  const animate = !reducedMotion.matches;
  const at = performance.now();
  current.attack = { snake, at, ...point(local(cell)) };
  playBite();
  playFallSound(animate ? .23 : .12);
  if (animate) {
    current.slide = { player, origin: cell, destination: target, duration: 720, at: at + 230, falling: true };
  }
  // The animation presents a fall that has already been committed.
  move(target, player);
  byId("status").textContent = `نیش مار در خانهٔ ${fa(cell)}! سقوط به خانهٔ ${fa(target)}.`;
  await pause(animate ? 950 : 320);
  if (game !== current) return null;
  current.attack = null;
  current.slide = null;
  return `سقوط به خانهٔ ${fa(target)}. `;
}

async function slideTo(current, destination, duration, climbing = false) {
  if (!reducedMotion.matches && level(destination) === current.floor) {
    current.slide = { player: current.turn, destination, duration, climbing, at: performance.now() };
    await pause(duration);
    if (game !== current) return false;
    current.slide = null;
  }
  move(destination);
  return true;
}

byId("restart").addEventListener("click", start);
byId("reward").addEventListener("submit", event => {
  event.preventDefault();
  if (!rewardChoice) return;
  if (!rewardChoice.isAllowed) {
    finishRewardChoice(true);
    return;
  }
  const digits = byId("reward-value").value.trim()
    .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x0660));
  const value = /^[0-9]+$/.test(digits) ? Number(digits) : NaN;
  if (!Number.isSafeInteger(value) || !rewardChoice.isAllowed(value)) {
    byId("reward-error").textContent = "یکی از گزینه‌های مجاز را وارد کن.";
    return;
  }
  finishRewardChoice(value);
});
byId("skip-reward").addEventListener("click", () => {
  if (!byId("skip-reward").hidden) finishRewardChoice(null);
});
byId("next-round").addEventListener("click", () => {
  byId("count").value = game.positions.length;
  start();
  byId("roll").focus();
});
byId("player-counts").replaceChildren(...countButtons.slice(0, 6));
byId("extra-counts").replaceChildren(...countButtons.slice(6));
for (const first of [1, 3, 5]) {
  byId(`preset-${first}`).addEventListener("click", () => {
    const count = game.positions.length;
    if (count !== first && count !== first + 1) selectCount(first);
  });
}
byId("roll").addEventListener("click", () => {
  enableAudio();
  roll();
});
const fullscreen = byId("fullscreen");
fullscreen.addEventListener("click", async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    byId("status").textContent = "برای تمام‌صفحه شدن، کلید F11 را بزن.";
  }
});
document.addEventListener("fullscreenchange", () => {
  const active = Boolean(document.fullscreenElement);
  fullscreen.textContent = active ? "خروج از تمام‌صفحه" : "تمام‌صفحه";
  fullscreen.setAttribute("aria-pressed", String(active));
});

function resizeBoard({ width, height }) {
  if (!width || !height) return;
  const density = Math.min(window.devicePixelRatio || 1, 2400 / Math.max(width, height));
  const pixelWidth = Math.max(1, Math.round(width * density));
  const pixelHeight = Math.max(1, Math.round(height * density));
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  ctx.setTransform(canvas.width / 1000, 0, 0, canvas.height / 1000, 0, 0);
}

const boardResize = new ResizeObserver(([entry]) => resizeBoard(entry.contentRect));
boardResize.observe(canvas);
drawBackdrop();
preview.addEventListener("load", () => {
  previewReady = true;
  document.documentElement.classList.add("preview-art");
  drawBackdrop();
});
preview.src = "snakes-and-ladders-preview-v5.png";
start();
requestAnimationFrame(frame);
