// ===============================
//  NetRunner: Network Explorer (2.5D)
// ===============================

window.GameLogic = (function () {
  "use strict";

  const WORLD = Object.freeze({
    width: 3200,
    height: 2400,
    padding: 260,
  });

  const BLOCK_STYLE_MAP = Object.freeze({
    GET: { color: "#00bfff", label: "GET", shape: "square" },
    POST: { color: "#ff2b4a", label: "POST", shape: "square" },
    PUT: { color: "#ff8c2b", label: "PUT", shape: "square" },
    PATCH: { color: "#ff8c2b", label: "PATCH", shape: "square" },
    DELETE: { color: "#ff6f61", label: "DEL", shape: "square" },
    HEAD: { color: "#36b5ff", label: "HEAD", shape: "square" },
    OPTIONS: { color: "#4dd4ff", label: "OPT", shape: "square" },
    SCRIPT: { color: "#ffe066", label: "JS", shape: "triangle" },
    STYLESHEET: { color: "#7df6ff", label: "CSS", shape: "diamond" },
    IMAGE: { color: "#f48fb1", label: "IMG", shape: "circle" },
    MEDIA: { color: "#ff6f91", label: "MED", shape: "circle" },
    FONT: { color: "#c4a6ff", label: "FNT", shape: "diamond" },
    HTML: { color: "#ffa45b", label: "HTML", shape: "square" },
    JSON: { color: "#50ffb7", label: "JSON", shape: "square" },
    XML: { color: "#8df8ff", label: "XML", shape: "hex" },
    XHR: { color: "#ffb347", label: "XHR", shape: "hex" },
    FETCH: { color: "#ffb347", label: "FETCH", shape: "hex" },
    WEBSOCKET: { color: "#ab47bc", label: "WS", shape: "hex" },
    GRAPHQL: { color: "#ff80ab", label: "GQL", shape: "hex" },
    DATA: { color: "#46d6ff", label: "DATA", shape: "square" },
    OTHER: { color: "#ffffff", label: "NET", shape: "square" },
  });

  const PERSPECTIVE = Object.freeze({
    maxScale: 1.18,
    minScale: 0.34,
    horizontal: 0.72,
    vertical: 0.32,
    depthNear: -520,
    depthFar: 980,
  });

  const MAX_BLOCKS = 220;
  const MIN_BLOCK_DISTANCE = 420;
  const SPAWN_ATTEMPTS = 64;
  const BLOCK_BASE_SIZE = 46;
  const PLAYER_RADIUS = 18;
  const SEEN_REQUEST_LIMIT = 600;
  const SEEN_REQUEST_TTL = 120000;
  const STAR_LAYER_CONFIGS = Object.freeze([
    {
      count: 140,
      parallax: 0.12,
      minSize: 0.7,
      maxSize: 1.6,
      baseAlpha: 0.75,
      twinkleSpeed: 1.25,
      color: "#d8f6ff",
    },
    {
      count: 210,
      parallax: 0.07,
      minSize: 0.4,
      maxSize: 1.1,
      baseAlpha: 0.55,
      twinkleSpeed: 0.8,
      color: "#9fd4ff",
    },
    {
      count: 260,
      parallax: 0.03,
      minSize: 0.3,
      maxSize: 0.8,
      baseAlpha: 0.38,
      twinkleSpeed: 0.45,
      color: "#748eff",
    },
  ]);

  let canvas = null;
  let ctx = null;
  let player = null;
  let camera = null;
  let world = null;
  let blocks = [];
  let hoveredBlock = null;
  let activePopup = null;
  let pointer = { x: 0, y: 0, active: false };
  let keys = Object.create(null);
  let lastFrameTime = performance.now();
  let gridPulse = 0;
  let blockIdCounter = 0;
  let listenersAttached = false;
  const seenRequests = new Map();
  const seenRequestQueue = [];
  const starfield = {
    layers: [],
    pulse: 0,
  };
  // No sprite sheet; player rendered as neon glyph.

  class Block {
    constructor({ id, type, url, detail, summary }) {
      const position = findSpawnPosition();
      this.id = ++blockIdCounter;
      this.requestId = id || null;
      this.type = type;
      this.url = url || "";
      this.detail = detail || "";
      this.summary = summary || null;
      this.x = position.x;
      this.y = position.y;
      this.z = position.z;
      this.floatClock = Math.random() * Math.PI * 2;
      const style = getBlockStyle(type);
      this.color = style.color;
      this.shape = style.shape;
      this.label = (style.label || type || "").toString().slice(0, 6).toUpperCase();
      this.style = style;
      this.createdAt = performance.now();
      this.lastScreen = { visible: false };
    }

    update(dt) {
      this.floatClock += dt * 1.6;
    }

    draw() {
      const floatOffset = Math.sin(this.floatClock) * 12;
      const projection = projectPoint(this.x, this.y, this.z + floatOffset);

      if (!projection.visible) {
        this.lastScreen = { visible: false };
        return;
      }

      const size = BLOCK_BASE_SIZE;
      const screenSize = size * projection.scale;
      this.lastScreen = {
        visible: true,
        x: projection.x,
        y: projection.y,
        size: screenSize,
        depth: projection.depthNorm,
        alpha: projection.alpha,
        left: projection.x - screenSize / 2,
        right: projection.x + screenSize / 2,
        top: projection.y - screenSize / 2,
        bottom: projection.y + screenSize / 2,
      };

      ctx.save();
      ctx.translate(projection.x, projection.y);
      ctx.scale(projection.scale, projection.scale);

      const gradient = createBlockGradient(ctx, this.color, this.shape, size);

      ctx.globalAlpha = projection.alpha;
      ctx.fillStyle = gradient;
      traceBlockShapePath(this.shape, size);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = colorWithAlpha("#ffffff", 0.18);
      ctx.fill();

      ctx.shadowBlur = 26;
      ctx.shadowColor = this.color;
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = colorWithAlpha(this.color, 0.45);
      ctx.stroke();
      ctx.shadowBlur = 0;

      ctx.globalAlpha = 1;
      ctx.fillStyle = "#06121d";
      const fontSize = this.shape === "triangle" || this.shape === "diamond" ? 12 : 13;
      ctx.font = `bold ${fontSize}px monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(this.label, 0, 0);

      ctx.restore();
    }
  }

  function init(c, context) {
    canvas = c;
    ctx = context;
    if (!canvas || !ctx) {
      console.warn("GameLogic init skipped: canvas/context missing.");
      return;
    }

    world = { ...WORLD };
    player = {
      x: world.width / 2,
      y: world.height * 0.45,
      speed: 320,
      radius: PLAYER_RADIUS,
    };
    camera = {
      x: player.x,
      y: player.y - 120,
      smoothing: 0.085,
    };

    handleResize();
    attachListeners();

    blocks = [];
    seenRequests.clear();
    seenRequestQueue.length = 0;
    hoveredBlock = null;
    activePopup = null;
    pointer = { x: canvas.width / 2, y: canvas.height / 2, active: false };
    keys = Object.create(null);
    blockIdCounter = 0;

    lastFrameTime = performance.now();
    generateStarfield();
    console.log("🧠 GameLogic initialized");
  }

  function attachListeners() {
    if (!canvas || listenersAttached) return;

    canvas.setAttribute("tabindex", "0");

    window.addEventListener("resize", handleResize);
    canvas.addEventListener("mousemove", onPointerMove);
    canvas.addEventListener("mouseleave", onPointerLeave);
    canvas.addEventListener("click", onCanvasClick);
    canvas.addEventListener("keydown", onKeyDown);
    canvas.addEventListener("keyup", onKeyUp);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    listenersAttached = true;
  }

  function handleResize() {
    if (!canvas) return;
    const { clientWidth, clientHeight } = canvas;
    if (clientWidth === 0 || clientHeight === 0) return;
    canvas.width = clientWidth;
    canvas.height = clientHeight;
    if (!pointer.active) {
      pointer.x = canvas.width / 2;
      pointer.y = canvas.height / 2;
    }
  }

  function generateStarfield() {
    starfield.layers = STAR_LAYER_CONFIGS.map((config) => {
      const stars = [];
      for (let i = 0; i < config.count; i += 1) {
        stars.push({
          x: Math.random(),
          y: Math.random(),
          size: randomBetween(config.minSize, config.maxSize),
          baseAlpha: randomBetween(config.baseAlpha * 0.6, config.baseAlpha),
          twinkleOffset: Math.random() * Math.PI * 2,
          twinkleAmplitude: randomBetween(0.55, 1),
        });
      }
      return { ...config, stars };
    });
    starfield.pulse = Math.random() * Math.PI * 2;
  }

  function addBlock(raw, meta = {}) {
    if (!ctx) return;

    const normalized = normalizeRequest(raw, meta);
    if (!normalized) return;

    const dedupKey = getDedupKey(normalized);
    if (dedupKey) {
      const now = performance.now();
      pruneSeenRequests(now);
      if (seenRequests.has(dedupKey)) return;
      seenRequests.set(dedupKey, now);
      seenRequestQueue.push({ key: dedupKey, time: now });
    }

    const block = new Block(normalized);
    blocks.push(block);

    if (blocks.length > MAX_BLOCKS) {
      blocks.splice(0, blocks.length - MAX_BLOCKS);
    }
  }

  function reset() {
    blocks = [];
    hoveredBlock = null;
    activePopup = null;
    pointer = {
      x: canvas ? canvas.width / 2 : 0,
      y: canvas ? canvas.height / 2 : 0,
      active: false,
    };
    keys = Object.create(null);
    seenRequests.clear();
    seenRequestQueue.length = 0;
    blockIdCounter = 0;
    gridPulse = 0;
    lastFrameTime = performance.now();

    if (world && player) {
      player.x = world.width / 2;
      player.y = world.height * 0.45;
    }

    if (camera && player) {
      camera.x = player.x;
      camera.y = player.y - 120;
    }

    generateStarfield();
  }

  function update() {
    if (!ctx) return;

    const now = performance.now();
    const dt = Math.min((now - lastFrameTime) / 1000, 0.12);
    lastFrameTime = now;

    updatePlayer(dt);
    updateBlocks(dt);
    updateCamera(dt);
    detectHoveredBlock();
    drawScene(dt);
  }

  function updatePlayer(dt) {
    let dx = 0;
    let dy = 0;
    if (keys.KeyW || keys.ArrowUp) dy += 1;
    if (keys.KeyS || keys.ArrowDown) dy -= 1;
    if (keys.KeyA || keys.ArrowLeft) dx -= 1;
    if (keys.KeyD || keys.ArrowRight) dx += 1;

    if (dx !== 0 || dy !== 0) {
      const length = Math.hypot(dx, dy) || 1;
      const runBoost = keys.ShiftLeft || keys.ShiftRight ? 1.35 : 1;
      const velocity = (player.speed * runBoost) / length;
      player.x += dx * velocity * dt;
      player.y += dy * velocity * dt;
    }

    player.x = clamp(player.x, world.padding, world.width - world.padding);
    player.y = clamp(player.y, world.padding, world.height - world.padding);
  }

  function updateBlocks(dt) {
    gridPulse = (gridPulse + dt * 0.55) % 1;
    starfield.pulse = (starfield.pulse + dt * 0.9) % (Math.PI * 2);
    for (const block of blocks) {
      block.update(dt);
    }

    if (activePopup && activePopup.ttl !== Infinity) {
      activePopup.ttl -= dt;
      if (activePopup.ttl <= 0) activePopup = null;
    }
  }

  function updateCamera(dt) {
    const targetX = player.x + (pointer.active ? (pointer.x - canvas.width / 2) * 0.04 : 0);
    const targetY = player.y - 160;
    camera.x += (targetX - camera.x) * camera.smoothing * (dt * 60);
    camera.y += (targetY - camera.y) * camera.smoothing * (dt * 60);
  }

  function drawScene() {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    drawBackground();
    drawGrid();
    drawBlocks();
    drawPlayer();
    if (hoveredBlock) {
      drawHoveredHighlight(hoveredBlock);
    }
    renderHUD();
    if (hoveredBlock) {
      renderTooltip(hoveredBlock, pointer.x, pointer.y);
    }
    if (activePopup) {
      renderPopup(activePopup);
    }

    ctx.restore();
  }

  function drawBackground() {
    drawSkyGradient();
    drawStarfield();
    drawNebulaVeil();
    drawHorizonGlow();
  }

  function drawSkyGradient() {
    const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
    gradient.addColorStop(0, "#070d36");
    gradient.addColorStop(0.35, "#0a134a");
    gradient.addColorStop(0.68, "#050620");
    gradient.addColorStop(1, "#01020c");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  function drawStarfield() {
    if (!starfield.layers.length) return;
    const camX = camera ? camera.x : 0;
    const camY = camera ? camera.y : 0;
    const worldWidth = world ? world.width : canvas.width;
    const worldHeight = world ? world.height : canvas.height;
    ctx.save();
    ctx.globalCompositeOperation = "screen";

    for (const layer of starfield.layers) {
      const offsetX = ((camX * layer.parallax) / worldWidth) % 1;
      const offsetY = ((camY * layer.parallax) / worldHeight) % 1;
      const color = hexToRgb(layer.color);

      for (const star of layer.stars) {
        let sx = star.x - offsetX;
        let sy = star.y - offsetY;
        sx = sx - Math.floor(sx);
        sy = sy - Math.floor(sy);

        const screenX = sx * canvas.width;
        const screenY = sy * canvas.height;
        if (
          screenX < -5 ||
          screenX > canvas.width + 5 ||
          screenY < -5 ||
          screenY > canvas.height + 5
        ) {
          continue;
        }

        const twinklePhase =
          starfield.pulse * layer.twinkleSpeed + star.twinkleOffset;
        const twinkle =
          0.6 + 0.4 * Math.sin(twinklePhase) * star.twinkleAmplitude;
        const alpha = clamp(star.baseAlpha * twinkle, 0.05, 1);

        ctx.fillStyle = `rgba(${color.r}, ${color.g}, ${color.b}, ${alpha})`;
        ctx.beginPath();
        ctx.arc(screenX, screenY, star.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  function drawNebulaVeil() {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";

    const nebula = ctx.createRadialGradient(
      canvas.width * 0.28,
      canvas.height * 0.32,
      canvas.width * 0.05,
      canvas.width * 0.28,
      canvas.height * 0.35,
      canvas.width * 0.38
    );
    nebula.addColorStop(0, "rgba(90, 160, 255, 0.25)");
    nebula.addColorStop(0.45, "rgba(120, 120, 255, 0.18)");
    nebula.addColorStop(1, "rgba(0, 0, 0, 0)");

    ctx.fillStyle = nebula;
    ctx.beginPath();
    ctx.ellipse(
      canvas.width * 0.32,
      canvas.height * 0.38,
      canvas.width * 0.46,
      canvas.height * 0.32,
      Math.PI / 8,
      0,
      Math.PI * 2
    );
    ctx.fill();

    const aurora = ctx.createLinearGradient(
      0,
      canvas.height * 0.55,
      canvas.width,
      canvas.height * 0.65
    );
    aurora.addColorStop(0, "rgba(0, 140, 255, 0.05)");
    aurora.addColorStop(0.4, "rgba(0, 255, 220, 0.1)");
    aurora.addColorStop(0.7, "rgba(0, 120, 255, 0.08)");
    aurora.addColorStop(1, "rgba(0, 180, 255, 0.05)");

    ctx.fillStyle = aurora;
    ctx.fillRect(0, canvas.height * 0.5, canvas.width, canvas.height * 0.3);
    ctx.restore();
  }

  function drawHorizonGlow() {
    const pulse = 0.06 + Math.sin(gridPulse * Math.PI * 2) * 0.035;
    const glow = ctx.createLinearGradient(
      0,
      canvas.height * 0.72,
      0,
      canvas.height
    );
    glow.addColorStop(0, "rgba(0, 60, 90, 0)");
    glow.addColorStop(0.4, `rgba(0, 120, 160, ${0.14 + pulse * 0.8})`);
    glow.addColorStop(1, "rgba(0, 60, 90, 0.42)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, canvas.height * 0.65, canvas.width, canvas.height * 0.35);

    const disk = ctx.createRadialGradient(
      canvas.width / 2,
      canvas.height * 0.92,
      canvas.width * 0.15,
      canvas.width / 2,
      canvas.height * 0.92,
      canvas.width * 0.65
    );
    disk.addColorStop(0, `rgba(0, 255, 220, ${0.1 + pulse})`);
    disk.addColorStop(1, "rgba(0, 255, 220, 0)");
    ctx.beginPath();
    ctx.fillStyle = disk;
    ctx.ellipse(
      canvas.width / 2,
      canvas.height * 0.9,
      canvas.width * 0.75,
      canvas.height * 0.32,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  function drawGrid() {
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height * 0.72);
    ctx.transform(1, 0.4, 0, 1, 0, 0);

    const spacing = 90;
    const gridWidth = canvas.width * 2.4;
    const gridHeight = canvas.height * 1.6;
    const offsetX = ((-camera.x * 0.7) % spacing) - spacing;
    const offsetY = ((-camera.y * 0.35) % spacing) - spacing;

    ctx.lineWidth = 0.6;
    ctx.strokeStyle = colorWithAlpha("#20ffd4", 0.18);

    for (let x = offsetX; x <= gridWidth; x += spacing) {
      ctx.beginPath();
      ctx.moveTo(x, -gridHeight);
      ctx.lineTo(x, gridHeight);
      ctx.stroke();
    }

    for (let y = offsetY; y <= gridHeight; y += spacing) {
      ctx.beginPath();
      ctx.moveTo(-gridWidth, y);
      ctx.lineTo(gridWidth, y);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawBlocks() {
    const ordered = [...blocks].sort((a, b) => a.y - b.y);
    for (const block of ordered) {
      block.draw();
    }
  }

  function drawHoveredHighlight(block) {
    const screen = block.lastScreen;
    if (!screen || !screen.visible) return;

    ctx.save();
    ctx.shadowColor = block.color;
    ctx.shadowBlur = 28;
    ctx.strokeStyle = colorWithAlpha(block.color, 0.9);
    ctx.lineWidth = 2.4;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    const size = screen.size * 0.6;
    ctx.arc(screen.x, screen.y, size, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function drawPlayer() {
    const projection = projectPoint(player.x, player.y, 28);
    if (!projection.visible) return;

    ctx.save();
    ctx.translate(projection.x, projection.y);
    ctx.scale(projection.scale, projection.scale);

    const radius = player.radius * 1.1;
    ctx.shadowColor = "#0ff";
    ctx.shadowBlur = 25;
    ctx.fillStyle = colorWithAlpha("#14f7ff", 0.82);
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = colorWithAlpha("#ffffff", 0.8);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2;
    ctx.strokeStyle = colorWithAlpha("#0ff", 0.7);
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.6, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  function renderHUD() {
    ctx.save();
    ctx.fillStyle = "#00ff9d";
    ctx.font = "16px 'Share Tech Mono', monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("// NETRUNNER EXPLORER //", 18, 18);

    ctx.fillStyle = "#58ffa4";
    ctx.font = "12px monospace";
    ctx.fillText(`Requests detected: ${blocks.length}`, 18, 42);
    ctx.fillText(`Runner position: ${Math.round(player.x)}, ${Math.round(player.y)}`, 18, 58);

    ctx.fillStyle = "#2affff";
    ctx.fillText("WASD / ▲▼◄► to move, Shift to boost", 18, 78);

    const topCategories = getTopCategoryCounts(4);
    if (topCategories.length > 0) {
      ctx.font = "11px monospace";
      let y = 98;
      ctx.fillStyle = "#7dfff4";
      ctx.fillText("Top traffic:", 18, y);
      y += 14;
      for (const entry of topCategories) {
        ctx.fillStyle = colorWithAlpha(entry.style.color, 0.9);
        ctx.fillText(`${entry.style.label}: ${entry.count}`, 28, y);
        y += 14;
      }
    }

    ctx.restore();
  }

  function renderTooltip(block, mouseX, mouseY) {
    const screen = block.lastScreen;
    if (!screen || !screen.visible) return;

    ctx.save();
    ctx.font = "12px monospace";
    const maxWidth = Math.min(320, canvas.width * 0.5);
    const url = block.url || "(no url)";
    const lines = wrapText(url, maxWidth - 24, ctx.font);
    const style = getBlockStyle(block.type);
    const detailLines = block.detail
      ? wrapText(block.detail, maxWidth - 24, ctx.font)
      : [];
    const title = `${style.label} request`;
    const allLines = detailLines.length
      ? [title, ...detailLines, ...lines]
      : [title, ...lines];
    const width = Math.max(...allLines.map((line) => ctx.measureText(line).width)) + 24;
    const lineHeight = 16;
    const height = lineHeight * allLines.length + 16;

    let x = mouseX + 18;
    let y = mouseY + 20;
    if (x + width > canvas.width - 12) x = canvas.width - width - 12;
    if (y + height > canvas.height - 12) y = canvas.height - height - 12;

    ctx.fillStyle = colorWithAlpha("#000000", 0.8);
    drawRoundedRect(x, y, width, height, 8);
    ctx.fill();

    ctx.strokeStyle = colorWithAlpha(block.color, 0.75);
    ctx.lineWidth = 1.1;
    ctx.stroke();

    ctx.shadowColor = block.color;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(screen.x, screen.y);
    ctx.lineTo(x + width / 2, y);
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    let offsetY = y + 8;
    for (let i = 0; i < allLines.length; i += 1) {
      const line = allLines[i];
      if (i === 0) {
        ctx.fillStyle = "#aef8ff";
      } else if (detailLines.length && i <= detailLines.length) {
        ctx.fillStyle = "#ffffff";
      } else {
        ctx.fillStyle = "#e5faff";
      }
      ctx.fillText(line, x + 12, offsetY);
      offsetY += lineHeight;
    }

    ctx.restore();
  }

  function renderPopup(popup) {
    const block = popup.block;
    if (!block || !block.lastScreen.visible) return;

    const screen = block.lastScreen;
    const style = getBlockStyle(block.type);
    const title = `${style.label} // Signal`;
    const body = block.url || "(no url captured)";
    const detail = block.detail;

    ctx.save();
    ctx.font = "13px monospace";
    const maxWidth = Math.min(canvas.width * 0.48, 360);
    const contentLines = [title, ...wrapText(body, maxWidth - 24, ctx.font)];
    if (detail) {
      contentLines.push("");
      for (const extraLine of wrapText(detail, maxWidth - 24, ctx.font)) {
        contentLines.push(extraLine);
      }
    }

    const width = Math.max(...contentLines.map((line) => ctx.measureText(line).width)) + 24;
    const lineHeight = 18;
    const height = contentLines.length * lineHeight + 20;

    let x = screen.x + 24;
    let y = screen.y - height - screen.size * 0.4;

    if (x + width > canvas.width - 16) x = canvas.width - width - 16;
    if (y < 16) y = 16;

    const gradient = ctx.createLinearGradient(x, y, x, y + height);
    gradient.addColorStop(0, colorWithAlpha(block.color, 0.28));
    gradient.addColorStop(1, colorWithAlpha("#000000", 0.85));

    ctx.fillStyle = gradient;
    drawRoundedRect(x, y, width, height, 10);
    ctx.fill();

    ctx.strokeStyle = colorWithAlpha(block.color, 0.8);
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    let offsetY = y + 10;
    for (let i = 0; i < contentLines.length; i += 1) {
      const line = contentLines[i];
      if (i === 0) {
        ctx.fillStyle = "#b4ffe3";
        ctx.fillText(line, x + 12, offsetY);
        ctx.fillStyle = "#ffffff";
      } else {
        ctx.fillText(line, x + 12, offsetY);
      }
      offsetY += lineHeight;
    }

    ctx.restore();
  }

  function detectHoveredBlock() {
    if (!pointer.active) {
      hoveredBlock = null;
      return;
    }

    const pointerX = pointer.x;
    const pointerY = pointer.y;
    hoveredBlock = null;

    for (let i = blocks.length - 1; i >= 0; i -= 1) {
      const block = blocks[i];
      const screen = block.lastScreen;
      if (!screen || !screen.visible) continue;
      if (
        pointerX >= screen.left &&
        pointerX <= screen.right &&
        pointerY >= screen.top &&
        pointerY <= screen.bottom
      ) {
        hoveredBlock = block;
        break;
      }
    }
  }

  function onPointerMove(evt) {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    pointer.x = evt.clientX - rect.left;
    pointer.y = evt.clientY - rect.top;
    pointer.active = true;
  }

  function onPointerLeave() {
    pointer.active = false;
    hoveredBlock = null;
  }

  function onCanvasClick() {
    if (!hoveredBlock) return;
    logBlockSelection(hoveredBlock);
    activePopup = {
      block: hoveredBlock,
      ttl: 6.5,
    };
  }

  function onKeyDown(evt) {
    keys[evt.code] = true;
    if (
      evt.code === "ArrowUp" ||
      evt.code === "ArrowDown" ||
      evt.code === "ArrowLeft" ||
      evt.code === "ArrowRight" ||
      evt.code === "KeyW" ||
      evt.code === "KeyA" ||
      evt.code === "KeyS" ||
      evt.code === "KeyD"
    ) {
      evt.preventDefault();
    }
  }

  function onKeyUp(evt) {
    keys[evt.code] = false;
  }

  function findSpawnPosition() {
    const attempts = SPAWN_ATTEMPTS;
    let selected = null;
    for (let i = 0; i < attempts; i += 1) {
      const x = randomBetween(world.padding, world.width - world.padding);
      const y = randomBetween(world.padding, world.height - world.padding);
      const tooClose = blocks.some((block) => {
        const dist2 = distanceSquared(block.x, block.y, x, y);
        return dist2 < MIN_BLOCK_DISTANCE * MIN_BLOCK_DISTANCE;
      });
      if (!tooClose) {
        selected = { x, y, z: Math.random() * 100 };
        break;
      }
    }

    if (!selected) {
      const fallbackRadius = MIN_BLOCK_DISTANCE * 4.2;
      const fallbackX =
        player.x + (Math.random() - 0.5) * fallbackRadius;
      const fallbackY =
        player.y + (Math.random() - 0.5) * fallbackRadius;
      selected = {
        x: clamp(fallbackX, world.padding, world.width - world.padding),
        y: clamp(fallbackY, world.padding, world.height - world.padding),
        z: Math.random() * 100,
      };
    }

    return selected;
  }

  function getDedupKey(normalized) {
    if (!normalized) return null;
    if (normalized.id) return normalized.id;
    if (normalized.url) return `${normalized.type}:${normalized.url}`;
    return null;
  }

  function pruneSeenRequests(now) {
    while (seenRequestQueue.length > 0) {
      const entry = seenRequestQueue[0];
      if (
        seenRequestQueue.length > SEEN_REQUEST_LIMIT ||
        now - entry.time > SEEN_REQUEST_TTL
      ) {
        seenRequestQueue.shift();
        seenRequests.delete(entry.key);
      } else {
        break;
      }
    }
  }

  function projectPoint(x, y, elevation = 0) {
    const relX = x - camera.x;
    const relY = y - camera.y;

    const depthNorm = clamp(
      (relY - PERSPECTIVE.depthNear) /
        (PERSPECTIVE.depthFar - PERSPECTIVE.depthNear),
      0,
      1
    );

    const scale =
      PERSPECTIVE.maxScale -
      (PERSPECTIVE.maxScale - PERSPECTIVE.minScale) * depthNorm;
    const alpha = 0.25 + (1 - depthNorm) * 0.75;

    const screenX = canvas.width / 2 + relX * PERSPECTIVE.horizontal * scale;
    const screenY =
      canvas.height * 0.7 -
      relY * PERSPECTIVE.vertical -
      elevation * 0.9 * scale;

    const visible =
      screenX > -200 &&
      screenX < canvas.width + 200 &&
      screenY > -220 &&
      screenY < canvas.height + 220;

    return { x: screenX, y: screenY, scale, alpha, depthNorm, visible };
  }

  function normalizeRequest(raw, meta) {
    if (typeof raw === "object" && raw !== null) {
      const request = raw.request || raw;
      const method = (
        meta.method ||
        request.method ||
        raw.method ||
        meta.type ||
        "GET"
      ).toUpperCase();
      const url = meta.url || request.url || raw.url || "";
      const resourceType =
        meta.resourceType ||
        raw._resourceType ||
        raw.resourceType ||
        request.resourceType ||
        "";
      const mimeType =
        meta.mimeType ||
        raw.response?.content?.mimeType ||
        request.mimeType ||
        "";
      const category = classifyRequest({
        method,
        resourceType,
        mimeType,
        url,
      });
      const id =
        meta.id ||
        raw.requestId ||
        raw._requestId ||
        raw.id ||
        request.requestId ||
        request.id ||
        null;
      const detailParts = [];
      if (method) detailParts.push(method);
      if (mimeType) detailParts.push(mimeType);
      if (!mimeType && resourceType) detailParts.push(resourceType);
      let detail = meta.detail || detailParts.join(" · ");
      if (!detail && raw.initiator?.url) detail = raw.initiator.url;
      const summary = {
        id,
        method,
        category,
        url,
        resourceType,
        mimeType,
        status: raw.response?.status,
        statusText: raw.response?.statusText,
        transferSize: raw.response?.transferSize,
        encodedDataLength: raw.response?.encodedDataLength,
        time: raw.time,
        wallTime: raw.wallTime,
        startedDateTime: raw.startedDateTime,
      };
      const mergedSummary = meta.summary
        ? { ...summary, ...meta.summary }
        : summary;
      return { id, type: category, url, detail, summary: mergedSummary };
    }

    const fallbackMethod = (meta.type || raw || "GET").toUpperCase();
    const url = meta.url || meta.href || "";
    const category = classifyRequest({
      method: fallbackMethod,
      resourceType: meta.resourceType || "",
      mimeType: meta.mimeType || meta.detail || "",
      url,
    });
    const detail = meta.detail || fallbackMethod;
    const id = meta.id || null;
    const summary = {
      id,
      method: fallbackMethod,
      category,
      url,
      resourceType: meta.resourceType || "",
      mimeType: meta.mimeType || meta.detail || "",
    };
    const mergedSummary = meta.summary
      ? { ...summary, ...meta.summary }
      : summary;
    return { id, type: category, url, detail, summary: mergedSummary };
  }

  function getTopCategoryCounts(limit = 4) {
    if (!blocks.length) return [];
    const counts = new Map();
    for (const block of blocks) {
      const key = (block.type || "OTHER").toUpperCase();
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([key, count]) => ({
        key,
        count,
        style: getBlockStyle(key),
      }));
  }

  function getBlockStyle(type) {
    const key = (type || "OTHER").toUpperCase();
    const base = BLOCK_STYLE_MAP[key] || BLOCK_STYLE_MAP.OTHER;
    return {
      type: key,
      color: base.color || BLOCK_STYLE_MAP.OTHER.color,
      label: base.label || key.slice(0, 6),
      shape: base.shape || "square",
    };
  }

  function createBlockGradient(context, baseColor, shape, size) {
    if (shape === "circle") {
      const radius = size / 2;
      const gradient = context.createRadialGradient(
        0,
        -radius * 0.25,
        radius * 0.1,
        0,
        0,
        radius
      );
      gradient.addColorStop(0, adjustColor(baseColor, 90));
      gradient.addColorStop(1, adjustColor(baseColor, -40));
      return gradient;
    }

    const gradient = context.createLinearGradient(0, -size / 2, 0, size / 2);
    gradient.addColorStop(0, adjustColor(baseColor, 60));
    gradient.addColorStop(1, adjustColor(baseColor, -40));
    return gradient;
  }

  function traceBlockShapePath(shape, size) {
    const half = size / 2;
    switch ((shape || "square").toLowerCase()) {
      case "circle": {
        ctx.beginPath();
        ctx.arc(0, 0, half, 0, Math.PI * 2);
        ctx.closePath();
        break;
      }
      case "diamond": {
        ctx.beginPath();
        ctx.moveTo(0, -half);
        ctx.lineTo(half, 0);
        ctx.lineTo(0, half);
        ctx.lineTo(-half, 0);
        ctx.closePath();
        break;
      }
      case "triangle": {
        ctx.beginPath();
        ctx.moveTo(0, -half);
        ctx.lineTo(half, half);
        ctx.lineTo(-half, half);
        ctx.closePath();
        break;
      }
      case "hex": {
        ctx.beginPath();
        for (let i = 0; i < 6; i += 1) {
          const angle = (Math.PI / 3) * i + Math.PI / 6;
          const x = Math.cos(angle) * half;
          const y = Math.sin(angle) * half;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        break;
      }
      default: {
        drawRoundedRect(-half, -half, size, size, 10);
        break;
      }
    }
  }

  function classifyRequest({ method, resourceType, mimeType, url }) {
    const methodUpper = (method || "GET").toUpperCase();
    const resourceUpper = (resourceType || "").toUpperCase();
    const mime = (mimeType || "").toLowerCase();
    const href = url || "";
    const extension = getExtension(href);

    if (/ws:|wss:/i.test(href) || resourceUpper.includes("WEBSOCKET")) {
      return "WEBSOCKET";
    }

    if (/graphql/i.test(href) || /graphql/i.test(mime)) {
      return "GRAPHQL";
    }

    if (resourceUpper.includes("XHR")) {
      return "XHR";
    }

    if (resourceUpper.includes("FETCH")) {
      return "FETCH";
    }

    if (["POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"].includes(methodUpper)) {
      return methodUpper;
    }

    if (
      /json/i.test(mime) ||
      extension === "json" ||
      resourceUpper.includes("JSON")
    ) {
      return "JSON";
    }

    if (/xml|rss|atom|soap/i.test(mime) || extension === "xml") {
      return "XML";
    }

    if (
      /javascript|ecmascript|module/i.test(mime) ||
      extension === "js" ||
      resourceUpper.includes("SCRIPT")
    ) {
      return "SCRIPT";
    }

    if (
      /css/i.test(mime) ||
      extension === "css" ||
      resourceUpper.includes("STYLESHEET")
    ) {
      return "STYLESHEET";
    }

    if (
      /font|woff|woff2|truetype|opentype/i.test(mime) ||
      ["woff", "woff2", "ttf", "otf", "eot"].includes(extension)
    ) {
      return "FONT";
    }

    if (
      /image/i.test(mime) ||
      ["png", "jpg", "jpeg", "gif", "webp", "svg", "ico", "bmp", "avif"].includes(
        extension
      )
    ) {
      return "IMAGE";
    }

    if (
      /audio|video/i.test(mime) ||
      ["mp3", "mp4", "wav", "ogg", "webm", "m4a", "mov"].includes(extension) ||
      resourceUpper.includes("MEDIA")
    ) {
      return "MEDIA";
    }

    if (resourceUpper.includes("FONT")) {
      return "FONT";
    }

    if (resourceUpper.includes("IMAGE")) {
      return "IMAGE";
    }

    if (/html/i.test(mime)) {
      return "HTML";
    }

    if (/json/i.test(extension)) return "JSON";
    if (extension === "html" || extension === "htm") return "HTML";

    if (methodUpper === "GET") return "GET";
    return "OTHER";
  }

  function getExtension(url) {
    if (!url) return "";
    const clean = url.split("?")[0].split("#")[0];
    const lastDot = clean.lastIndexOf(".");
    if (lastDot === -1) return "";
    return clean.slice(lastDot + 1).toLowerCase();
  }

  function wrapText(text, maxWidth, font) {
    if (!text) return ["(empty)"];
    ctx.save();
    if (font) ctx.font = font;
    const measure = (value) => ctx.measureText(value).width;
    const segments = text.split(/(?=\/)/g).filter(Boolean);
    const lines = [];
    if (segments.length === 0) segments.push(text);

    let current = "";
    const pushCurrent = () => {
      if (current) {
        lines.push(current.trim());
        current = "";
      }
    };

    for (const segment of segments) {
      const candidate = current + segment;
      if (measure(candidate) > maxWidth && current) {
        pushCurrent();
        if (measure(segment) > maxWidth) {
          const sliced = sliceByWidth(segment, maxWidth, measure);
          lines.push(...sliced.slice(0, -1));
          current = sliced[sliced.length - 1];
        } else {
          current = segment.trimStart();
        }
      } else {
        current = candidate;
      }
    }
    pushCurrent();

    const capped = lines.slice(0, 6);
    if (lines.length > 6) {
      const last = capped[capped.length - 1] || "";
      capped[capped.length - 1] = `${last.slice(0, Math.max(0, last.length - 3))}...`;
    }

    ctx.restore();
    return capped.length > 0 ? capped : ["(empty)"];
  }

  function sliceByWidth(text, maxWidth, measure) {
    const pieces = [];
    let current = "";
    for (const char of text) {
      const candidate = current + char;
      if (measure(candidate) > maxWidth && current) {
        pieces.push(current);
        current = char === " " ? "" : char;
      } else {
        current = candidate;
      }
    }
    if (current) pieces.push(current);
    return pieces;
  }

  function drawRoundedRect(x, y, w, h, radius) {
    const r = Math.min(radius, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function adjustColor(hex, amount) {
    const { r, g, b } = hexToRgb(hex);
    const adjust = (channel) => clamp(channel + amount, 0, 255);
    return `rgb(${adjust(r)}, ${adjust(g)}, ${adjust(b)})`;
  }

  function colorWithAlpha(hex, alpha) {
    const { r, g, b } = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function hexToRgb(hex) {
    let value = hex.replace("#", "");
    if (value.length === 3) {
      value = value
        .split("")
        .map((char) => char + char)
        .join("");
    }
    const int = parseInt(value, 16);
    if (Number.isNaN(int)) return { r: 255, g: 255, b: 255 };
    return {
      r: (int >> 16) & 255,
      g: (int >> 8) & 255,
      b: int & 255,
    };
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function distanceSquared(x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    return dx * dx + dy * dy;
  }

  function logBlockSelection(block) {
    if (!block) return;
    const summary = block.summary || {};
    const payload = {
      id: block.requestId || summary.id || block.id,
      category: block.type,
      label: block.label,
      method: summary.method,
      url: block.url,
      status: summary.status,
      statusText: summary.statusText,
      mimeType: summary.mimeType,
      resourceType: summary.resourceType,
      detail: block.detail,
      transferSize: summary.transferSize,
      encodedDataLength: summary.encodedDataLength,
      time: summary.time,
    };
    const sanitized = JSON.stringify(payload, (_, value) =>
      value === undefined ? null : value
    );

    if (typeof chrome !== "undefined" && chrome.devtools?.inspectedWindow) {
      const script = `console.log("[NetRunner] Selected request", ${sanitized});`;
      chrome.devtools.inspectedWindow.eval(script, (result, isException) => {
        if (isException) {
          console.warn("[NetRunner] Unable to log in inspected window", isException);
        }
      });
    } else {
      console.log("[NetRunner] Selected request", payload);
    }
  }

  return { init, update, addBlock, reset };
})();
