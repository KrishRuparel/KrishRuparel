const canvas = document.querySelector("#scene");
const context = canvas.getContext("2d");
const motionButton = document.querySelector("#motion");
const hero = document.querySelector(".hero");
const record = document.querySelector(".record");
const panels = [...document.querySelectorAll(".reveal")];
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const clamp = (value) => Math.min(1, Math.max(0, value));
const ease = (value) => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};

// The piano, stage, and circuit are real 3D line geometry projected onto the canvas.
const rim = [
  [-1.42, -1.21],
  [1.42, -1.21],
  [1.42, -0.43],
  [1.35, 0.13],
  [1.19, 0.49],
  [0.97, 0.67],
  [0.78, 0.83],
  [0.59, 1.17],
  [0.32, 1.49],
  [-0.08, 1.65],
  [-0.64, 1.61],
  [-1.09, 1.43],
  [-1.34, 1.12],
  [-1.42, 0.66],
  [-1.42, -1.21],
];

function box(x1, y1, z1, x2, y2, z2) {
  const base = [
    [x1, y1, z1],
    [x2, y1, z1],
    [x2, y1, z2],
    [x1, y1, z2],
  ];
  const top = base.map(([x, , z]) => [x, y2, z]);
  return [
    [...base, base[0]],
    [...top, top[0]],
    ...base.map((point, index) => [point, top[index]]),
  ];
}

const piano = (() => {
  const atHeight = (height) => rim.map(([x, z]) => [x, height, z]);
  const lidPoint = ([x, z]) => {
    const width = x + 1.42;
    return [-1.42 + width * 0.68, 0.43 + width * 0.73, z];
  };
  const outline = [atHeight(0.12), atHeight(0.35), rim.map(lidPoint)];
  for (let i = 0; i < rim.length - 1; i++) {
    const [x, z] = rim[i];
    outline.push([
      [x, 0.12, z],
      [x, 0.35, z],
    ]);
  }
  outline.push(...box(-1.42, 0.11, -1.64, 1.42, 0.24, -1.21));
  outline.push(...box(-1.28, 0.24, -1.57, 1.28, 0.3, -1.28));
  outline.push([[0.91, 0.33, 0.62], lidPoint([1.29, 0.62])]);

  const detail = [];
  for (let key = 0; key <= 38; key++) {
    const x = -1.28 + (2.56 * key) / 38;
    detail.push([
      [x, 0.301, -1.57],
      [x, 0.301, -1.28],
    ]);
    if ([0, 1, 3, 4, 5].includes(key % 7) && key < 38) {
      detail.push(...box(x + 0.018, 0.301, -1.46, x + 0.052, 0.342, -1.28));
    }
  }
  for (let n = 0; n < 16; n++) {
    const z = -1.12 + n * 0.15;
    const right = Math.max(0.15, 1.38 - Math.max(0, z) * 0.68);
    detail.push([lidPoint([-1.4, z]), lidPoint([right, z])]);
  }
  for (const [x, z] of [
    [-1.18, -1.26],
    [1.16, -1.26],
    [-0.66, 1.34],
  ]) {
    const points = [
      [x - 0.07, -0.92, z - 0.07],
      [x + 0.07, -0.92, z - 0.07],
      [x + 0.07, -0.92, z + 0.07],
      [x - 0.07, -0.92, z + 0.07],
    ];
    const tops = points.map(([x, , z], i) => [
      x + (i === 0 || i === 3 ? -0.05 : 0.05),
      0.12,
      z,
    ]);
    outline.push([...points, points[0]], [...tops, tops[0]]);
    detail.push(...points.map((p, i) => [p, tops[i]]));
    detail.push(
      ...box(x - 0.095, -0.98, z - 0.095, x + 0.095, -0.92, z + 0.095),
    );
  }
  detail.push(
    [
      [0, 0.1, -1.21],
      [0, -0.67, -1.14],
    ],
    ...box(-0.17, -0.73, -1.29, 0.17, -0.65, -1.14),
  );
  for (const x of [-0.12, 0, 0.12])
    detail.push([
      [x, -0.71, -1.25],
      [x, -0.71, -1.4],
    ]);
  return { outline, detail };
})();

const traces = Array.from({ length: 21 }, (_, index) => {
  const side = index < 11 ? -1 : 1;
  const row = index % 11;
  const z = -1.42 + row * 0.27;
  const edge = side * (2.4 + (row % 3) * 0.35);
  return [
    [side * 0.7, 0.02, z * 0.5],
    [side * (1.05 + row * 0.025), 0.02, z * 0.5],
    [side * (1.42 + row * 0.03), 0.02, z],
    [edge, 0.02, z],
  ];
});

let width = 0;
let height = 0;
let frame = 0;
let scrollQueued = false;
let paused = reducedMotion.matches;
let manualChoice = false;
let xPointer = 0;
let yPointer = 0;

function resize() {
  const rect = canvas.getBoundingClientRect();
  const density = Math.min(window.devicePixelRatio || 1, 2);
  width = rect.width;
  height = rect.height;
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  context.setTransform(density, 0, 0, density, 0, 0);
  requestRender();
}

function projector(yaw, tilt, scale, offsetX, offsetY) {
  const cy = Math.cos(yaw),
    sy = Math.sin(yaw);
  const cx = Math.cos(tilt),
    sx = Math.sin(tilt);
  return ([x, y, z]) => {
    const xr = x * cy - z * sy;
    const zr = x * sy + z * cy;
    const yr = y * cx + zr * sx;
    const depth = zr * cx - y * sx;
    const perspective = 7.5 / (7.5 + depth);
    return [
      offsetX + xr * scale * perspective,
      offsetY - yr * scale * perspective,
    ];
  };
}

function drawPath(project, points, color, alpha, weight = 1) {
  if (alpha < 0.006) return;
  context.globalAlpha = alpha;
  context.lineWidth = weight;
  context.strokeStyle = color;
  context.beginPath();
  points.forEach((point, index) => {
    const [x, y] = project(point);
    if (index) context.lineTo(x, y);
    else context.moveTo(x, y);
  });
  context.stroke();
}

function drawPoint(project, point, color, alpha, radius) {
  const [x, y] = project(point);
  context.globalAlpha = alpha;
  context.fillStyle = color;
  context.beginPath();
  context.arc(x, y, radius, 0, 2 * Math.PI);
  context.fill();
}

function interpolateTrace(distance, points) {
  const segment = Math.min(points.length - 2, Math.floor(distance));
  const position = distance - segment;
  return points[segment].map(
    (value, i) => value + (points[segment + 1][i] - value) * position,
  );
}

function draw(time) {
  if (!width || !height) return;
  const heroRect = hero.getBoundingClientRect();
  const progress = paused ? 0 : clamp(-heroRect.top / (heroRect.height * 0.58));
  const morph = ease((progress - 0.08) / 0.8);
  const clock = paused ? 0 : time / 1000;
  const size = Math.min(width / 5.35, height / 4.85);
  const yaw =
    0.39 +
    morph * 0.86 +
    (paused ? 0 : xPointer * 0.14 + Math.sin(clock * 0.57) * 0.055);
  const tilt = 0.25 + morph * 0.73 + (paused ? 0 : yPointer * 0.06);
  const project = projector(
    yaw,
    tilt,
    size * (1 - morph * 0.11),
    width * 0.53,
    height * (0.58 + progress * 0.15),
  );
  context.clearRect(0, 0, width, height);
  context.lineJoin = "round";
  context.lineCap = "round";

  for (let k = -5; k <= 5; k++) {
    const v = k * 0.55;
    drawPath(
      project,
      [
        [v, -0.99, -3],
        [v, -0.99, 3],
      ],
      "#bb944a",
      0.15,
      0.65,
    );
    drawPath(
      project,
      [
        [-2.75, -0.99, v],
        [2.75, -0.99, v],
      ],
      "#bb944a",
      0.15,
      0.65,
    );
  }
  for (const edge of box(-1.95, -0.99, -1.9, 1.88, 1.85, 1.95)) {
    drawPath(project, edge, "#d2ab5a", 0.15 * (1 - morph), 0.65);
  }
  const pianoAlpha = 1 - ease((morph - 0.07) / 0.76);
  for (const edge of piano.detail)
    drawPath(project, edge, "#bb944a", 0.6 * pianoAlpha, 0.65);
  for (const edge of piano.outline)
    drawPath(project, edge, "#f1c977", 0.87 * pianoAlpha, 1.22);

  const circuitAlpha = 0.27 + morph * 0.73;
  for (const trace of traces) {
    drawPath(project, trace, "#d2ab5a", circuitAlpha * 0.75);
    drawPoint(project, trace.at(-1), "#d2ab5a", circuitAlpha, 1.65);
  }
  for (let index = 0; index < traces.length && !paused; index += 4) {
    const trace = traces[index];
    const travel = (clock * 0.73 + index * 0.17) % (trace.length - 1);
    drawPoint(
      project,
      interpolateTrace(travel, trace),
      "#fff0cb",
      circuitAlpha,
      2.25,
    );
  }
  for (const edge of box(-0.72, 0.01, -0.53, 0.72, 0.16, 0.53)) {
    drawPath(project, edge, "#f1c977", morph * 0.86, 1.2);
  }
  context.globalAlpha = 1;
}

function requestRender() {
  if (!frame && context) frame = requestAnimationFrame(render);
}

function render(time) {
  frame = 0;
  draw(time);
  if (!paused && hero.getBoundingClientRect().bottom > 0 && !document.hidden)
    requestRender();
}

function updateScroll() {
  scrollQueued = false;
  if (!paused) {
    const viewport = window.innerHeight;
    for (const panel of panels) {
      const top = panel.getBoundingClientRect().top;
      const t = ease((viewport - top) / Math.min(viewport * 0.28, 210));
      const hidden = 1 - t;
      panel.style.setProperty("--reveal-opacity", String(0.45 + 0.55 * t));
      panel.style.setProperty(
        "--reveal-transform",
        `perspective(1200px) translateY(${hidden * 30}px) rotateX(${-hidden * 24}deg) scale3d(${1 - hidden * 0.09}, ${1 - hidden * 0.09}, 1)`,
      );
    }
    const recordTop = record.getBoundingClientRect().top;
    const arrive = ease(
      (viewport - recordTop) / Math.min(viewport * 0.55, 390),
    );
    record.style.setProperty(
      "--record-transform",
      `perspective(550px) rotateX(${22 - arrive * 18}deg) rotateY(${28 - arrive * 27}deg) rotateZ(${arrive * 30}deg)`,
    );
  }
  requestRender();
}

function queueScroll() {
  if (!scrollQueued) {
    scrollQueued = true;
    requestAnimationFrame(updateScroll);
  }
}

function applyMotion() {
  document.documentElement.classList.toggle("motion-on", !paused);
  motionButton.textContent = paused ? "Play motion" : "Pause motion";
  motionButton.setAttribute("aria-pressed", String(paused));
  queueScroll();
}

if (context) {
  motionButton.hidden = false;
  motionButton.addEventListener("click", () => {
    manualChoice = true;
    paused = !paused;
    applyMotion();
  });
  reducedMotion.addEventListener("change", (event) => {
    if (!manualChoice || event.matches) {
      paused = event.matches;
      applyMotion();
    }
  });
  hero.addEventListener("pointermove", (event) => {
    const bounds = hero.getBoundingClientRect();
    xPointer = (event.clientX - bounds.left) / bounds.width - 0.5;
    yPointer = (event.clientY - bounds.top) / bounds.height - 0.5;
  });
  hero.addEventListener("pointerleave", () => {
    xPointer = 0;
    yPointer = 0;
  });
  document.addEventListener("visibilitychange", requestRender);
  window.addEventListener("scroll", queueScroll, { passive: true });
  window.addEventListener("resize", queueScroll);
  new ResizeObserver(resize).observe(canvas);
  resize();
  applyMotion();
}
