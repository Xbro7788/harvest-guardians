(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const outCtx = canvas.getContext("2d");
  const W = 960;
  const H = 600;
  let viewW = W;
  let viewH = H;
  let cameraX = 0;
  let touchLayoutLocked = false;
  const scene = document.createElement("canvas");
  scene.width = viewW / 2;
  scene.height = viewH / 2;
  const sctx = scene.getContext("2d");
  const TAU = Math.PI * 2;
  const TOTAL_WAVES = 20;
  const MAX_HEARTS = 20;
  const overlay = document.getElementById("overlay");
  const toastEl = document.getElementById("toast");
  const canvasWrap = document.getElementById("canvasWrap");

  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const rand = (a, b) => a + Math.random() * (b - a);
  const choose = (arr) => arr[Math.floor(Math.random() * arr.length)];

  function seeded(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function isTouchLayout() {
    const width = typeof innerWidth === "number" ? innerWidth : 960;
    const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
    if (width <= 620 || coarse) touchLayoutLocked = true;
    else if (width > 1000 && !coarse) touchLayoutLocked = false;
    return touchLayoutLocked;
  }

  function resizeView() {
    const touch = isTouchLayout();
    viewW = touch ? 640 : W;
    viewH = H;
    cameraX = clamp(cameraX, 0, W - viewW);
    canvas.width = viewW;
    canvas.height = viewH;
    scene.width = viewW / 2;
    scene.height = viewH / 2;
    canvasWrap.style.aspectRatio = `${viewW} / ${viewH}`;
    const visualWidth = window.visualViewport?.width || (typeof innerWidth === "number" ? innerWidth : W);
    document.documentElement.style.setProperty("--touch-width", `${visualWidth}px`);
    document.body.classList.toggle("touch-mode", touch);
    outCtx.imageSmoothingEnabled = false;
    sctx.imageSmoothingEnabled = false;
  }

  const PATH = [
    { x: -34, y: 150 }, { x: 150, y: 150 }, { x: 150, y: 292 },
    { x: 302, y: 292 }, { x: 302, y: 122 }, { x: 500, y: 122 },
    { x: 500, y: 420 }, { x: 680, y: 420 }, { x: 680, y: 242 },
    { x: 840, y: 242 }, { x: 840, y: 472 }, { x: 970, y: 472 }
  ];
  const SEGMENTS = [];
  let PATH_LENGTH = 0;
  for (let i = 0; i < PATH.length - 1; i++) {
    const a = PATH[i], b = PATH[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    SEGMENTS.push({ a, b, len, start: PATH_LENGTH });
    PATH_LENGTH += len;
  }

  const ZONES = [
    { x: 724, y: 24, w: 188, h: 112, type: "pond" },
    { x: 858, y: 405, w: 102, h: 112, type: "house" },
    { x: 28, y: 430, w: 220, h: 126, type: "field" },
    { x: 392, y: 22, w: 78, h: 82, type: "windmill" }
  ];

  const TOWER_TYPES = {
    pea: {
      name: "豌豆射手", cost: 60, color: "#73ad4c", desc: "可靠的单体输出，优先攻击走得最远的敌人。",
      damage: 13, rate: 0.72, range: 148, projectileSpeed: 420, tag: "单体 · 稳定"
    },
    sunflower: {
      name: "向日葵", cost: 50, color: "#e8b941", desc: "每 9 秒产出 14 金币。不会攻击，但能让防线更快成长。",
      generate: 14, generateRate: 9, range: 0, tag: "经济 · 产金"
    },
    pumpkin: {
      name: "南瓜炮", cost: 100, color: "#dd8337", desc: "发射南瓜炮弹，对目标周围的敌人造成范围伤害。",
      damage: 31, rate: 1.55, range: 142, projectileSpeed: 280, splash: 46, tag: "范围 · 爆破"
    },
    frost: {
      name: "冰晶菇", cost: 85, color: "#69b8ca", desc: "冰晶命中后使敌人减速 45%，持续 2.2 秒。",
      damage: 8, rate: 0.92, range: 136, projectileSpeed: 350, slow: 0.55, slowTime: 2.2, tag: "控制 · 减速"
    },
    wind: {
      name: "风铃草", cost: 120, color: "#9a79bd", desc: "释放风链，在附近敌人之间弹射，最高可连锁 3 个目标。",
      damage: 11, rate: 0.52, range: 132, chain: 2, tag: "连锁 · 穿透"
    }
  };

  const BRANCHES = {
    pea: {
      rapid: { name: "连射豌豆", desc: "攻击速度提升 35%，适合清理密集敌人。", rate: .65, damage: .9 },
      heavy: { name: "重甲豌豆", desc: "伤害提升 65%，并无视敌人护甲。", damage: 1.65, pierce: true }
    },
    sunflower: {
      gold: { name: "金向日葵", desc: "金币产量提升 55%，经济路线核心。", generate: 1.55 },
      aura: { name: "光咏向日葵", desc: "为附近防御塔提供 15% 攻速光环。", aura: .15, auraRange: 128 }
    },
    pumpkin: {
      blast: { name: "爆裂南瓜", desc: "爆炸范围提升 50%，伤害略微降低。", splash: 1.5, damage: .9 },
      ember: { name: "烈焰南瓜", desc: "命中附加 3 秒灼烧，持续造成伤害。", burn: 7, burnTime: 3 }
    },
    frost: {
      deep: { name: "永冻菇", desc: "减速提升至 65%，让敌人难以脱身。", slow: .35 },
      shard: { name: "冰刺菇", desc: "伤害提升 80%，并有 30% 概率冻结。", damage: 1.8, freeze: .3, freezeTime: .55 }
    },
    wind: {
      storm: { name: "风暴铃草", desc: "额外连锁 2 个目标，但伤害降低 15%。", chain: 2, damage: .85 },
      gale: { name: "疾风铃草", desc: "攻击速度提升 38%，快速打击单个目标。", rate: .62 }
    }
  };

  const FIELD_EVENTS = [
    { id: "sunny", name: "晴空", desc: "标准战斗", icon: "sun" },
    { id: "rain", name: "春雨", desc: "敌人减速 8% · 向日葵生长加快", icon: "rain" },
    { id: "golden", name: "金色风", desc: "击杀金币 +25%", icon: "coin" },
    { id: "windy", name: "顺风", desc: "全体防御塔攻速 +15%", icon: "wind" },
    { id: "blessing", name: "丰收祝福", desc: "本波额外获得 40 金币", icon: "leaf" }
  ];

  const ENEMY_TYPES = {
    slime: { name: "草地史莱姆", hp: 34, speed: 35, armor: 0, damage: 1, reward: 8, color: "#78b95c" },
    beetle: { name: "硬壳甲虫", hp: 78, speed: 25, armor: 2, damage: 1, reward: 12, color: "#78639b" },
    bat: { name: "暮色蝙蝠", hp: 27, speed: 57, armor: 0, damage: 1, reward: 9, color: "#746580" },
    mushroom: { name: "火爆菇", hp: 118, speed: 21, armor: 1, damage: 2, reward: 16, color: "#ce6651" },
    golem: { name: "苔石巨人", hp: 245, speed: 15, armor: 5, damage: 3, reward: 28, color: "#7f8c68" },
    boss: { name: "南瓜王", hp: 560, speed: 12, armor: 6, damage: 8, reward: 130, color: "#d77a2f" }
  };

  const SKILLS = {
    sun: { name: "丰收之光", cooldown: 32 },
    breeze: { name: "春日微风", cooldown: 25 },
    mend: { name: "修缮农舍", cooldown: 45 },
    scarecrow: { name: "稻草人", cooldown: 38 }
  };

  let state = "menu";
  let helpReturn = { state: "menu", html: "" };
  let visualTime = 0;
  let lastFrame = performance.now();
  let toastTimer = 0;
  let shake = 0;
  let audioCtx = null;
  let lastShotSound = 0;
  let detailKey = "";
  let hover = { x: 0, y: 0, inside: false };
  let pointerSession = null;
  let uidCounter = 1;

  const game = {
    coins: 220, hearts: MAX_HEARTS, maxHearts: MAX_HEARTS, wave: 0, kills: 0, earned: 0,
    time: 0, waveTime: 0, waveActive: false, intermission: 0,
    speed: 1, selectedBuild: null, selectedTower: null,
    spawnQueue: [], enemies: [], towers: [], projectiles: [], particles: [], floaters: [], effects: [],
    skills: { sun: 0, breeze: 0, mend: 0, scarecrow: 0 },
    muted: false, flash: null, banner: null, weather: "sunny", event: FIELD_EVENTS[0],
    difficulty: "standard", combo: 0, comboTimer: 0, bestCombo: 0, waveTotal: 1, waveResolved: 0
  };

  const background = document.createElement("canvas");
  background.width = W / 2;
  background.height = H / 2;
  const bg = background.getContext("2d");

  function pointAtDistance(d) {
    d = clamp(d, 0, PATH_LENGTH);
    for (const seg of SEGMENTS) {
      if (d <= seg.start + seg.len) {
        const t = (d - seg.start) / seg.len;
        return { x: lerp(seg.a.x, seg.b.x, t), y: lerp(seg.a.y, seg.b.y, t), angle: Math.atan2(seg.b.y - seg.a.y, seg.b.x - seg.a.x) };
      }
    }
    return { ...PATH[PATH.length - 1], angle: 0 };
  }

  function distanceToPath(x, y) {
    let best = Infinity;
    for (const seg of SEGMENTS) {
      const vx = seg.b.x - seg.a.x, vy = seg.b.y - seg.a.y;
      const t = clamp(((x - seg.a.x) * vx + (y - seg.a.y) * vy) / (vx * vx + vy * vy), 0, 1);
      best = Math.min(best, Math.hypot(x - (seg.a.x + vx * t), y - (seg.a.y + vy * t)));
    }
    return best;
  }

  function rect(g, x, y, w, h, color) {
    g.fillStyle = color;
    g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  function pixelEllipse(g, x, y, rx, ry, color) {
    g.fillStyle = color;
    g.beginPath();
    g.ellipse(Math.round(x), Math.round(y), rx, ry, 0, 0, TAU);
    g.fill();
  }

  function drawTree(g, x, y, scale = 1) {
    g.save();
    g.translate(Math.round(x), Math.round(y));
    g.scale(scale, scale);
    pixelEllipse(g, 3, 4, 23, 8, "rgba(49,74,35,.22)");
    rect(g, -5, -25, 10, 29, "#785233");
    rect(g, -2, -24, 4, 27, "#9a7045");
    rect(g, -22, -52, 44, 27, "#3e6c38");
    rect(g, -28, -43, 56, 18, "#477b3e");
    rect(g, -17, -62, 34, 20, "#548b45");
    rect(g, -10, -69, 20, 12, "#63994d");
    rect(g, -21, -51, 12, 8, "#6aa451");
    rect(g, 7, -58, 11, 7, "#75ad58");
    rect(g, -24, -37, 9, 7, "#386330");
    rect(g, 15, -38, 10, 7, "#386330");
    g.restore();
  }

  function drawPine(g, x, y, scale = 1) {
    g.save();
    g.translate(Math.round(x), Math.round(y));
    g.scale(scale, scale);
    pixelEllipse(g, 2, 3, 20, 7, "rgba(49,74,35,.22)");
    rect(g, -4, -22, 8, 24, "#785233");
    rect(g, -22, -35, 44, 16, "#3e6d3d");
    rect(g, -17, -49, 34, 17, "#477d43");
    rect(g, -11, -62, 22, 16, "#548d49");
    rect(g, -5, -72, 10, 13, "#659c52");
    rect(g, -15, -46, 8, 6, "#71a75a");
    g.restore();
  }

  function drawPond(g) {
    const z = ZONES[0];
    pixelEllipse(g, z.x + z.w / 2 + 3, z.y + z.h / 2 + 5, z.w / 2, z.h / 2, "rgba(53,84,44,.25)");
    pixelEllipse(g, z.x + z.w / 2, z.y + z.h / 2, z.w / 2, z.h / 2, "#6f963f");
    pixelEllipse(g, z.x + z.w / 2, z.y + z.h / 2 - 2, z.w / 2 - 8, z.h / 2 - 8, "#4d9fb0");
    pixelEllipse(g, z.x + z.w / 2 - 10, z.y + z.h / 2 - 12, z.w / 2 - 27, z.h / 2 - 25, "#69bcc5");
    rect(g, z.x + 38, z.y + 25, 35, 3, "#a4dde0");
    rect(g, z.x + 92, z.y + 58, 42, 3, "#a4dde0");
    rect(g, z.x + 62, z.y + 79, 24, 2, "#3f8e9e");
    pixelEllipse(g, z.x + 49, z.y + 68, 10, 5, "#5f9b4b");
    rect(g, z.x + 46, z.y + 66, 6, 3, "#8abb61");
    pixelEllipse(g, z.x + 132, z.y + 34, 9, 4, "#5f9b4b");
    rect(g, z.x + 129, z.y + 32, 5, 3, "#8abb61");
    rect(g, z.x + 18, z.y + 80, 16, 6, "#9a9b70");
    rect(g, z.x + 21, z.y + 77, 10, 4, "#b8b58b");
  }

  function drawCropField(g) {
    const z = ZONES[2];
    rect(g, z.x - 5, z.y - 5, z.w + 10, z.h + 10, "#795333");
    rect(g, z.x, z.y, z.w, z.h, "#9a6840");
    for (let row = 0; row < 5; row++) {
      const y = z.y + 13 + row * 23;
      rect(g, z.x + 8, y + 9, z.w - 16, 5, "#7e5133");
      for (let col = 0; col < 9; col++) {
        const x = z.x + 17 + col * 23;
        rect(g, x, y + 2, 3, 9, "#4f7c37");
        rect(g, x - 4, y - 1, 5, 4, "#75a648");
        rect(g, x + 2, y - 3, 5, 5, "#87b653");
        if ((row + col) % 3 === 0) rect(g, x, y - 5, 4, 4, "#e6bd4e");
      }
    }
    for (let x = z.x - 8; x < z.x + z.w + 8; x += 24) {
      rect(g, x, z.y - 10, 6, 14, "#d7bd82");
      rect(g, x, z.y - 12, 6, 3, "#f0d99f");
    }
  }

  function drawHouse(g) {
    const z = ZONES[1];
    const x = z.x, y = z.y;
    pixelEllipse(g, x + 52, y + 99, 56, 14, "rgba(53,67,37,.25)");
    rect(g, x + 9, y + 48, 84, 52, "#f0d89d");
    rect(g, x + 9, y + 48, 84, 7, "#d0ad70");
    rect(g, x + 15, y + 58, 72, 42, "#e7c886");
    rect(g, x + 2, y + 37, 98, 17, "#7e3e32");
    rect(g, x + 12, y + 23, 78, 17, "#a34f3d");
    rect(g, x + 24, y + 10, 54, 16, "#bb5d46");
    rect(g, x + 37, y + 2, 28, 11, "#cb6b50");
    for (let i = 0; i < 5; i++) rect(g, x + 15 + i * 16, y + 39, 8, 4, "#d17a59");
    rect(g, x + 67, y - 9, 13, 24, "#85573e");
    rect(g, x + 65, y - 12, 17, 5, "#a06b4b");
    rect(g, x + 43, y + 65, 22, 35, "#795033");
    rect(g, x + 47, y + 69, 14, 31, "#91613c");
    rect(g, x + 56, y + 83, 3, 3, "#e6bd58");
    rect(g, x + 18, y + 65, 18, 17, "#6b91a1");
    rect(g, x + 21, y + 68, 12, 11, "#add5d3");
    rect(g, x + 26, y + 65, 3, 17, "#e8d29b");
    rect(g, x + 18, y + 72, 18, 3, "#e8d29b");
    rect(g, x + 71, y + 65, 14, 17, "#6b91a1");
    rect(g, x + 74, y + 68, 8, 11, "#add5d3");
    rect(g, x + 40, y + 100, 28, 5, "#b89762");
    rect(g, x + 35, y + 105, 38, 4, "#d0b27a");
  }

  function drawWindmillBase(g) {
    const z = ZONES[3];
    const x = z.x + z.w / 2, y = z.y + z.h;
    pixelEllipse(g, x + 3, y + 3, 31, 9, "rgba(53,67,37,.23)");
    rect(g, x - 17, y - 54, 34, 55, "#e6d29a");
    rect(g, x - 12, y - 49, 24, 50, "#f2e0b0");
    rect(g, x - 20, y - 60, 40, 9, "#8b5b38");
    rect(g, x - 13, y - 68, 26, 9, "#a86b42");
    rect(g, x - 6, y - 74, 12, 7, "#bd7c4d");
    rect(g, x - 5, y - 26, 10, 17, "#795337");
    rect(g, x - 16, y - 39, 7, 9, "#82afb2");
  }

  function drawFence(g, x, y, length, vertical = false) {
    for (let i = 0; i <= length; i += 22) {
      const px = vertical ? x : x + i;
      const py = vertical ? y + i : y;
      rect(g, px, py - 12, 6, 15, "#9a7148");
      rect(g, px, py - 14, 6, 3, "#c49a62");
    }
    if (vertical) {
      rect(g, x + 1, y - 8, 3, length, "#b68a55");
      rect(g, x + 1, y - 3, 3, length, "#b68a55");
    } else {
      rect(g, x, y - 8, length, 3, "#b68a55");
      rect(g, x, y - 3, length, 3, "#b68a55");
    }
  }

  function buildBackground() {
    bg.setTransform(.5, 0, 0, .5, 0, 0);
    bg.imageSmoothingEnabled = false;
    const rng = seeded(20261130);
    rect(bg, 0, 0, W, H, "#8eb85f");
    for (let y = 0; y < H; y += 24) {
      for (let x = 0; x < W; x += 24) {
        const r = rng();
        if (r < .2) rect(bg, x, y, 24, 24, "#91ba63");
        else if (r < .36) rect(bg, x, y, 24, 24, "#89b25a");
        else if (r < .42) rect(bg, x, y, 24, 24, "#96bd67");
      }
    }
    for (let i = 0; i < 620; i++) {
      const x = Math.floor(rng() * W), y = Math.floor(rng() * H);
      const c = rng();
      if (c < .55) {
        rect(bg, x, y, 2, 5, "#729d4d");
        rect(bg, x - 2, y + 2, 2, 2, "#7da953");
      } else if (c < .75) {
        rect(bg, x, y, 3, 3, "#b8d277");
      } else if (c < .84) {
        rect(bg, x, y, 3, 3, rng() < .5 ? "#f3dd86" : "#f2eee0");
        rect(bg, x + 1, y - 1, 1, 1, "#d9a94c");
      }
    }

    bg.lineJoin = "round";
    bg.lineCap = "round";
    function pathStroke(width, color) {
      bg.beginPath();
      bg.moveTo(PATH[0].x, PATH[0].y);
      for (let i = 1; i < PATH.length; i++) bg.lineTo(PATH[i].x, PATH[i].y);
      bg.lineWidth = width;
      bg.strokeStyle = color;
      bg.stroke();
    }
    pathStroke(60, "rgba(74,93,45,.25)");
    pathStroke(54, "#a97b46");
    pathStroke(45, "#d9b474");
    pathStroke(35, "#e4c487");
    for (let d = 20; d < PATH_LENGTH - 10; d += 31) {
      const p = pointAtDistance(d);
      const n = pointAtDistance(Math.min(PATH_LENGTH, d + 2));
      const a = Math.atan2(n.y - p.y, n.x - p.x) + Math.PI / 2;
      const off = rand(-11, 11);
      rect(bg, p.x + Math.cos(a) * off, p.y + Math.sin(a) * off, 3 + rng() * 4, 2, rng() < .5 ? "#cda669" : "#efd49a");
    }

    drawPond(bg);
    drawCropField(bg);
    drawHouse(bg);
    drawWindmillBase(bg);
    drawFence(bg, 25, 566, 310);
    drawFence(bg, 25, 566, 112, true);
    drawFence(bg, 568, 566, 160);
    drawFence(bg, 872, 566, 65);
    drawFence(bg, 30, 402, 70, true);

    const trees = [
      [18, 56, 1.0], [68, 42, .85], [115, 62, 1.0], [190, 38, .9], [246, 60, 1.05],
      [336, 42, .9], [538, 48, 1.0], [602, 36, .86], [666, 64, .95], [936, 70, 1.0],
      [932, 156, .9], [18, 244, .95], [56, 330, .85], [214, 374, .9], [398, 244, .82],
      [582, 214, .9], [756, 168, .85], [930, 332, 1.0], [764, 536, .9], [598, 548, .95],
      [420, 548, .85], [274, 540, .95], [18, 540, .85]
    ];
    trees.forEach((t, i) => i % 4 === 0 ? drawPine(bg, t[0], t[1], t[2]) : drawTree(bg, t[0], t[1], t[2]));

    rect(bg, 58, 100, 5, 28, "#765033");
    rect(bg, 42, 94, 40, 18, "#bd8e55");
    rect(bg, 45, 97, 34, 12, "#dfba78");
    bg.fillStyle = "#6f4c2f";
    bg.font = "bold 9px sans-serif";
    bg.fillText("入口", 51, 106);
    rect(bg, 382, 176, 5, 25, "#765033");
    rect(bg, 368, 169, 34, 16, "#bd8e55");
    rect(bg, 371, 172, 28, 10, "#dfba78");
    bg.fillStyle = "#6f4c2f";
    bg.font = "bold 8px sans-serif";
    bg.fillText("风车", 374, 180);
  }

  function drawTowerSprite(g, type, x, y, level, time, alpha = 1, branch = null) {
    g.save();
    g.globalAlpha = alpha;
    g.translate(Math.round(x), Math.round(y));
    const bob = type === "sunflower" ? Math.sin(time * 2.3 + x) * 1.3 : Math.sin(time * 2 + x * .1) * .6;
    g.translate(0, bob);
    if (type === "pea") {
      rect(g, -3, -22, 6, 23, "#477b36");
      rect(g, -13, -10, 12, 5, "#5f9b43");
      rect(g, 2, -14, 12, 5, "#6ba94a");
      rect(g, -11, -37, 22, 18, "#3f7334");
      rect(g, -8, -40, 16, 23, "#69a948");
      rect(g, -5, -41, 10, 4, "#8ac25d");
      rect(g, 7, -32, 12, 10, "#4e873a");
      rect(g, 16, -30, 5, 7, "#37682e");
      rect(g, -5, -33, 3, 4, "#203f28");
      rect(g, -4, -33, 1, 1, "#eef5cf");
      rect(g, -8, -23, 5, 3, "#91c466");
    } else if (type === "sunflower") {
      rect(g, -3, -23, 6, 24, "#4f8138");
      rect(g, -13, -10, 12, 5, "#6b9f47");
      rect(g, 2, -15, 12, 5, "#7aad50");
      const cx = 0, cy = -35;
      const petals = [[-7,-14,14,10],[-14,-7,10,14],[4,-7,10,14],[-7,-1,14,10],[-11,-12,8,8],[3,-12,8,8],[-11,-2,8,8],[3,-2,8,8]];
      petals.forEach((p, i) => rect(g, cx + p[0], cy + p[1], p[2], p[3], i % 2 ? "#f3cc51" : "#eab53d"));
      rect(g, -9, -44, 18, 18, "#8a572f");
      rect(g, -6, -47, 12, 23, "#9b6334");
      rect(g, -10, -42, 20, 12, "#9b6334");
      rect(g, -5, -41, 3, 3, "#c48a48");
      rect(g, 3, -36, 3, 3, "#c48a48");
      rect(g, -3, -31, 3, 3, "#c48a48");
    } else if (type === "pumpkin") {
      rect(g, -3, -15, 6, 16, "#527c35");
      rect(g, -14, -8, 12, 5, "#6b9844");
      rect(g, 3, -12, 12, 5, "#759f49");
      rect(g, -17, -32, 34, 20, "#a95429");
      rect(g, -14, -36, 28, 27, "#d8782f");
      rect(g, -8, -38, 16, 31, "#e68c37");
      rect(g, -18, -29, 36, 12, "#dd7d2f");
      rect(g, -3, -40, 6, 8, "#5e7138");
      rect(g, 1, -43, 10, 4, "#789346");
      rect(g, 12, -29, 12, 11, "#6d432c");
      rect(g, 21, -27, 5, 7, "#422f25");
      rect(g, -11, -33, 4, 9, "#f0a348");
      rect(g, -3, -35, 3, 12, "#f0a348");
    } else if (type === "frost") {
      rect(g, -7, -21, 14, 22, "#d7e5d5");
      rect(g, -4, -19, 8, 19, "#f1f0d8");
      rect(g, -20, -32, 40, 13, "#3f819d");
      rect(g, -15, -41, 30, 14, "#65b7c9");
      rect(g, -9, -45, 18, 7, "#8bd5dc");
      rect(g, -12, -35, 6, 5, "#c5f1ed");
      rect(g, 5, -38, 5, 4, "#c5f1ed");
      rect(g, -4, -17, 3, 3, "#58756c");
      rect(g, 4, -17, 3, 3, "#58756c");
      rect(g, -16, -7, 10, 4, "#78b8bc");
      rect(g, 6, -10, 10, 4, "#78b8bc");
    } else if (type === "wind") {
      rect(g, -3, -21, 6, 22, "#5b7e43");
      rect(g, -13, -9, 12, 5, "#7ba352");
      rect(g, 2, -14, 12, 5, "#88ad5c");
      rect(g, -12, -38, 8, 18, "#8264a4");
      rect(g, 4, -34, 8, 15, "#9a79bd");
      rect(g, -2, -44, 8, 19, "#b494cf");
      rect(g, -16, -33, 10, 9, "#d8c6e8");
      rect(g, 7, -30, 10, 9, "#c6addd");
      rect(g, -5, -48, 13, 8, "#e6d9ef");
      rect(g, -10, -45, 5, 4, "#f6eff8");
      rect(g, -2, -24, 3, 3, "#4f5738");
      rect(g, 4, -24, 3, 3, "#4f5738");
    }
    if (branch === "heavy") {
      rect(g, -13, -40, 5, 15, "#2f5d2d");
      rect(g, 10, -37, 5, 12, "#2f5d2d");
      rect(g, 13, -31, 8, 8, "#315f2e");
    } else if (branch === "rapid") {
      rect(g, -16, -24, 8, 4, "#a4d46d");
      rect(g, 9, -20, 8, 4, "#a4d46d");
    } else if (branch === "gold") {
      rect(g, -12, -46, 5, 5, "#fff0a0");
      rect(g, 8, -46, 5, 5, "#fff0a0");
      rect(g, -2, -51, 5, 5, "#fff6c4");
    } else if (branch === "aura") {
      rect(g, -15, -48, 4, 4, "#fff4b0");
      rect(g, 11, -48, 4, 4, "#fff4b0");
    } else if (branch === "ember") {
      rect(g, -8, -48, 5, 9, "#e55f32");
      rect(g, -5, -53, 5, 9, "#f6b544");
      rect(g, 7, -45, 4, 7, "#e55f32");
    } else if (branch === "blast") {
      rect(g, -19, -34, 5, 5, "#ffd07a");
      rect(g, 15, -34, 5, 5, "#ffd07a");
    } else if (branch === "deep") {
      rect(g, -13, -43, 5, 8, "#d5ffff");
      rect(g, 8, -43, 5, 8, "#d5ffff");
    } else if (branch === "shard") {
      rect(g, -18, -42, 4, 13, "#bceff0");
      rect(g, 14, -42, 4, 13, "#bceff0");
      rect(g, -7, -50, 4, 10, "#e4ffff");
    } else if (branch === "storm") {
      rect(g, 10, -49, 4, 10, "#f2e8a0");
      rect(g, 6, -45, 8, 4, "#f2e8a0");
    } else if (branch === "gale") {
      rect(g, -20, -27, 9, 2, "#f4ecff");
      rect(g, 11, -20, 10, 2, "#f4ecff");
    }
    if (level > 1) {
      for (let i = 0; i < level; i++) {
        rect(g, -((level * 6) / 2) + i * 6, -53, 4, 4, i < level - 1 ? "#f4d369" : "#fff1a6");
      }
    }
    g.restore();
  }

  function drawEnemySprite(g, e, time) {
    const x = Math.round(e.x), y = Math.round(e.y);
    const flash = e.hitFlash > 0;
    g.save();
    g.translate(x, y);
    if (e.type === "slime") {
      const squash = Math.sin(time * 6 + e.seed) * 2;
      pixelEllipse(g, 1, 2, 15, 5, "rgba(42,65,31,.24)");
      rect(g, -13, -18 + squash, 26, 17 - squash, flash ? "#e9f4c8" : "#5c9e49");
      rect(g, -9, -23 + squash, 18, 19, flash ? "#f4ffdc" : "#78bd58");
      rect(g, -5, -25 + squash, 10, 4, "#9ad477");
      rect(g, -6, -14 + squash, 3, 4, "#29462c");
      rect(g, 4, -14 + squash, 3, 4, "#29462c");
      rect(g, -2, -8 + squash, 5, 2, "#3d7137");
    } else if (e.type === "beetle") {
      pixelEllipse(g, 1, 2, 17, 5, "rgba(42,65,31,.24)");
      rect(g, -15, -19, 30, 17, flash ? "#eadcf4" : "#514368");
      rect(g, -11, -24, 22, 20, flash ? "#f6edff" : "#75608e");
      rect(g, -2, -24, 3, 20, "#4f4164");
      rect(g, -14, -12, 4, 9, "#3f354e");
      rect(g, 11, -12, 4, 9, "#3f354e");
      rect(g, -7, -17, 3, 3, "#f3df8a");
      rect(g, 5, -17, 3, 3, "#f3df8a");
      rect(g, -11, -31, 4, 9, "#4b3d5d");
      rect(g, 7, -31, 4, 9, "#4b3d5d");
    } else if (e.type === "bat") {
      const flap = Math.sin(time * 12 + e.seed) * 5;
      pixelEllipse(g, 0, 1, 11, 3, "rgba(42,65,31,.18)");
      rect(g, -18, -29 + flap, 12, 8, flash ? "#eee7f4" : "#62566f");
      rect(g, 6, -29 + flap, 12, 8, flash ? "#eee7f4" : "#62566f");
      rect(g, -13, -24 + flap, 7, 7, "#786a85");
      rect(g, 6, -24 + flap, 7, 7, "#786a85");
      rect(g, -8, -29, 16, 18, flash ? "#f7f0ff" : "#82728f");
      rect(g, -6, -34, 4, 8, "#5c4e68");
      rect(g, 3, -34, 4, 8, "#5c4e68");
      rect(g, -5, -23, 3, 3, "#f2cc65");
      rect(g, 3, -23, 3, 3, "#f2cc65");
    } else if (e.type === "mushroom") {
      pixelEllipse(g, 1, 2, 15, 5, "rgba(42,65,31,.24)");
      rect(g, -8, -20, 16, 20, flash ? "#fff0d7" : "#e8d4a6");
      rect(g, -5, -18, 10, 16, "#f3e3bd");
      rect(g, -19, -28, 38, 13, flash ? "#ffd5c7" : "#a74639");
      rect(g, -14, -36, 28, 13, flash ? "#ffe4da" : "#ce5e49");
      rect(g, -8, -39, 16, 6, "#e37958");
      rect(g, -10, -32, 5, 5, "#f4dfb0");
      rect(g, 5, -29, 5, 4, "#f4dfb0");
      rect(g, -4, -12, 2, 3, "#66533c");
      rect(g, 3, -12, 2, 3, "#66533c");
    } else if (e.type === "golem") {
      pixelEllipse(g, 2, 3, 23, 7, "rgba(42,65,31,.27)");
      rect(g, -18, -35, 36, 32, flash ? "#eef0d8" : "#687555");
      rect(g, -13, -44, 26, 25, flash ? "#f7f8e8" : "#879372");
      rect(g, -21, -29, 8, 22, "#59694b");
      rect(g, 14, -29, 8, 22, "#59694b");
      rect(g, -14, -7, 10, 9, "#536247");
      rect(g, 5, -7, 10, 9, "#536247");
      rect(g, -8, -36, 5, 4, "#d6dc79");
      rect(g, 4, -36, 5, 4, "#d6dc79");
      rect(g, -9, -22, 18, 3, "#536247");
      rect(g, -14, -42, 9, 5, "#7f9b58");
      rect(g, 6, -31, 7, 8, "#7f9b58");
    } else if (e.type === "boss") {
      const pulse = Math.sin(time * 3) * 2;
      pixelEllipse(g, 3, 4, 38, 11, "rgba(54,49,25,.32)");
      rect(g, -29, -48 + pulse, 58, 44, flash ? "#ffe7bd" : "#a95227");
      rect(g, -24, -58 + pulse, 48, 52, flash ? "#fff1d2" : "#d7772c");
      rect(g, -13, -64 + pulse, 26, 60, "#e68b34");
      rect(g, -32, -44 + pulse, 64, 28, "#d9792d");
      rect(g, -5, -70 + pulse, 10, 13, "#5e6d35");
      rect(g, -17, -70 + pulse, 34, 8, "#e3b947");
      rect(g, -17, -80 + pulse, 7, 13, "#f3d365");
      rect(g, -5, -84 + pulse, 8, 17, "#f3d365");
      rect(g, 8, -80 + pulse, 7, 13, "#f3d365");
      rect(g, -17, -43 + pulse, 8, 8, "#382d23");
      rect(g, 10, -43 + pulse, 8, 8, "#382d23");
      rect(g, -14, -41 + pulse, 3, 3, "#f6dd73");
      rect(g, 13, -41 + pulse, 3, 3, "#f6dd73");
      rect(g, -12, -24 + pulse, 25, 5, "#643a24");
      rect(g, -7, -22 + pulse, 5, 5, "#f1d28a");
      rect(g, 4, -22 + pulse, 5, 5, "#f1d28a");
      rect(g, -38, -31 + pulse, 12, 10, "#714429");
      rect(g, 27, -31 + pulse, 12, 10, "#714429");
    }
    if (e.slowUntil > game.time) {
      rect(g, -12, -58, 5, 5, "#a9e6ec");
      rect(g, -10, -61, 2, 2, "#e4ffff");
      rect(g, 7, -55, 4, 4, "#a9e6ec");
    }
    if (e.burnUntil > game.time) {
      const fy = -20 + Math.sin(time * 14 + e.seed) * 2;
      rect(g, -5, fy, 4, 6, "#e76f35");
      rect(g, -2, fy - 4, 4, 7, "#f6b544");
      rect(g, -1, fy - 2, 2, 4, "#fff0a0");
    }
    if (e.stunUntil > game.time) {
      for (let i = 0; i < 3; i++) {
        const a = time * 4 + i * TAU / 3;
        rect(g, Math.cos(a) * 15 - 2, -45 + Math.sin(a) * 5, 4, 4, "#ffe083");
      }
    }
    if (e.trait === "shield") {
      g.globalAlpha = .45 + Math.sin(time * 4 + e.seed) * .12;
      g.strokeStyle = "#9fd8df"; g.lineWidth = 2;
      g.beginPath(); g.arc(0, -20, e.type === "boss" ? 42 : 24, 0, TAU); g.stroke();
      g.globalAlpha = 1;
    }
    if (e.elite) {
      rect(g, -8, -66, 16, 4, "#8c632b");
      rect(g, -6, -72, 4, 7, "#f2ce62");
      rect(g, -1, -75, 4, 10, "#ffe38a");
      rect(g, 4, -72, 4, 7, "#f2ce62");
    }
    if (e.hp < e.maxHp || e.type === "boss") {
      const width = e.type === "boss" ? 62 : 28;
      const y = e.type === "boss" ? -94 : e.type === "golem" ? -53 : e.type === "bat" ? -43 : -34;
      rect(g, -width / 2 - 1, y - 1, width + 2, 6, "#4a3a2b");
      rect(g, -width / 2, y, width, 4, "#813f35");
      rect(g, -width / 2, y, width * clamp(e.hp / e.maxHp, 0, 1), 4, e.type === "boss" ? "#e6a13e" : "#91c45c");
    }
    g.restore();
  }

  function makeTowerPortraits() {
    document.querySelectorAll(".tower-portrait").forEach((el) => {
      const c = document.createElement("canvas");
      c.width = 48; c.height = 48;
      const g = c.getContext("2d");
      g.imageSmoothingEnabled = false;
      g.scale(.82, .82);
      drawTowerSprite(g, el.classList.contains("sunflower") ? "sunflower" : el.classList.contains("pumpkin") ? "pumpkin" : el.classList.contains("frost") ? "frost" : el.classList.contains("wind") ? "wind" : "pea", 29, 48, 1, 0);
      el.appendChild(c);
    });
  }

  function enemyStats(type, wave) {
    const base = ENEMY_TYPES[type];
    const mode = game.difficulty === "cozy" ? .86 : 1;
    const scale = (1 + (wave - 1) * (type === "boss" ? .2 : .16)) * mode;
    return {
      ...base,
      hp: Math.round(base.hp * scale),
      speed: base.speed * (1 + (wave - 1) * .009) * (game.difficulty === "cozy" ? .94 : 1),
      armor: base.armor + Math.floor((wave - 1) / 6),
      reward: Math.round(base.reward * (1 + (wave - 1) * .035) * (game.difficulty === "cozy" ? 1.12 : 1))
    };
  }

  function wavePreview(wave) {
    wave = clamp(wave, 1, TOTAL_WAVES);
    const names = [];
    if (wave % 5 === 0) names.push("南瓜王");
    if (wave >= 10) names.push("苔石巨人");
    if (wave >= 7) names.push("火爆菇");
    if (wave >= 4) names.push("暮色蝙蝠");
    if (wave >= 2) names.push("硬壳甲虫");
    names.push("草地史莱姆");
    return names.join(" · ");
  }

  function buildWave(wave) {
    const queue = [];
    const count = 5 + wave * 2;
    const interval = Math.max(.34, .92 - wave * .022);
    for (let i = 0; i < count; i++) {
      let type = "slime";
      let elite = false;
      let trait = null;
      const r = Math.random();
      if (wave >= 10 && r < .13) type = "golem";
      else if (wave >= 7 && r < .27) type = "mushroom";
      else if (wave >= 4 && r < .43) type = "bat";
      else if (wave >= 2 && r < .62) type = "beetle";
      if (wave >= 6 && type !== "slime" && Math.random() < .09 + wave * .002) {
        elite = true;
        trait = choose(["shield", "regen", "swift"]);
      }
      queue.push({ type, at: i * interval, elite, trait });
    }
    if (wave % 5 === 0) {
      queue.push({ type: "boss", at: count * interval + .8 });
      if (wave === TOTAL_WAVES) queue.push({ type: "boss", at: count * interval + 4.5 });
    }
    return queue.sort((a, b) => a.at - b.at);
  }

  function spawnEnemy(spawn) {
    const s = enemyStats(spawn.type, game.wave);
    const elite = !!spawn.elite;
    const trait = spawn.trait || null;
    const hp = Math.round(s.hp * (elite ? 1.85 : 1));
    const p = pointAtDistance(0);
    game.enemies.push({
      id: uidCounter++, type: spawn.type, ...s, hp, maxHp: hp,
      speed: s.speed * (trait === "swift" ? 1.28 : 1),
      reward: Math.round(s.reward * (elite ? 2 : 1)),
      x: p.x, y: p.y, progress: 0, slowUntil: 0, slowFactor: 1,
      stunUntil: 0, burnUntil: 0, burnDps: 0, healTimer: 2.5,
      elite, trait, hitFlash: 0, dead: false, escaped: false, seed: Math.random() * 10
    });
    if (spawn.type === "boss") {
      game.effects.push({ type: "bossSpawn", x: p.x, y: p.y, life: .9, maxLife: .9 });
      addParticles(p.x, p.y - 20, "#c38bd8", 24);
      shake = 7;
    }
  }

  function towerStats(tower) {
    const base = TOWER_TYPES[tower.type];
    const l = tower.level;
    const branch = tower.branch ? BRANCHES[tower.type][tower.branch] : null;
    const stats = {
      damage: (base.damage || 0) * (1 + (l - 1) * .62),
      rate: (base.rate || 0) * (1 - (l - 1) * .11),
      range: (base.range || 0) + (l - 1) * 13,
      splash: (base.splash || 0) + (l - 1) * 8,
      chain: (base.chain || 0) + (l - 1),
      generate: (base.generate || 0) + (l - 1) * 6,
      generateRate: (base.generateRate || 0) * (1 - (l - 1) * .08),
      slow: base.slow || 0,
      pierce: false, burn: 0, burnTime: 0, freeze: 0, freezeTime: 0,
      aura: 0, auraRange: 0
    };
    if (branch) {
      if (branch.damage) stats.damage *= branch.damage;
      if (branch.rate) stats.rate *= branch.rate;
      if (branch.splash) stats.splash *= branch.splash;
      if (branch.generate) stats.generate *= branch.generate;
      if (branch.chain) stats.chain += branch.chain;
      if (branch.slow) stats.slow = branch.slow;
      if (branch.pierce) stats.pierce = true;
      if (branch.burn) { stats.burn = branch.burn; stats.burnTime = branch.burnTime; }
      if (branch.freeze) { stats.freeze = branch.freeze; stats.freezeTime = branch.freezeTime; }
      if (branch.aura) { stats.aura = branch.aura; stats.auraRange = branch.auraRange; }
    }
    return stats;
  }

  function upgradeCost(tower) {
    return Math.round(TOWER_TYPES[tower.type].cost * (tower.level === 1 ? .85 : 1.25));
  }

  function sellValue(tower) {
    return Math.floor(tower.invested * .7);
  }

  function findTarget(tower, range) {
    let target = null;
    for (const e of game.enemies) {
      if (e.dead) continue;
      if (Math.hypot(e.x - tower.x, e.y - tower.y) <= range && (!target || e.progress > target.progress)) target = e;
    }
    return target;
  }

  function addParticles(x, y, color, count = 6, kind = "spark") {
    for (let i = 0; i < count; i++) {
      const life = rand(.35, .8);
      game.particles.push({
        x, y, vx: rand(-45, 45), vy: rand(-70, -15), life, maxLife: life,
        color, size: rand(2, 5), gravity: kind === "smoke" ? -12 : 110, kind
      });
    }
  }

  function addFloater(x, y, text, color = "#fff3bf", size = 12) {
    game.floaters.push({ x, y, text, color, size, life: .9, maxLife: .9 });
  }

  function damageEnemy(e, amount, color = "#fff0b0", pierce = false, silent = false) {
    if (e.dead) return;
    const adjusted = e.trait === "shield" && !pierce ? amount * .72 : amount;
    const dealt = Math.max(1, adjusted - e.armor);
    e.hp -= dealt;
    e.hitFlash = .09;
    if (!silent) {
      addFloater(e.x + rand(-5, 5), e.y - (e.type === "boss" ? 70 : 30), Math.round(dealt), color, e.type === "boss" ? 13 : 10);
      addParticles(e.x, e.y - 12, color, 3);
    }
    if (e.hp <= 0) {
      e.dead = true;
      game.kills++;
      game.combo++;
      game.comboTimer = 2.8;
      game.bestCombo = Math.max(game.bestCombo, game.combo);
      let reward = e.reward;
      if (game.event.id === "golden") reward = Math.round(reward * 1.25);
      if (game.combo > 0 && game.combo % 5 === 0) reward += 5 + Math.floor(game.combo / 5) * 2;
      game.coins += reward;
      game.earned += reward;
      addFloater(e.x, e.y - 20, `+${reward}`, "#ffe082", 12);
      if (game.combo >= 5) addFloater(e.x, e.y - 38, `连击 ×${game.combo}`, "#fff1a6", 11);
      addParticles(e.x, e.y - 12, e.color, e.type === "boss" ? 28 : 9);
      if (e.type === "boss") {
        shake = 8;
        playSound("boss");
        showToast("南瓜王被击败了！");
      }
    }
  }

  function applySlow(e, factor, duration) {
    if (e.dead) return;
    if (e.slowUntil <= game.time || factor < e.slowFactor) e.slowFactor = factor;
    e.slowUntil = Math.max(e.slowUntil, game.time + duration);
  }

  function startWave() {
    if (state !== "playing" || game.waveActive || game.wave >= TOTAL_WAVES) return;
    ensureAudio();
    game.wave++;
    game.waveTime = 0;
    game.waveActive = true;
    game.intermission = 0;
    game.spawnQueue = buildWave(game.wave);
    game.waveTotal = game.spawnQueue.length;
    game.waveResolved = 0;
    game.combo = 0;
    game.comboTimer = 0;
    game.event = game.wave === 1 ? FIELD_EVENTS[0] : choose(FIELD_EVENTS);
    game.weather = game.event.id === "rain" ? "rain" : game.wave % 5 === 0 ? "night" : game.event.id === "windy" ? "wind" : "sunny";
    if (game.event.id === "blessing") {
      game.coins += 40;
      game.earned += 40;
    }
    game.banner = { title: `第 ${game.wave} 波`, sub: game.wave % 5 === 0 ? "南瓜王来了！" : game.event.desc, life: 2.4, maxLife: 2.4 };
    if (game.wave > 1) showToast(`${game.event.name}：${game.event.desc}`);
    playSound("wave");
    updateUI(true);
  }

  function completeWave() {
    game.waveActive = false;
    const bonus = 22 + game.wave * 2;
    game.coins += bonus;
    game.earned += bonus;
    addFloater(W / 2, 90, `波次奖励 +${bonus}`, "#fff0a6", 16);
    if (game.wave >= TOTAL_WAVES) {
      endGame(true);
      return;
    }
    game.intermission = 9;
    showToast(`第 ${game.wave} 波守住了！奖励 ${bonus} 金币`);
    playSound("clear");
  }

  function placeTower(type, x, y) {
    const def = TOWER_TYPES[type];
    if (game.coins < def.cost) {
      showToast("金币不够，先种向日葵赚一些吧");
      playSound("error");
      return false;
    }
    if (!canPlace(x, y)) {
      showToast("这里不能建造，请选择空地");
      playSound("error");
      return false;
    }
    game.coins -= def.cost;
    const tower = { id: uidCounter++, type, x, y, level: 1, cooldown: .2, invested: def.cost, angle: 0, generateTimer: 2, recoil: 0 };
    game.towers.push(tower);
    game.selectedBuild = null;
    game.selectedTower = isTouchLayout() ? null : tower;
    addParticles(x, y - 8, "#d8e8a3", 10);
    addParticles(x, y - 4, "#9ac46a", 6, "leaf");
    playSound("build");
    updateUI(true);
    return true;
  }

  function canPlace(x, y) {
    if (x < 24 || x > W - 24 || y < 36 || y > H - 26) return false;
    if (distanceToPath(x, y) < 39) return false;
    for (const z of ZONES) {
      if (x > z.x - 12 && x < z.x + z.w + 12 && y > z.y - 14 && y < z.y + z.h + 12) return false;
    }
    for (const t of game.towers) if (Math.hypot(t.x - x, t.y - y) < 42) return false;
    return true;
  }

  function upgradeTower(tower) {
    if (!tower || tower.level >= 3) return;
    if (tower.level === 2 && !tower.branch) {
      showToast("先选择一条进化路线");
      return;
    }
    const cost = upgradeCost(tower);
    if (game.coins < cost) {
      showToast("金币不足，无法升级");
      playSound("error");
      return;
    }
    game.coins -= cost;
    tower.invested += cost;
    tower.level++;
    addParticles(tower.x, tower.y - 20, "#f5dc7c", 16);
    addFloater(tower.x, tower.y - 45, tower.level === 2 ? "选择进化！" : "升级！", "#fff1a0", 14);
    playSound("upgrade");
    updateUI(true);
  }

  function chooseBranch(tower, branch) {
    if (!tower || tower.level !== 2 || tower.branch || !BRANCHES[tower.type][branch]) return;
    tower.branch = branch;
    addParticles(tower.x, tower.y - 24, "#f7dc7b", 22);
    addFloater(tower.x, tower.y - 50, BRANCHES[tower.type][branch].name, "#fff0a0", 13);
    playSound("upgrade");
    showToast(`${TOWER_TYPES[tower.type].name} 进化为 ${BRANCHES[tower.type][branch].name}`);
    updateUI(true);
  }

  function sellTower(tower) {
    if (!tower) return;
    const value = sellValue(tower);
    game.coins += value;
    game.towers = game.towers.filter((t) => t.id !== tower.id);
    game.selectedTower = null;
    addFloater(tower.x, tower.y - 24, `+${value}`, "#ffe082", 13);
    addParticles(tower.x, tower.y - 10, "#d6bc83", 8, "leaf");
    playSound("sell");
    updateUI(true);
  }

  function castSkill(key) {
    if (state !== "playing" || game.skills[key] > 0) return;
    ensureAudio();
    if (key === "sun") {
      game.skills.sun = SKILLS.sun.cooldown;
      game.enemies.forEach((e) => { if (!e.dead) damageEnemy(e, 58 + game.wave * 3, "#fff2a6"); });
      const centerX = cameraX + viewW / 2;
      game.flash = { color: "255,226,116", life: .35, maxLife: .35 };
      game.effects.push({ type: "sun", x: centerX, y: H / 2, life: .8, maxLife: .8 });
      addParticles(centerX, H / 2, "#ffe783", 35);
      showToast("丰收之光普照农田！");
      playSound("magic");
    } else if (key === "breeze") {
      game.skills.breeze = SKILLS.breeze.cooldown;
      game.enemies.forEach((e) => applySlow(e, .38, 6));
      game.effects.push({ type: "breeze", life: 1.1, maxLife: 1.1 });
      showToast("春日微风让所有敌人慢了下来");
      playSound("breeze");
    } else if (key === "mend") {
      if (game.hearts >= game.maxHearts) {
        showToast("农舍之心已满");
        return;
      }
      game.skills.mend = SKILLS.mend.cooldown;
      game.hearts = Math.min(game.maxHearts, game.hearts + 2);
      addFloater(909, 430, "+2 心", "#ffb3a1", 16);
      addParticles(909, 450, "#f4d47b", 16);
      showToast("农舍恢复了 2 点之心");
      playSound("heal");
    } else if (key === "scarecrow") {
      game.skills.scarecrow = SKILLS.scarecrow.cooldown;
      game.enemies.forEach((e) => {
        if (e.dead) return;
        e.stunUntil = Math.max(e.stunUntil, game.time + 2);
        addParticles(e.x, e.y - 20, "#e7c377", 4);
      });
      game.effects.push({ type: "scarecrow", life: .8, maxLife: .8 });
      showToast("稻草人出现了！所有敌人眩晕 2 秒");
      playSound("magic");
    }
    updateUI(true);
  }

  function endGame(won) {
    state = won ? "won" : "lost";
    game.selectedBuild = null;
    game.selectedTower = null;
    playSound(won ? "win" : "lose");
    const title = won ? "丰收节到了！" : "农舍失守了";
    const sub = won ? "你守住了整片农田，村民们为你准备了盛大的庆典。" : "别灰心，调整防线，再来一次一定能守住。";
    showOverlay(`
      <div class="overlay-card">
        <div class="overlay-kicker">${won ? "HARVEST FESTIVAL" : "TRY AGAIN"}</div>
        <h2>${title}</h2>
        <p>${sub}</p>
        <div class="overlay-stats">
          <div><b>${game.wave}/${TOTAL_WAVES}</b><small>抵达波次</small></div>
          <div><b>${game.kills}</b><small>击退敌人</small></div>
          <div><b>${game.earned}</b><small>累计金币</small></div>
        </div>
        <div class="overlay-actions"><button class="primary-button" data-action="restart"><span>再守一次</span><small>PLAY AGAIN</small></button><button class="secondary-button" data-action="menu"><span>返回标题</span></button></div>
      </div>`);
  }

  function resetGame(mode = "standard") {
    game.difficulty = mode;
    game.coins = mode === "cozy" ? 260 : 220;
    game.hearts = mode === "cozy" ? 25 : MAX_HEARTS;
    game.maxHearts = game.hearts;
    game.wave = 0;
    game.kills = 0;
    game.earned = 0;
    game.time = 0;
    game.waveTime = 0;
    game.waveActive = false;
    game.intermission = 0;
    game.selectedBuild = null;
    game.selectedTower = null;
    game.spawnQueue = [];
    game.enemies = [];
    game.towers = [];
    game.projectiles = [];
    game.particles = [];
    game.floaters = [];
    game.effects = [];
    game.skills = { sun: 0, breeze: 0, mend: 0, scarecrow: 0 };
    game.flash = null;
    game.banner = null;
    game.weather = "sunny";
    game.event = FIELD_EVENTS[0];
    game.combo = 0;
    game.comboTimer = 0;
    game.bestCombo = 0;
    game.waveTotal = 1;
    game.waveResolved = 0;
    shake = 0;
    detailKey = "";
    state = "playing";
    hideOverlay();
    updateUI(true);
    showToast("先在道路两侧布置防御塔吧");
  }

  function showMenu() {
    showOverlay(`
      <div class="overlay-card menu-overlay">
        <div class="overlay-kicker">A COZY LITTLE TOWER DEFENSE</div>
        <h2>丰收守卫</h2>
        <p>春天的农田很安静，直到第一批史莱姆从树林里钻了出来。种下防御塔，守住农舍，迎接收获节。</p>
        <div class="help-list">
          <div><i></i><span>点击右侧卡片，再点击草地建造；防御塔可升级到 3 级。</span></div>
          <div><i></i><span>向日葵产出金币，冰晶菇减速，南瓜炮清理成群敌人。</span></div>
          <div><i></i><span>每 5 波出现南瓜王，守住第 20 波即可获胜。</span></div>
        </div>
        <div class="mode-picker">
          <button class="mode-button" data-action="start-cozy"><b>悠闲耕作</b><small>25 心 · 更多金币 · 敌人较弱</small></button>
          <button class="mode-button recommended" data-action="start-standard"><b>标准守护</b><small>20 心 · 完整体验</small></button>
        </div>
      </div>`);
  }

  function showHelp() {
    helpReturn = { state, html: overlay.innerHTML };
    if (state === "playing") state = "paused";
    showOverlay(`
      <div class="overlay-card">
        <div class="overlay-kicker">FARMER'S HANDBOOK</div>
        <h2>守护手册</h2>
        <div class="help-list">
          <div><i></i><span>1—5 选择防御塔，点击草地建造，右键或 Esc 取消。</span></div>
          <div><i></i><span>点击已建造的塔可升级或出售，出售返还 70% 投入。</span></div>
          <div><i></i><span>空格提前开始下一波；P 暂停；右下角可切换 2 倍速。</span></div>
          <div><i></i><span>敌人抵达农舍会扣除之心，之心归零则游戏结束。</span></div>
          <div><i></i><span>防御塔升到 2 级后可选择进化分支，3 级时威力更强。</span></div>
          <div><i></i><span>四种魔法可造成伤害、减速、恢复农舍或眩晕敌人。</span></div>
        </div>
        <div class="overlay-actions"><button class="primary-button" data-action="resume-help"><span>知道了</span><small>BACK TO FARM</small></button></div>
      </div>`);
  }

  function togglePause() {
    if (state === "playing") {
      state = "paused";
      showOverlay(`
        <div class="overlay-card">
          <div class="overlay-kicker">TAKE A BREATH</div>
          <h2>休息一下</h2>
          <p>农田里的时间暂停了，你的防御塔也在等你回来。</p>
          <div class="overlay-actions"><button class="primary-button" data-action="resume"><span>继续守护</span><small>RESUME</small></button></div>
        </div>`);
    } else if (state === "paused") {
      state = "playing";
      hideOverlay();
    }
    updateUI(true);
  }

  function showOverlay(html) {
    overlay.innerHTML = html;
    overlay.classList.add("visible");
  }

  function hideOverlay() {
    overlay.classList.remove("visible");
    overlay.innerHTML = "";
  }

  function showToast(text) {
    toastEl.textContent = text;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 1900);
  }

  function update(dt) {
    game.time += dt;
    if (game.comboTimer > 0) {
      game.comboTimer -= dt;
      if (game.comboTimer <= 0) game.combo = 0;
    }
    game.enemies.forEach((e) => { e.hitFlash = Math.max(0, e.hitFlash - dt); });
    game.towers.forEach((t) => { t.recoil = Math.max(0, t.recoil - dt * 5); });
    Object.keys(game.skills).forEach((k) => { game.skills[k] = Math.max(0, game.skills[k] - dt); });
    if (game.banner) {
      game.banner.life -= dt;
      if (game.banner.life <= 0) game.banner = null;
    }
    if (game.flash) {
      game.flash.life -= dt;
      if (game.flash.life <= 0) game.flash = null;
    }
    shake = Math.max(0, shake - dt * 18);

    if (game.waveActive) {
      game.waveTime += dt;
      while (game.spawnQueue.length && game.spawnQueue[0].at <= game.waveTime) spawnEnemy(game.spawnQueue.shift());
    } else if (game.wave > 0 && game.wave < TOTAL_WAVES) {
      game.intermission -= dt;
      if (game.intermission <= 0) startWave();
    }

    for (const e of game.enemies) {
      if (e.dead) continue;
      if (e.burnUntil > game.time) {
        damageEnemy(e, e.burnDps * dt, "#ffb15c", true, true);
        if (e.dead) continue;
      }
      if (e.trait === "regen" && e.hp < e.maxHp) e.hp = Math.min(e.maxHp, e.hp + e.maxHp * .009 * dt);
      if (e.type === "mushroom") {
        e.healTimer -= dt;
        if (e.healTimer <= 0) {
          e.healTimer = 3.2;
          let healed = false;
          for (const ally of game.enemies) {
            if (!ally.dead && ally.id !== e.id && ally.hp < ally.maxHp && Math.hypot(ally.x - e.x, ally.y - e.y) < 82) {
              ally.hp = Math.min(ally.maxHp, ally.hp + ally.maxHp * .06);
              addFloater(ally.x, ally.y - 34, "+", "#a8e27d", 12);
              healed = true;
            }
          }
          if (healed) game.effects.push({ type: "heal", x: e.x, y: e.y - 12, life: .55, maxLife: .55 });
        }
      }
      if (e.stunUntil > game.time) continue;
      const slowed = e.slowUntil > game.time;
      const eventSlow = game.event.id === "rain" ? .92 : 1;
      const factor = (slowed ? e.slowFactor : 1) * eventSlow;
      e.progress += e.speed * factor * dt;
      const p = pointAtDistance(e.progress);
      e.x = p.x; e.y = p.y;
      if (e.progress >= PATH_LENGTH) {
        e.dead = true;
        e.escaped = true;
        game.hearts = Math.max(0, game.hearts - e.damage);
        shake = Math.max(shake, e.type === "boss" ? 10 : 4);
        game.flash = { color: "190,66,48", life: .25, maxLife: .25 };
        addFloater(900, 430, `-${e.damage} 心`, "#ffb4a2", 15);
        playSound("hurt");
        if (game.hearts <= 0) {
          endGame(false);
          return;
        }
      }
    }

    for (const tower of game.towers) {
      const stats = towerStats(tower);
      if (tower.type === "sunflower") {
        tower.generateTimer -= dt;
        if (tower.generateTimer <= 0) {
          tower.generateTimer += stats.generateRate * (game.event.id === "rain" ? .75 : 1);
          const income = Math.round(stats.generate);
          game.coins += income;
          game.earned += income;
          addFloater(tower.x + rand(-6, 6), tower.y - 40, `+${income}`, "#ffe082", 11);
          addParticles(tower.x, tower.y - 28, "#f4d365", 5);
        }
        continue;
      }
      let haste = game.event.id === "windy" ? .15 : 0;
      for (const auraTower of game.towers) {
        if (auraTower.type !== "sunflower" || auraTower.branch !== "aura") continue;
        const auraStats = towerStats(auraTower);
        if (Math.hypot(auraTower.x - tower.x, auraTower.y - tower.y) <= auraStats.auraRange) haste += auraStats.aura;
      }
      tower.cooldown -= dt * (1 + haste);
      const target = findTarget(tower, stats.range);
      if (!target) continue;
      tower.angle = Math.atan2(target.y - tower.y, target.x - tower.x);
      if (tower.cooldown > 0) continue;
      tower.cooldown = stats.rate;
      tower.recoil = 1;
      const origin = { x: tower.x, y: tower.y - 27 };
      if (tower.type === "wind") {
        const hit = new Set();
        let current = target;
        let chainDamage = stats.damage;
        for (let i = 0; i <= stats.chain && current; i++) {
          hit.add(current.id);
          damageEnemy(current, chainDamage, "#e7d6ff");
          const from = i === 0 ? origin : { x: current.x, y: current.y - 15 };
          game.effects.push({ type: "chain", x1: from.x, y1: from.y, x2: current.x, y2: current.y - 15, life: .18, maxLife: .18 });
          chainDamage *= .72;
          let next = null, best = 92;
          for (const e of game.enemies) {
            if (e.dead || hit.has(e.id)) continue;
            const d = Math.hypot(e.x - current.x, e.y - current.y);
            if (d < best) { best = d; next = e; }
          }
          current = next;
        }
        playSound("wind");
      } else {
        game.projectiles.push({
          type: tower.type, x: origin.x, y: origin.y, target, speed: TOWER_TYPES[tower.type].projectileSpeed,
          damage: stats.damage, splash: stats.splash || 0, life: 2.2,
          tx: target.x, ty: target.y - 12, color: TOWER_TYPES[tower.type].color,
          pierce: stats.pierce, burn: stats.burn, burnTime: stats.burnTime,
          slow: stats.slow, freeze: stats.freeze, freezeTime: stats.freezeTime
        });
        if (tower.type === "pea") playSound("shoot");
        else if (tower.type === "pumpkin") playSound("pumpkin");
        else playSound("frost");
      }
    }

    for (const p of game.projectiles) {
      p.life -= dt;
      if (p.target && !p.target.dead) { p.tx = p.target.x; p.ty = p.target.y - 12; }
      const dx = p.tx - p.x, dy = p.ty - p.y;
      const d = Math.hypot(dx, dy);
      if (d <= p.speed * dt + 5) {
        p.x = p.tx; p.y = p.ty; p.life = 0;
        if (p.type === "pumpkin") {
          game.effects.push({ type: "blast", x: p.x, y: p.y, radius: p.splash, life: .35, maxLife: .35 });
          addParticles(p.x, p.y, "#eda04b", 12);
          for (const e of game.enemies) {
            if (e.dead || Math.hypot(e.x - p.x, e.y - p.y) > p.splash) continue;
            damageEnemy(e, p.damage, "#ffd18a", p.pierce);
            if (p.burn && !e.dead) {
              e.burnDps = Math.max(e.burnDps, p.burn);
              e.burnUntil = Math.max(e.burnUntil, game.time + p.burnTime);
            }
          }
          playSound("boom");
        } else if (p.target && !p.target.dead) {
          damageEnemy(p.target, p.damage, p.type === "frost" ? "#c9f5f4" : "#d9f0a7", p.pierce);
          if (p.type === "frost" && !p.target.dead) {
            applySlow(p.target, p.slow, 2.2);
            if (p.freeze && Math.random() < p.freeze) p.target.stunUntil = Math.max(p.target.stunUntil, game.time + p.freezeTime);
          }
        }
      } else {
        p.x += dx / d * p.speed * dt;
        p.y += dy / d * p.speed * dt;
      }
    }

    game.enemies = game.enemies.filter((e) => !e.dead);
    game.projectiles = game.projectiles.filter((p) => p.life > 0);
    updateParticles(dt);

    if (game.waveActive && game.spawnQueue.length === 0 && game.enemies.length === 0) completeWave();
  }

  function updateParticles(dt) {
    for (const p of game.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += p.gravity * dt;
    }
    game.particles = game.particles.filter((p) => p.life > 0);
    for (const f of game.floaters) { f.life -= dt; f.y -= 24 * dt; }
    game.floaters = game.floaters.filter((f) => f.life > 0);
    for (const e of game.effects) e.life -= dt;
    game.effects = game.effects.filter((e) => e.life > 0);
  }

  function drawAmbient(g, t) {
    g.save();
    for (let i = 0; i < 3; i++) {
      const x = ((t * (7 + i * 2) + i * 390) % 1380) - 210;
      const y = 55 + i * 178;
      g.globalAlpha = .055;
      rect(g, x, y, 150, 42, "#274a2d");
      rect(g, x + 28, y - 18, 92, 28, "#274a2d");
      rect(g, x + 58, y + 30, 110, 20, "#274a2d");
    }
    g.globalAlpha = 1;
    for (let i = 0; i < 5; i++) {
      const x = 90 + i * 173 + Math.sin(t * .7 + i * 2) * 28;
      const y = 70 + (i % 3) * 142 + Math.cos(t * .9 + i) * 18;
      const flap = Math.sin(t * 9 + i) > 0;
      rect(g, x - 3, y - 2, 3, 4, flap ? "#fff0a6" : "#e8a65d");
      rect(g, x + 1, y - 2, 3, 4, flap ? "#fff7cf" : "#f3c27a");
      rect(g, x, y, 1, 3, "#6d5436");
    }
    for (let i = 0; i < 9; i++) {
      const x = (i * 131 + t * (10 + i % 3 * 4)) % (W + 40) - 20;
      const y = (i * 97 + t * (13 + i % 2 * 5)) % (H + 30) - 15;
      g.globalAlpha = .45 + Math.sin(t * 2 + i) * .2;
      rect(g, x, y, 4, 2, i % 2 ? "#d8c46c" : "#b7ce72");
    }
    g.restore();

    g.save();
    const pulse = .5 + Math.sin(t * 4) * .15;
    g.globalAlpha = pulse;
    pixelEllipse(g, 20, 151, 24, 18, "#4e416e");
    g.globalAlpha = .8;
    pixelEllipse(g, 20, 151, 16, 12, "#77609b");
    g.globalAlpha = 1;
    for (let i = 0; i < 6; i++) {
      const a = t * 2 + i * TAU / 6;
      const r = 20 + Math.sin(t * 3 + i) * 4;
      rect(g, 20 + Math.cos(a) * r, 151 + Math.sin(a) * r * .65, 3, 3, i % 2 ? "#c7a7e8" : "#91d3a4");
    }
    g.restore();

    if (game.hearts <= Math.max(5, game.maxHearts * .3)) {
      g.save();
      for (let i = 0; i < 5; i++) {
        const phase = (t * 20 + i * 13) % 65;
        g.globalAlpha = .3 * (1 - phase / 65);
        pixelEllipse(g, 924 + Math.sin(t * 2 + i) * 6, 394 - phase, 7 + phase * .16, 6 + phase * .12, "#4b4940");
      }
      g.restore();
    }
  }

  function drawWeather(g, t) {
    if (game.weather === "rain") {
      g.save();
      g.strokeStyle = "rgba(190,225,231,.55)";
      g.lineWidth = 2;
      for (let i = 0; i < 72; i++) {
        const x = (i * 83 + t * 120) % (W + 80) - 40;
        const y = (i * 47 + t * 310) % (H + 40) - 20;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x - 5, y + 13); g.stroke();
      }
      g.globalAlpha = .08;
      rect(g, 0, 0, W, H, "#3d6f86");
      g.restore();
    } else if (game.weather === "wind") {
      g.save();
      g.strokeStyle = "rgba(240,248,214,.42)";
      g.lineWidth = 2;
      for (let i = 0; i < 7; i++) {
        const x = ((t * (65 + i * 4) + i * 170) % 1200) - 120;
        const y = 65 + i * 73 + Math.sin(t * 2 + i) * 12;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + 54, y - 5); g.lineTo(x + 70, y + 3); g.stroke();
      }
      g.restore();
    }
  }

  function draw() {
    const ctx = sctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, scene.width, scene.height);
    ctx.save();
    ctx.scale(.5, .5);
    ctx.imageSmoothingEnabled = false;
    if (shake > 0) ctx.translate(rand(-shake, shake), rand(-shake, shake));
    ctx.translate(-cameraX, 0);
    ctx.drawImage(background, 0, 0, W, H);
    drawAmbient(ctx, visualTime);

    const t = visualTime;
    ctx.save();
    ctx.globalAlpha = .55;
    for (let i = 0; i < 3; i++) {
      const phase = (t * 13 + i * 17) % 52;
      pixelEllipse(ctx, 747 + i * 45, 78 + phase * .35, 10 + phase * .25, 2, "#b6e5e2");
    }
    ctx.restore();

    ctx.save();
    for (let i = 0; i < 4; i++) {
      const phase = (t * 15 + i * 14) % 58;
      ctx.globalAlpha = .26 * (1 - phase / 58);
      pixelEllipse(ctx, 924 + Math.sin(t + i) * 5, 402 - phase, 6 + phase * .18, 5 + phase * .12, "#f3ead2");
    }
    ctx.restore();

    const wm = ZONES[3];
    ctx.save();
    ctx.translate(wm.x + wm.w / 2, wm.y + 29);
    ctx.rotate(t * .32);
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      rect(ctx, -3, -34, 6, 34, "#d7c18b");
      rect(ctx, -8, -31, 16, 17, "#f1e2b5");
      rect(ctx, -8, -31, 16, 3, "#b58c55");
      rect(ctx, -8, -17, 16, 3, "#b58c55");
    }
    rect(ctx, -5, -5, 10, 10, "#805737");
    ctx.restore();

    for (const tower of game.towers) {
      if (tower.type !== "sunflower" || tower.branch !== "aura") continue;
      const s = towerStats(tower);
      ctx.save();
      ctx.globalAlpha = .12 + Math.sin(t * 2 + tower.x) * .035;
      ctx.beginPath(); ctx.arc(tower.x, tower.y, s.auraRange, 0, TAU);
      ctx.fillStyle = "#f7e89a"; ctx.fill();
      ctx.globalAlpha = .45;
      ctx.strokeStyle = "#f4dc7d"; ctx.lineWidth = 2; ctx.setLineDash([4, 8]); ctx.stroke();
      ctx.restore();
    }

    if (game.selectedTower) {
      const s = towerStats(game.selectedTower);
      if (s.range) {
        ctx.beginPath();
        ctx.arc(game.selectedTower.x, game.selectedTower.y, s.range, 0, TAU);
        ctx.fillStyle = "rgba(255,247,196,.12)";
        ctx.fill();
        ctx.strokeStyle = "rgba(255,247,196,.72)";
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    const drawables = [
      ...game.towers.map((o) => ({ kind: "tower", y: o.y, obj: o })),
      ...game.enemies.map((o) => ({ kind: "enemy", y: o.y, obj: o }))
    ].sort((a, b) => a.y - b.y);

    for (const d of drawables) {
      if (d.kind === "tower") {
        const tower = d.obj;
        pixelEllipse(ctx, tower.x + 2, tower.y + 2, tower.type === "pumpkin" ? 19 : 16, 6, "rgba(48,69,33,.24)");
        ctx.save();
        if (tower.recoil > 0) ctx.translate(-Math.cos(tower.angle) * tower.recoil * 2, -Math.sin(tower.angle) * tower.recoil * 2);
        drawTowerSprite(ctx, tower.type, tower.x, tower.y, tower.level, t, 1, tower.branch);
        ctx.restore();
      } else {
        drawEnemySprite(ctx, d.obj, t);
      }
    }

    for (const p of game.projectiles) {
      ctx.save();
      ctx.translate(Math.round(p.x), Math.round(p.y));
      if (p.type === "pea") {
        pixelEllipse(ctx, 0, 0, 5, 5, "#416f32");
        pixelEllipse(ctx, -1, -1, 4, 4, "#92c95b");
        rect(ctx, -2, -3, 2, 2, "#d5ed93");
      } else if (p.type === "pumpkin") {
        ctx.rotate(t * 9);
        rect(ctx, -7, -6, 14, 12, "#a95429");
        rect(ctx, -5, -8, 10, 16, "#e78b35");
        rect(ctx, -2, -9, 4, 18, "#f2a347");
        rect(ctx, -1, -11, 3, 4, "#60773a");
      } else if (p.type === "frost") {
        ctx.rotate(Math.PI / 4);
        rect(ctx, -4, -4, 8, 8, "#5da9bd");
        rect(ctx, -2, -6, 4, 12, "#bceff0");
        rect(ctx, -6, -2, 12, 4, "#d9ffff");
      }
      ctx.restore();
    }

    for (const e of game.effects) {
      const k = 1 - e.life / e.maxLife;
      ctx.save();
      ctx.globalAlpha = 1 - k;
      if (e.type === "blast") {
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.radius * (.35 + k * .8), 0, TAU);
        ctx.fillStyle = "rgba(255,190,86,.25)";
        ctx.fill();
        ctx.strokeStyle = "#ffe2a0";
        ctx.lineWidth = 4 * (1 - k) + 1;
        ctx.stroke();
      } else if (e.type === "bossSpawn") {
        ctx.strokeStyle = "#c99ae2"; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(e.x, e.y, 20 + k * 90, 0, TAU); ctx.stroke();
        ctx.strokeStyle = "#f0d28a"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(e.x, e.y, 10 + k * 60, 0, TAU); ctx.stroke();
      } else if (e.type === "chain") {
        ctx.beginPath();
        ctx.moveTo(e.x1, e.y1);
        const mx = (e.x1 + e.x2) / 2 + rand(-8, 8), my = (e.y1 + e.y2) / 2 + rand(-8, 8);
        ctx.lineTo(mx, my); ctx.lineTo(e.x2, e.y2);
        ctx.strokeStyle = "#e8dcff"; ctx.lineWidth = 3; ctx.stroke();
        ctx.strokeStyle = "#a988d1"; ctx.lineWidth = 1; ctx.stroke();
      } else if (e.type === "breeze") {
        ctx.strokeStyle = "#d9f4e8"; ctx.lineWidth = 5;
        for (let i = 0; i < 5; i++) {
          const y = 80 + i * 105 + Math.sin(t * 3 + i) * 15;
          ctx.beginPath(); ctx.moveTo(-60 + k * 150, y); ctx.lineTo(W + 60 - k * 150, y - 20); ctx.stroke();
        }
      } else if (e.type === "heal") {
        ctx.strokeStyle = "#a9e27d"; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(e.x, e.y, 12 + k * 42, 0, TAU); ctx.stroke();
        rect(ctx, e.x - 3, e.y - 10, 6, 20, "#c9f29d");
        rect(ctx, e.x - 10, e.y - 3, 20, 6, "#c9f29d");
      } else if (e.type === "scarecrow") {
        const y = 250 - k * 30;
        rect(ctx, W / 2 - 5, y - 40, 10, 70, "#7b5535");
        rect(ctx, W / 2 - 30, y - 25, 60, 7, "#9a7045");
        rect(ctx, W / 2 - 14, y - 58, 28, 25, "#d8b86f");
        rect(ctx, W / 2 - 20, y - 64, 40, 8, "#8a643a");
        rect(ctx, W / 2 - 9, y - 51, 4, 4, "#5b442d");
        rect(ctx, W / 2 + 5, y - 51, 4, 4, "#5b442d");
      } else if (e.type === "sun") {
        const grad = ctx.createRadialGradient(e.x, e.y, 10, e.x, e.y, 120 + k * 480);
        grad.addColorStop(0, "rgba(255,247,184,.8)");
        grad.addColorStop(1, "rgba(255,226,110,0)");
        ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
      }
      ctx.restore();
    }

    for (const p of game.particles) {
      ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
      rect(ctx, p.x, p.y, p.size, p.size, p.color);
    }
    ctx.globalAlpha = 1;
    for (const f of game.floaters) {
      ctx.globalAlpha = clamp(f.life / f.maxLife, 0, 1);
      ctx.font = `bold ${f.size}px "Microsoft YaHei", sans-serif`;
      ctx.textAlign = "center";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(64,48,29,.7)";
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;

    if (game.selectedBuild && hover.inside && state === "playing") drawBuildGhost();
    drawWeather(ctx, t);
    if (game.banner) drawBanner();

    const night = game.waveActive && game.wave % 5 === 0;
    if (night) {
      ctx.fillStyle = "rgba(35,43,78,.22)";
      ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 18; i++) {
        const x = (i * 137 + 41) % W, y = (i * 83 + 57) % H;
        const a = .3 + Math.sin(t * 2 + i) * .25;
        ctx.globalAlpha = a;
        rect(ctx, x, y, 3, 3, "#f6e889");
      }
      ctx.globalAlpha = 1;
    }

    const vignette = ctx.createRadialGradient(W / 2, H / 2, H * .28, W / 2, H / 2, W * .68);
    vignette.addColorStop(0, "rgba(45,55,25,0)");
    vignette.addColorStop(1, "rgba(45,55,25,.16)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, W, H);

    if (game.flash) {
      ctx.fillStyle = `rgba(${game.flash.color},${(game.flash.life / game.flash.maxLife) * .3})`;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
    outCtx.imageSmoothingEnabled = false;
    outCtx.clearRect(0, 0, canvas.width, canvas.height);
    outCtx.drawImage(scene, 0, 0, canvas.width, canvas.height);
  }

  function drawBuildGhost() {
    const ctx = sctx;
    const x = Math.round(hover.x / 20) * 20;
    const y = Math.round(hover.y / 20) * 20;
    const valid = canPlace(x, y) && game.coins >= TOWER_TYPES[game.selectedBuild].cost;
    const def = TOWER_TYPES[game.selectedBuild];
    ctx.save();
    if (def.range) {
      ctx.beginPath(); ctx.arc(x, y, def.range, 0, TAU);
      ctx.fillStyle = valid ? "rgba(216,255,166,.12)" : "rgba(255,120,100,.12)";
      ctx.fill();
      ctx.strokeStyle = valid ? "rgba(230,255,190,.75)" : "rgba(255,150,130,.8)";
      ctx.lineWidth = 2; ctx.setLineDash([5, 5]); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.strokeStyle = valid ? "#e6ffb5" : "#ff9d89";
    ctx.lineWidth = 3;
    ctx.strokeRect(x - 19, y - 10, 38, 14);
    drawTowerSprite(ctx, game.selectedBuild, x, y, 1, visualTime, .65);
    if (!valid) {
      ctx.fillStyle = "rgba(160,48,35,.22)";
      ctx.fillRect(x - 20, y - 55, 40, 60);
    }
    ctx.restore();
  }

  function drawBanner() {
    const ctx = sctx;
    const b = game.banner;
    const k = 1 - b.life / b.maxLife;
    const alpha = b.life < .4 ? b.life / .4 : Math.min(1, k * 6);
    ctx.save();
    ctx.globalAlpha = alpha;
    const y = 62 - k * 8;
    const centerX = cameraX + viewW / 2;
    rect(ctx, centerX - 125, y - 28, 250, 55, "rgba(67,47,28,.72)");
    rect(ctx, centerX - 121, y - 24, 242, 47, "rgba(255,246,214,.94)");
    ctx.textAlign = "center";
    ctx.fillStyle = "#486b34";
    ctx.font = 'bold 24px "Microsoft YaHei", sans-serif';
    ctx.fillText(b.title, centerX, y);
    ctx.fillStyle = "#8a6a43";
    ctx.font = '11px "Microsoft YaHei", sans-serif';
    ctx.fillText(b.sub, centerX, y + 17);
    ctx.restore();
  }

  function selectBuild(type) {
    if (state !== "playing") return;
    ensureAudio();
    game.selectedBuild = game.selectedBuild === type ? null : type;
    game.selectedTower = null;
    playSound("select");
    updateUI(true);
  }

  function renderDetail() {
    const panel = $("detailPanel");
    const title = $("detailTitle");
    const tag = $("detailTag");
    const content = $("detailContent");
    const tower = game.selectedTower;
    const build = game.selectedBuild;
    const key = tower ? `tower-${tower.id}-${tower.level}-${tower.branch || "none"}` : build ? `build-${build}` : "tip";
    if (key === detailKey) return;
    detailKey = key;

    if (tower) {
      const def = TOWER_TYPES[tower.type];
      const s = towerStats(tower);
      title.textContent = def.name;
      tag.textContent = tower.branch ? BRANCHES[tower.type][tower.branch].name : `LV.${tower.level}`;
      const stats = tower.type === "sunflower"
        ? [[`+${Math.round(s.generate)}`, "金币"], [s.generateRate.toFixed(1) + "s", "产出"], [tower.level, "等级"]]
        : [[Math.round(s.damage), "伤害"], [s.range, "射程"], [s.rate.toFixed(2) + "s", "间隔"]];
      const needsBranch = tower.level === 2 && !tower.branch;
      const actions = needsBranch
        ? `<div class="branch-grid">${Object.entries(BRANCHES[tower.type]).map(([id, b]) => `<button class="branch-button" data-branch="${id}"><b>${b.name}</b><small>${b.desc}</small></button>`).join("")}</div>`
        : `<div class="detail-actions">
          <button class="upgrade-button" data-action="upgrade" ${tower.level >= 3 ? "disabled" : ""}>${tower.level >= 3 ? "已满级" : `升级 · ${upgradeCost(tower)} 金币`}</button>
          <button class="sell-button" data-action="sell">出售 · ${sellValue(tower)}</button>
        </div>`;
      content.innerHTML = `
        <div class="detail-title-row"><span class="tower-portrait ${tower.type}"></span><div><h3>${def.name}</h3><span>${tower.branch ? BRANCHES[tower.type][tower.branch].name : def.tag}</span></div></div>
        <div class="detail-stats">${stats.map((v) => `<div><b>${v[0]}</b><small>${v[1]}</small></div>`).join("")}</div>
        ${needsBranch ? `<p class="branch-hint">选择进化方向，本选择不可撤销。</p>` : ""}
        ${actions}`;
      const portrait = content.querySelector(".tower-portrait");
      const c = document.createElement("canvas"); c.width = 48; c.height = 48;
      const g = c.getContext("2d"); g.scale(.82, .82);
      drawTowerSprite(g, tower.type, 29, 48, tower.level, 0, 1, tower.branch);
      portrait.appendChild(c);
    } else if (build) {
      const def = TOWER_TYPES[build];
      title.textContent = def.name;
      tag.textContent = "建造中";
      const stats = build === "sunflower"
        ? [[def.generate, "金币"], [def.generateRate + "s", "产出"], [def.cost, "造价"]]
        : [[def.damage, "伤害"], [def.range, "射程"], [def.cost, "造价"]];
      content.innerHTML = `
        <div class="detail-title-row"><span class="tower-portrait ${build}"></span><div><h3>${def.name}</h3><span>${def.tag}</span></div></div>
        <p>${def.desc}</p>
        <div class="detail-stats">${stats.map((v) => `<div><b>${v[0]}</b><small>${v[1]}</small></div>`).join("")}</div>
        <div class="tip-row"><span class="mini-dot green"></span>点击草地放置，右键取消</div>`;
      const portrait = content.querySelector(".tower-portrait");
      const c = document.createElement("canvas"); c.width = 48; c.height = 48;
      const g = c.getContext("2d"); g.scale(.82, .82);
      drawTowerSprite(g, build, 29, 48, 1, 0);
      portrait.appendChild(c);
    } else {
      title.textContent = "守护提示";
      tag.textContent = "TIP";
      content.innerHTML = `<p>把防御塔建在道路两侧。向日葵产出金币，豌豆负责输出，冰晶菇能让敌人慢下来。</p><div class="tip-row"><span class="mini-dot green"></span>绿色光圈表示可以建造</div><div class="tip-row"><span class="mini-dot red"></span>道路、水池和农舍不能建造</div>`;
    }
  }

  function setStat(id, value) {
    const el = $(id);
    const text = String(value);
    if (el.textContent === text) return;
    el.textContent = text;
    el.classList.remove("bump");
    void el.offsetWidth;
    el.classList.add("bump");
    setTimeout(() => el.classList.remove("bump"), 240);
  }

  function updateUI(force = false) {
    setStat("heartsValue", game.hearts);
    setStat("coinsValue", game.coins);
    setStat("waveValue", game.wave);
    const nextBtn = $("nextWaveBtn");
    nextBtn.disabled = state !== "playing" || game.waveActive || game.wave >= TOTAL_WAVES;
    nextBtn.classList.toggle("ready", !nextBtn.disabled);
    nextBtn.querySelector("span").textContent = game.waveActive ? `第 ${game.wave} 波进行中` : game.wave >= TOTAL_WAVES ? "全部波次完成" : `开始第 ${game.wave + 1} 波`;
    nextBtn.querySelector("small").textContent = game.waveActive ? "IN BATTLE" : game.wave >= TOTAL_WAVES ? "COMPLETE" : "READY";
    $("speedLabel").textContent = `${game.speed}× 速度`;

    let status = "布置你的第一道防线";
    if (state === "paused") status = "游戏已暂停";
    else if (state === "won") status = "丰收节守护成功";
    else if (state === "lost") status = "农舍失守";
    else if (game.waveActive) status = `第 ${game.wave} 波 · 剩余 ${game.enemies.length + game.spawnQueue.length}`;
    else if (game.wave > 0 && game.wave < TOTAL_WAVES) status = `休整中 · ${Math.max(0, Math.ceil(game.intermission))} 秒后下一波`;
    $("waveStatus").textContent = status;
    const previewWave = game.waveActive ? game.wave : Math.min(TOTAL_WAVES, game.wave + 1);
    $("wavePreview").textContent = wavePreview(previewWave);
    $("dayLabel").textContent = game.weather === "rain" ? "春雨绵绵" : game.weather === "wind" ? "风吹麦浪" : game.waveActive && game.wave % 5 === 0 ? "暮色降临" : game.wave >= 15 ? "丰收节前夜" : "晴朗的早晨";

    const eventChip = $("eventChip");
    if (eventChip.dataset.event !== game.event.id) {
      eventChip.dataset.event = game.event.id;
      eventChip.className = `event-chip event-${game.event.id}`;
      eventChip.innerHTML = `<i></i><b>${game.event.name}</b><small>${game.event.desc}</small>`;
    }
    const progress = game.waveActive ? clamp((game.waveTotal - game.spawnQueue.length - game.enemies.length) / game.waveTotal, 0, 1) : game.wave > 0 ? 1 : 0;
    $("waveProgressBar").style.width = `${progress * 100}%`;
    const comboChip = $("comboChip");
    comboChip.classList.toggle("active", game.combo >= 5);
    comboChip.innerHTML = `丰收连击 <b>×${game.combo}</b>`;
    $("detailPanel").classList.toggle("has-selection", !!game.selectedTower || (!isTouchLayout() && !!game.selectedBuild));

    document.querySelectorAll(".tower-card").forEach((card) => {
      const type = card.dataset.tower;
      card.classList.toggle("active", game.selectedBuild === type);
      card.classList.toggle("unaffordable", game.coins < TOWER_TYPES[type].cost);
    });
    document.querySelectorAll(".skill-button").forEach((btn) => {
      const key = btn.dataset.skill;
      const remaining = game.skills[key];
      btn.style.setProperty("--cool", `${remaining / SKILLS[key].cooldown * 100}%`);
      btn.classList.toggle("cooling", remaining > 0);
      btn.disabled = state !== "playing" || remaining > 0;
      btn.title = remaining > 0 ? `${SKILLS[key].name} · ${Math.ceil(remaining)} 秒` : SKILLS[key].name;
    });
    renderDetail();
  }

  function ensureAudio() {
    if (game.muted) return;
    if (!audioCtx) {
      try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) { return; }
    }
    if (audioCtx.state === "suspended") audioCtx.resume();
  }

  function tone(freq, duration, type = "sine", volume = .025, endFreq = null, delay = 0) {
    if (game.muted || !audioCtx) return;
    const start = audioCtx.currentTime + delay;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, start + duration);
    gain.gain.setValueAtTime(.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + .008);
    gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
    osc.connect(gain); gain.connect(audioCtx.destination);
    osc.start(start); osc.stop(start + duration + .02);
  }

  function playSound(name) {
    if (game.muted) return;
    ensureAudio();
    if (!audioCtx) return;
    const now = performance.now();
    if (name === "shoot") {
      if (now - lastShotSound < 90) return;
      lastShotSound = now;
      tone(520, .06, "square", .009, 760);
    } else if (name === "pumpkin") tone(150, .12, "triangle", .018, 85);
    else if (name === "frost") tone(880, .1, "sine", .012, 1320);
    else if (name === "wind") tone(420, .12, "sine", .014, 980);
    else if (name === "boom") { tone(90, .22, "sawtooth", .025, 35); tone(180, .12, "triangle", .018, 60); }
    else if (name === "build") { tone(330, .08, "triangle", .022); tone(440, .1, "triangle", .02, null, .07); }
    else if (name === "upgrade") { tone(440, .09, "triangle", .022); tone(660, .1, "triangle", .022, null, .08); tone(880, .14, "triangle", .02, null, .16); }
    else if (name === "sell") { tone(620, .08, "triangle", .018, 420); }
    else if (name === "select") tone(540, .045, "square", .008, 620);
    else if (name === "error") tone(160, .12, "sawtooth", .015, 110);
    else if (name === "wave") { tone(392, .12, "triangle", .022); tone(523, .12, "triangle", .022, null, .12); tone(659, .2, "triangle", .022, null, .24); }
    else if (name === "clear") { tone(523, .1, "triangle", .02); tone(659, .1, "triangle", .02, null, .1); tone(784, .18, "triangle", .02, null, .2); }
    else if (name === "hurt") tone(130, .2, "sawtooth", .025, 65);
    else if (name === "heal") { tone(523, .1, "sine", .02); tone(784, .16, "sine", .02, null, .1); }
    else if (name === "magic") { tone(660, .18, "sine", .02, 990); tone(990, .2, "sine", .018, 1320, .1); }
    else if (name === "breeze") tone(700, .35, "sine", .014, 350);
    else if (name === "boss") { tone(110, .25, "sawtooth", .03, 55); tone(220, .2, "triangle", .02, 110, .1); }
    else if (name === "win") [523,659,784,1047].forEach((f,i) => tone(f,.25,"triangle",.025,null,i*.15));
    else if (name === "lose") [392,330,262,196].forEach((f,i) => tone(f,.25,"triangle",.022,null,i*.16));
  }

  function canvasPoint(event) {
    const r = canvas.getBoundingClientRect();
    return {
      x: cameraX + (event.clientX - r.left) / r.width * viewW,
      y: (event.clientY - r.top) / r.height * viewH
    };
  }

  function handleCanvasTap(p) {
    if (state !== "playing") return;
    ensureAudio();
    hover.x = p.x; hover.y = p.y; hover.inside = true;
    if (game.selectedBuild) {
      placeTower(game.selectedBuild, Math.round(p.x / 20) * 20, Math.round(p.y / 20) * 20);
      return;
    }
    let picked = null;
    const hitRadius = isTouchLayout() ? 48 : 34;
    for (const t of game.towers) if (Math.hypot(t.x - p.x, t.y - p.y + 15) < hitRadius) picked = t;
    game.selectedTower = picked;
    if (picked) playSound("select");
    updateUI(true);
  }

  canvas.addEventListener("pointermove", (e) => {
    const p = canvasPoint(e);
    hover.x = p.x; hover.y = p.y; hover.inside = true;
    if (!pointerSession || !isTouchLayout() || game.selectedBuild) return;
    const dx = e.clientX - pointerSession.startX;
    if (Math.abs(dx) > 7) pointerSession.dragged = true;
    if (pointerSession.dragged) {
      const r = canvas.getBoundingClientRect();
      cameraX = clamp(pointerSession.cameraStart - dx / r.width * viewW, 0, W - viewW);
      canvas.style.cursor = "grabbing";
    }
  });
  canvas.addEventListener("pointerleave", () => { hover.inside = false; });
  canvas.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    game.selectedBuild = null;
    game.selectedTower = null;
    updateUI(true);
  });
  canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || state !== "playing") return;
    ensureAudio();
    pointerSession = {
      id: e.pointerId, startX: e.clientX, startY: e.clientY,
      cameraStart: cameraX, dragged: false
    };
    try { canvas.setPointerCapture?.(e.pointerId); } catch (_) {}
  });
  canvas.addEventListener("pointerup", (e) => {
    if (!pointerSession || pointerSession.id !== e.pointerId) return;
    const session = pointerSession;
    pointerSession = null;
    canvas.style.cursor = "";
    if (!session.dragged) handleCanvasTap(canvasPoint(e));
  });
  canvas.addEventListener("pointercancel", () => {
    pointerSession = null;
    canvas.style.cursor = "";
  });

  $("cameraLeft").addEventListener("click", () => { cameraX = clamp(cameraX - 160, 0, W - viewW); });
  $("cameraRight").addEventListener("click", () => { cameraX = clamp(cameraX + 160, 0, W - viewW); });
  $("detailClose").addEventListener("click", () => {
    game.selectedBuild = null;
    game.selectedTower = null;
    updateUI(true);
  });

  document.querySelectorAll(".tower-card").forEach((card) => card.addEventListener("click", () => selectBuild(card.dataset.tower)));
  document.querySelectorAll(".skill-button").forEach((btn) => btn.addEventListener("click", () => castSkill(btn.dataset.skill)));
  $("nextWaveBtn").addEventListener("click", startWave);
  $("speedBtn").addEventListener("click", () => {
    game.speed = game.speed === 1 ? 2 : 1;
    updateUI(true);
  });
  $("pauseBtn").addEventListener("click", togglePause);
  $("helpBtn").addEventListener("click", showHelp);
  $("soundBtn").addEventListener("click", () => {
    game.muted = !game.muted;
    $("soundBtn").classList.toggle("muted", game.muted);
    $("soundBtn").textContent = game.muted ? "×" : "♪";
    if (!game.muted) { ensureAudio(); playSound("select"); }
  });

  overlay.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === "start" || action === "start-standard") resetGame("standard");
    else if (action === "start-cozy") resetGame("cozy");
    else if (action === "restart") resetGame(game.difficulty);
    else if (action === "menu") { state = "menu"; showMenu(); updateUI(true); }
    else if (action === "resume") togglePause();
    else if (action === "resume-help") {
      hideOverlay();
      state = helpReturn.state;
      if (helpReturn.html) {
        overlay.innerHTML = helpReturn.html;
        overlay.classList.add("visible");
      }
      updateUI(true);
    }
  });

  $("detailPanel").addEventListener("click", (e) => {
    const branchBtn = e.target.closest("[data-branch]");
    if (branchBtn && game.selectedTower) {
      chooseBranch(game.selectedTower, branchBtn.dataset.branch);
      return;
    }
    const btn = e.target.closest("[data-action]");
    if (!btn || !game.selectedTower) return;
    if (btn.dataset.action === "upgrade") upgradeTower(game.selectedTower);
    if (btn.dataset.action === "sell") sellTower(game.selectedTower);
  });

  document.addEventListener("keydown", (e) => {
    if (e.repeat) return;
    if (/^[1-5]$/.test(e.key)) {
      const types = Object.keys(TOWER_TYPES);
      selectBuild(types[Number(e.key) - 1]);
    } else if (e.code === "Space") {
      e.preventDefault();
      if (state === "playing" && !game.waveActive) startWave();
    } else if (e.key.toLowerCase() === "p") togglePause();
    else if (e.key === "Escape") {
      if (game.selectedBuild || game.selectedTower) {
        game.selectedBuild = null; game.selectedTower = null; updateUI(true);
      } else if (state === "playing" || state === "paused") togglePause();
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && state === "playing") togglePause();
  });
  window.addEventListener("resize", resizeView);
  window.visualViewport?.addEventListener("resize", resizeView);

  function frame(now) {
    const dt = Math.min((now - lastFrame) / 1000, .05);
    lastFrame = now;
    visualTime += dt;
    if (state === "playing") update(dt * game.speed);
    draw();
    updateUI();
    requestAnimationFrame(frame);
  }

  resizeView();
  buildBackground();
  makeTowerPortraits();
  updateUI(true);
  showMenu();
  requestAnimationFrame(frame);
})();
