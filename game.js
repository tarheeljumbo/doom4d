// DOOM 4D — raycaster with ana/kata movement in a 4th spatial dimension
// W-axis: player moves between discrete map layers (Q=ana, E=kata)

const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const CW = canvas.width, CH = canvas.height;
const FOV = Math.PI / 2.8;     // ~64° horizontal
const MAX_DIST = 24;
const CELL = 1;                 // world units per grid cell

// ---------------------------------------------------------------------------
// Map data — each layer is a 2D string array, 0=empty, 1=wall
// Moving ana/kata transitions between these
// ---------------------------------------------------------------------------
const RAW_LAYERS = [
  // Layer 0 — open courtyard with pillars
  [
    "1111111111111111",
    "1000000000000001",
    "1001000000001001",
    "1000000000000001",
    "1000110000110001",
    "1000100000100001",
    "1000100000100001",
    "1000110000110001",
    "1000000000000001",
    "1001000000001001",
    "1000000000000001",
    "1000111101111001",
    "1000100000100001",
    "1000000000000001",
    "1000000000000001",
    "1111111111111111",
  ],
  // Layer 1 — narrow corridors
  [
    "1111111111111111",
    "1000000110000001",
    "1011110110111101",
    "1010000000000101",
    "1010111001110101",
    "1010100000010101",
    "1010100000010101",
    "1010111001110101",
    "1010000000000101",
    "1011110110111101",
    "1000000110000001",
    "1011110110111101",
    "1010000000000101",
    "1000000000000001",
    "1000000000000001",
    "1111111111111111",
  ],
  // Layer 2 — maze
  [
    "1111111111111111",
    "1000000000000001",
    "1011111111111101",
    "1010000000000101",
    "1010111111110101",
    "1010100000010101",
    "1010101010010101",
    "1010101010110101",
    "1010100000000101",
    "1010111111110101",
    "1010000000000101",
    "1011111111111101",
    "1000000000000001",
    "1000000000000001",
    "1000000000000001",
    "1111111111111111",
  ],
  // Layer 3 — large open room with central structure
  [
    "1111111111111111",
    "1000000000000001",
    "1000000000000001",
    "1000000000000001",
    "1000011111100001",
    "1000010000100001",
    "1000010000100001",
    "1000010000100001",
    "1000010000100001",
    "1000011111100001",
    "1000000000000001",
    "1000000000000001",
    "1000000000000001",
    "1000000000000001",
    "1000000000000001",
    "1111111111111111",
  ],
];

const MAP_W = 16, MAP_H = 16;
const NUM_LAYERS = RAW_LAYERS.length;

// Parse string layers into 2D number arrays
const maps = RAW_LAYERS.map(rows => rows.map(r => r.split('').map(Number)));

function wallAt(layer, gx, gy) {
  const li = ((Math.round(layer) % NUM_LAYERS) + NUM_LAYERS) % NUM_LAYERS;
  if (gx < 0 || gx >= MAP_W || gy < 0 || gy >= MAP_H) return 1;
  return maps[li][gy][gx];
}

// ---------------------------------------------------------------------------
// Per-layer visual theme: floor, ceiling, wall face colors
// ---------------------------------------------------------------------------
const THEMES = [
  { ceil: '#0d1a2e', floor: '#1a120a', wallX: '#8b2020', wallY: '#5c1515' }, // red/dungeon
  { ceil: '#0a1a1a', floor: '#0a1208', wallX: '#206050', wallY: '#154030' }, // teal/crypt
  { ceil: '#1a1a0d', floor: '#0d0a00', wallX: '#806020', wallY: '#604810' }, // gold/ruins
  { ceil: '#0d0a1a', floor: '#1a0a1a', wallX: '#502080', wallY: '#381560' }, // purple/void
];

// ---------------------------------------------------------------------------
// Player state
// ---------------------------------------------------------------------------
const player = {
  x: 2.5, y: 2.5,   // position in XY (2D map plane)
  w: 0,              // position in W (4th dimension, 0..NUM_LAYERS-1)
  angle: 0.3,        // looking direction in XY plane
  jumpZ: 0,          // current jump height (cosmetic only)
  jumpVel: 0,        // vertical velocity for jump
};

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
const keys = {};
let mouseDX = 0;
let locked = false;

document.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (e.code === 'Space') e.preventDefault();
});
document.addEventListener('keyup', e => { keys[e.code] = false; });

canvas.addEventListener('click', () => canvas.requestPointerLock());
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === canvas;
});
document.addEventListener('mousemove', e => {
  if (locked) mouseDX += e.movementX;
});

// ---------------------------------------------------------------------------
// Raycaster — DDA algorithm, one vertical strip per pixel column
// ---------------------------------------------------------------------------
function castRay(px, py, angle, layer) {
  const li = ((Math.round(layer) % NUM_LAYERS) + NUM_LAYERS) % NUM_LAYERS;
  const map = maps[li];

  const rdx = Math.cos(angle);
  const rdy = Math.sin(angle);

  let mx = Math.floor(px), my = Math.floor(py);
  const ddx = Math.abs(1 / rdx), ddy = Math.abs(1 / rdy);

  let stepX, stepY, sdx, sdy;
  if (rdx < 0) { stepX = -1; sdx = (px - mx) * ddx; }
  else          { stepX =  1; sdx = (mx + 1 - px) * ddx; }
  if (rdy < 0) { stepY = -1; sdy = (py - my) * ddy; }
  else          { stepY =  1; sdy = (my + 1 - py) * ddy; }

  let side = 0;
  for (let i = 0; i < MAX_DIST * 2; i++) {
    if (sdx < sdy) { sdx += ddx; mx += stepX; side = 0; }
    else           { sdy += ddy; my += stepY; side = 1; }
    if (mx < 0 || mx >= MAP_W || my < 0 || my >= MAP_H || map[my][mx] > 0) break;
  }

  const dist = side === 0 ? sdx - ddx : sdy - ddy;
  return { dist: Math.max(dist, 0.05), side };
}

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------
const imageData = ctx.createImageData(CW, CH);
const pixels = imageData.data;

function hexToRgb(hex) {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

// Cache theme RGB values
const themeRgb = THEMES.map(t => ({
  ceil:  hexToRgb(t.ceil),
  floor: hexToRgb(t.floor),
  wallX: hexToRgb(t.wallX),
  wallY: hexToRgb(t.wallY),
}));

function setPixel(x, y, r, g, b) {
  const i = (y * CW + x) * 4;
  pixels[i]   = r;
  pixels[i+1] = g;
  pixels[i+2] = b;
  pixels[i+3] = 255;
}

function renderScene() {
  const li = ((Math.round(player.w) % NUM_LAYERS) + NUM_LAYERS) % NUM_LAYERS;
  const theme = themeRgb[li];

  // Camera pitch offset from jump (shifts horizon up/down)
  const pitchOffset = Math.round(player.jumpZ * 60);
  const horizon = Math.floor(CH / 2) + pitchOffset;

  for (let x = 0; x < CW; x++) {
    const rayAngle = player.angle - FOV / 2 + (x / CW) * FOV;
    const { dist, side } = castRay(player.x, player.y, rayAngle, player.w);

    // Fish-eye correction
    const corrDist = dist * Math.cos(rayAngle - player.angle);
    const wallH = Math.floor(CH / corrDist);
    const wallTop    = Math.max(0,  horizon - Math.floor(wallH / 2));
    const wallBottom = Math.min(CH, horizon + Math.floor(wallH / 2));

    const baseRgb = side === 0 ? theme.wallX : theme.wallY;
    const shade = Math.max(0.08, 1 - corrDist / MAX_DIST);
    const wr = Math.round(baseRgb[0] * shade);
    const wg = Math.round(baseRgb[1] * shade);
    const wb = Math.round(baseRgb[2] * shade);

    for (let y = 0; y < CH; y++) {
      if (y < wallTop) {
        // Ceiling — gradient toward horizon
        const t = y / horizon;
        setPixel(x, y, Math.round(theme.ceil[0] * t), Math.round(theme.ceil[1] * t), Math.round(theme.ceil[2] * t));
      } else if (y >= wallBottom) {
        // Floor — gradient away from horizon
        const t = (y - horizon) / (CH - horizon);
        const s = 0.15 + 0.5 * t;
        setPixel(x, y, Math.round(theme.floor[0] * s), Math.round(theme.floor[1] * s), Math.round(theme.floor[2] * s));
      } else {
        // Wall
        setPixel(x, y, wr, wg, wb);
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);
}

function renderHud() {
  const li = ((Math.round(player.w) % NUM_LAYERS) + NUM_LAYERS) % NUM_LAYERS;

  // W-layer bar at bottom
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0, CH - 28, CW, 28);

  const barW = Math.floor(CW / NUM_LAYERS);
  for (let i = 0; i < NUM_LAYERS; i++) {
    const active = i === li;
    ctx.fillStyle = active ? THEMES[i].wallX : '#333';
    ctx.fillRect(i * barW + 1, CH - 24, barW - 2, 20);
    ctx.fillStyle = active ? '#fff' : '#666';
    ctx.font = '11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`W${i}`, i * barW + barW / 2, CH - 8);
  }

  // Transition progress indicator (how far from integer)
  const frac = Math.abs(player.w - Math.round(player.w));
  if (frac > 0.02) {
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(0, CH - 29, CW * (0.5 + frac), 2);
  }

  // Minimap (top-right)
  const S = 5, mm = 6;
  const ox = CW - MAP_W * S - mm, oy = mm;
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(ox - 1, oy - 1, MAP_W * S + 2, MAP_H * S + 2);

  const map = maps[li];
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      ctx.fillStyle = map[y][x] ? '#555' : '#111';
      ctx.fillRect(ox + x * S, oy + y * S, S - 1, S - 1);
    }
  }

  // Player dot + direction
  const px = ox + player.x * S, py = oy + player.y * S;
  ctx.fillStyle = '#ff0';
  ctx.fillRect(px - 2, py - 2, 4, 4);
  ctx.strokeStyle = '#ff0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(px + Math.cos(player.angle) * S * 1.5, py + Math.sin(player.angle) * S * 1.5);
  ctx.stroke();

  // Crosshair
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.lineWidth = 1;
  const cx = CW / 2, cy = CH / 2;
  ctx.beginPath(); ctx.moveTo(cx - 8, cy); ctx.lineTo(cx + 8, cy); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx, cy - 8); ctx.lineTo(cx, cy + 8); ctx.stroke();
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------
const MOVE_SPEED = 3.5;
const ROT_SPEED  = 1.8;
const W_SPEED    = 2.0;   // ana/kata speed (W units per second)
const JUMP_VEL   = 3.5;
const GRAVITY    = 10;

let lastTime = 0;

function update(dt) {
  // Mouse look
  player.angle += mouseDX * 0.0018;
  mouseDX = 0;

  // Keyboard turn (fallback / gamepad-style)
  if (keys['ArrowLeft'])  player.angle -= ROT_SPEED * dt;
  if (keys['ArrowRight']) player.angle += ROT_SPEED * dt;

  // WASD movement in XY
  let mx = 0, my = 0;
  if (keys['KeyW']) { mx += Math.cos(player.angle); my += Math.sin(player.angle); }
  if (keys['KeyS']) { mx -= Math.cos(player.angle); my -= Math.sin(player.angle); }
  if (keys['KeyA']) { mx += Math.cos(player.angle - Math.PI / 2); my += Math.sin(player.angle - Math.PI / 2); }
  if (keys['KeyD']) { mx += Math.cos(player.angle + Math.PI / 2); my += Math.sin(player.angle + Math.PI / 2); }

  const len = Math.hypot(mx, my);
  if (len > 0) { mx /= len; my /= len; }

  const nx = player.x + mx * MOVE_SPEED * dt;
  const ny = player.y + my * MOVE_SPEED * dt;
  const margin = 0.25;
  if (!wallAt(player.w, Math.floor(nx + Math.sign(mx) * margin), Math.floor(player.y))) player.x = nx;
  if (!wallAt(player.w, Math.floor(player.x), Math.floor(ny + Math.sign(my) * margin))) player.y = ny;

  // Ana / kata (Q/E) — move in 4th dimension
  if (keys['KeyQ']) player.w -= W_SPEED * dt;
  if (keys['KeyE']) player.w += W_SPEED * dt;
  player.w = Math.max(0, Math.min(NUM_LAYERS - 1, player.w));

  // Jump (cosmetic — shifts camera horizon)
  if (keys['Space'] && player.jumpZ < 0.01 && player.jumpVel <= 0) {
    player.jumpVel = JUMP_VEL;
  }
  if (player.jumpZ > 0 || player.jumpVel > 0) {
    player.jumpVel -= GRAVITY * dt;
    player.jumpZ = Math.max(0, player.jumpZ + player.jumpVel * dt);
    if (player.jumpZ === 0) player.jumpVel = 0;
  }
}

// ---------------------------------------------------------------------------
// Game loop
// ---------------------------------------------------------------------------
function loop(ts) {
  const dt = Math.min((ts - lastTime) / 1000, 0.05);
  lastTime = ts;
  update(dt);
  renderScene();
  renderHud();
  requestAnimationFrame(loop);
}

requestAnimationFrame(ts => { lastTime = ts; requestAnimationFrame(loop); });
