import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const state = {
  data: null,
  mode: "rgb",
  preset: "appearance",
  pointSize: 3.2,
  meshOpacity: 0.22,
  showSplats: true,
  showMesh: true,
  showWire: false,
  timestep: 0,
  maxTimestep: 0,
  playing: false,
  playbackFps: 18,
  playbackTimer: null,
  playbackLastAt: 0,
  jawOpen: 0,
  exprActivity: 0,
  eyeActivity: 0,
  surfaceMotionIndex: -1,
};

const viewPresets = {
  appearance: {
    mode: "rgb",
    pointSize: 3.2,
    meshOpacity: 0.22,
    showSplats: true,
    showMesh: true,
    showWire: false,
  },
  structure: {
    mode: "binding",
    pointSize: 2.2,
    meshOpacity: 0.28,
    showSplats: true,
    showMesh: true,
    showWire: true,
  },
  motion: {
    mode: "opacity",
    pointSize: 2.6,
    meshOpacity: 0.18,
    showSplats: true,
    showMesh: true,
    showWire: true,
  },
};

const canvas = document.getElementById("scene");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(0xe7edf4, 1);

const scene = new THREE.Scene();
scene.add(new THREE.AmbientLight(0xffffff, 0.72));
const keyLight = new THREE.DirectionalLight(0xffffff, 0.9);
keyLight.position.set(0.8, 1.2, 1.8);
scene.add(keyLight);
const fillLight = new THREE.DirectionalLight(0xdce9ff, 0.35);
fillLight.position.set(-1.2, 0.4, 1.1);
scene.add(fillLight);

const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
camera.position.set(0, 0.02, 2.1);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0, 0.02, 0);

const objectRoot = new THREE.Group();
scene.add(objectRoot);

const pointMaterial = new THREE.PointsMaterial({
  size: state.pointSize,
  sizeAttenuation: false,
  vertexColors: true,
  transparent: true,
  opacity: 0.82,
  depthTest: true,
  depthWrite: false,
});

const surfaceMaterial = new THREE.MeshStandardMaterial({
  color: 0xc49a8d,
  roughness: 0.82,
  metalness: 0.0,
  transparent: true,
  opacity: state.meshOpacity,
  depthTest: true,
  depthWrite: false,
  side: THREE.FrontSide,
});

const wireMaterial = new THREE.MeshBasicMaterial({
  color: 0x26323f,
  transparent: true,
  opacity: 0.22,
  depthTest: true,
  depthWrite: false,
  wireframe: true,
});

let pointGeometry;
let pointCloud;
let surfaceMesh;
let surfaceWire;
let surfaceGeometry;
let pointColors;
let pointPositions;
let surfacePositions;
const baseRootPosition = new THREE.Vector3();
const motionAxis = new THREE.Vector3();
const motionQuat = new THREE.Quaternion();
const motionOffset = new THREE.Vector3();
const tmpPointBox = new THREE.Box3();

function arr(data, key, Type = Float32Array) {
  return new Type(data[key] || []);
}

function idx3(i, c) {
  return i * 3 + c;
}

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function hashColor(id) {
  const hue = (id * 0.618033988749895) % 1;
  const color = new THREE.Color();
  color.setHSL(hue, 0.62, 0.55);
  return color;
}

function scalarColor(value, palette) {
  const color = new THREE.Color();
  if (palette === "opacity") {
    color.setHSL(0.58 - value * 0.52, 0.72, 0.5);
  } else {
    color.setHSL(0.76 - value * 0.74, 0.78, 0.52);
  }
  return color;
}

function fillPointColors() {
  const data = state.data;
  if (!data || !pointColors) return;
  const rgb = data._colors;
  const opacityNorm = data._opacityNorm;
  const scaleNorm = data._scaleNorm;
  const binding = data.points.binding || [];
  const points = data._positions.length / 3;

  for (let i = 0; i < points; i++) {
    let color = null;
    if (state.mode === "binding" && binding.length) color = hashColor(binding[i]);
    else if (state.mode === "opacity") color = scalarColor(opacityNorm[i], "opacity");
    else if (state.mode === "scale") color = scalarColor(scaleNorm[i], "scale");

    if (color) {
      pointColors[idx3(i, 0)] = color.r;
      pointColors[idx3(i, 1)] = color.g;
      pointColors[idx3(i, 2)] = color.b;
    } else {
      pointColors[idx3(i, 0)] = rgb[idx3(i, 0)];
      pointColors[idx3(i, 1)] = rgb[idx3(i, 1)];
      pointColors[idx3(i, 2)] = rgb[idx3(i, 2)];
    }
  }

  pointGeometry.attributes.color.needsUpdate = true;
}

function syncLayerVisibility() {
  if (pointCloud) pointCloud.visible = state.showSplats;
  if (surfaceMesh) surfaceMesh.visible = state.showMesh;
  if (surfaceWire) surfaceWire.visible = state.showMesh && state.showWire;
}

function buildPointCloud(data) {
  pointGeometry = new THREE.BufferGeometry();
  pointPositions = new Float32Array(data._pointBase);
  data._positions = pointPositions;
  pointGeometry.setAttribute("position", new THREE.BufferAttribute(pointPositions, 3));
  pointColors = new Float32Array(data._positions.length);
  pointGeometry.setAttribute("color", new THREE.BufferAttribute(pointColors, 3));
  pointGeometry.computeBoundingSphere();
  pointCloud = new THREE.Points(pointGeometry, pointMaterial);
  pointCloud.renderOrder = 1;
  objectRoot.add(pointCloud);
  fillPointColors();
}

function buildSurfaceMesh(data) {
  if (!data.surface_mesh?.vertices || !data.surface_mesh?.faces) return;
  surfaceGeometry = new THREE.BufferGeometry();
  data._surfaceBase = new Float32Array(data.surface_mesh.vertices);
  surfacePositions = new Float32Array(data._surfaceBase);
  surfaceGeometry.setAttribute("position", new THREE.BufferAttribute(surfacePositions, 3));
  surfaceGeometry.setIndex(new THREE.BufferAttribute(new Uint32Array(data.surface_mesh.faces), 1));
  surfaceGeometry.computeVertexNormals();
  surfaceGeometry.computeBoundingSphere();

  surfaceMesh = new THREE.Mesh(surfaceGeometry, surfaceMaterial);
  surfaceMesh.renderOrder = 0;
  surfaceWire = new THREE.Mesh(surfaceGeometry, wireMaterial);
  surfaceWire.renderOrder = 0.5;
  objectRoot.add(surfaceMesh);
  objectRoot.add(surfaceWire);
}

function normalize3(x, y, z) {
  const length = Math.hypot(x, y, z);
  if (length < 1e-8) return [1, 0, 0, 0];
  return [x / length, y / length, z / length, length];
}

function computeFaceTransforms() {
  const data = state.data;
  if (!surfacePositions || !data?._surfaceFaces?.length) return null;
  const faces = data._surfaceFaces;
  const faceCount = Math.floor(faces.length / 3);
  if (!data._faceCenters || data._faceCenters.length !== faceCount * 3) {
    data._faceCenters = new Float32Array(faceCount * 3);
    data._faceAxes = new Float32Array(faceCount * 9);
    data._faceScales = new Float32Array(faceCount);
  }

  const centers = data._faceCenters;
  const axes = data._faceAxes;
  const scales = data._faceScales;

  for (let f = 0; f < faceCount; f++) {
    const i0 = faces[f * 3] * 3;
    const i1 = faces[f * 3 + 1] * 3;
    const i2 = faces[f * 3 + 2] * 3;

    const v0x = surfacePositions[i0];
    const v0y = surfacePositions[i0 + 1];
    const v0z = surfacePositions[i0 + 2];
    const v1x = surfacePositions[i1];
    const v1y = surfacePositions[i1 + 1];
    const v1z = surfacePositions[i1 + 2];
    const v2x = surfacePositions[i2];
    const v2y = surfacePositions[i2 + 1];
    const v2z = surfacePositions[i2 + 2];

    const e0x = v1x - v0x;
    const e0y = v1y - v0y;
    const e0z = v1z - v0z;
    const e1x = v2x - v0x;
    const e1y = v2y - v0y;
    const e1z = v2z - v0z;

    const [a0x, a0y, a0z, edgeLength] = normalize3(e0x, e0y, e0z);
    const [a1x, a1y, a1z] = normalize3(
      a0y * e1z - a0z * e1y,
      a0z * e1x - a0x * e1z,
      a0x * e1y - a0y * e1x
    );
    const [a2x, a2y, a2z] = normalize3(
      -(a1y * a0z - a1z * a0y),
      -(a1z * a0x - a1x * a0z),
      -(a1x * a0y - a1y * a0x)
    );

    const height = Math.abs(a2x * e1x + a2y * e1y + a2z * e1z);
    const centerOffset = f * 3;
    centers[centerOffset] = (v0x + v1x + v2x) / 3;
    centers[centerOffset + 1] = (v0y + v1y + v2y) / 3;
    centers[centerOffset + 2] = (v0z + v1z + v2z) / 3;

    const axisOffset = f * 9;
    axes[axisOffset] = a0x;
    axes[axisOffset + 1] = a0y;
    axes[axisOffset + 2] = a0z;
    axes[axisOffset + 3] = a1x;
    axes[axisOffset + 4] = a1y;
    axes[axisOffset + 5] = a1z;
    axes[axisOffset + 6] = a2x;
    axes[axisOffset + 7] = a2y;
    axes[axisOffset + 8] = a2z;
    scales[f] = (edgeLength + height) * 0.5;
  }

  return { centers, axes, scales };
}

function updatePointBindingPositions() {
  const data = state.data;
  if (!pointGeometry || !pointPositions || !data?._pointLocal?.length || !data._binding?.length) return;
  const transforms = computeFaceTransforms();
  if (!transforms) return;
  const { centers, axes, scales } = transforms;
  const local = data._pointLocal;
  const binding = data._binding;
  const faceCount = scales.length;

  for (let i = 0; i < binding.length; i++) {
    const face = binding[i];
    const dst = i * 3;
    if (face < 0 || face >= faceCount) continue;

    const src = i * 3;
    const lx = local[src];
    const ly = local[src + 1];
    const lz = local[src + 2];
    const center = face * 3;
    const axis = face * 9;
    const scale = scales[face];

    pointPositions[dst] =
      centers[center] + scale * (axes[axis] * lx + axes[axis + 3] * ly + axes[axis + 6] * lz);
    pointPositions[dst + 1] =
      centers[center + 1] + scale * (axes[axis + 1] * lx + axes[axis + 4] * ly + axes[axis + 7] * lz);
    pointPositions[dst + 2] =
      centers[center + 2] + scale * (axes[axis + 2] * lx + axes[axis + 5] * ly + axes[axis + 8] * lz);
  }

  pointGeometry.attributes.position.needsUpdate = true;
  tmpPointBox.setFromBufferAttribute(pointGeometry.attributes.position);
  pointGeometry.boundingBox = tmpPointBox.clone();
  pointGeometry.computeBoundingSphere();
}

function nearestSurfaceMotionIndex(frame) {
  const timesteps = state.data?._surfaceMotionTimesteps;
  if (!timesteps || !timesteps.length) return -1;
  let lo = 0;
  let hi = timesteps.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (timesteps[mid] <= frame) lo = mid + 1;
    else hi = mid - 1;
  }
  const left = Math.max(0, hi);
  const right = Math.min(timesteps.length - 1, lo);
  return Math.abs(timesteps[right] - frame) < Math.abs(timesteps[left] - frame) ? right : left;
}

function updateSurfaceMotionFrame(frame) {
  const data = state.data;
  if (!surfaceGeometry || !surfacePositions || !data?._surfaceMotionFrameSize || !data._surfaceMotionVertices?.length) {
    return false;
  }
  const frameIndex = nearestSurfaceMotionIndex(frame);
  if (frameIndex < 0) return false;
  if (frameIndex === state.surfaceMotionIndex) return true;

  const size = data._surfaceMotionFrameSize;
  const start = frameIndex * size;
  const end = start + size;
  if (size !== surfacePositions.length || end > data._surfaceMotionVertices.length) return false;

  surfacePositions.set(data._surfaceMotionVertices.subarray(start, end));
  surfaceGeometry.attributes.position.needsUpdate = true;
  surfaceGeometry.computeVertexNormals();
  surfaceGeometry.computeBoundingSphere();
  state.surfaceMotionIndex = frameIndex;
  updatePointBindingPositions();
  return true;
}

function frameObject() {
  const box = new THREE.Box3().setFromObject(objectRoot);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length();
  objectRoot.position.sub(center);
  baseRootPosition.copy(objectRoot.position);
  controls.target.set(0, 0.02, 0);
  camera.position.set(0, 0.02, Math.max(1.2, size * 0.55));
  camera.lookAt(controls.target);
  controls.update();
}

function setMode(mode) {
  state.mode = mode;
  document.getElementById("rgbBtn").classList.toggle("active", mode === "rgb");
  document.getElementById("bindingBtn").classList.toggle("active", mode === "binding");
  document.getElementById("opacityBtn").classList.toggle("active", mode === "opacity");
  document.getElementById("scaleBtn").classList.toggle("active", mode === "scale");
  document.getElementById("modeLabel").textContent =
    mode === "rgb"
      ? "RGB preview color"
      : mode === "binding"
        ? "FLAME face binding"
        : mode === "opacity"
          ? "Opacity heatmap"
          : "Scale heatmap";
  fillPointColors();
}

function syncPresetButtons() {
  document.getElementById("appearancePresetBtn").classList.toggle("active", state.preset === "appearance");
  document.getElementById("structurePresetBtn").classList.toggle("active", state.preset === "structure");
  document.getElementById("motionPresetBtn").classList.toggle("active", state.preset === "motion");
}

function applyViewPreset(name) {
  const preset = viewPresets[name];
  if (!preset) return;
  Object.assign(state, {
    preset: name,
    pointSize: preset.pointSize,
    meshOpacity: preset.meshOpacity,
    showSplats: preset.showSplats,
    showMesh: preset.showMesh,
    showWire: preset.showWire,
  });
  pointMaterial.size = state.pointSize;
  surfaceMaterial.opacity = state.meshOpacity;
  syncInitialControls();
  syncPresetButtons();
  syncLayerVisibility();
  setMode(preset.mode);
}

function updateMotionSignals(jawOpen, exprActivity, eyeActivity) {
  state.jawOpen = jawOpen;
  state.exprActivity = exprActivity;
  state.eyeActivity = eyeActivity;
}

function applyMotionFrame(frame) {
  const motion = state.data?.motion || {};
  const rotation = state.data?._headRotation;
  const translation = state.data?._translation;
  const jawPose = state.data?._jawPose;
  const exprNorm = state.data?.motion?.expr_norm || [];
  const eyesNorm = state.data?.motion?.eyes_norm || [];
  const frameCount = Math.max(
    motion.timesteps || 0,
    rotation ? rotation.length / 3 : 0,
    translation ? translation.length / 3 : 0,
    jawPose ? jawPose.length / 3 : 0,
    exprNorm.length,
    eyesNorm.length
  );
  const clamped = Math.max(0, Math.min(Math.max(frameCount - 1, 0), Number(frame) || 0));
  state.timestep = clamped;

  objectRoot.position.copy(baseRootPosition);
  objectRoot.quaternion.identity();

  const hasSurfaceMotion = updateSurfaceMotionFrame(clamped);
  if (!hasSurfaceMotion && rotation && rotation.length >= (clamped + 1) * 3) {
    const i = clamped * 3;
    const x = rotation[i];
    const y = rotation[i + 1];
    const z = rotation[i + 2];
    const angle = Math.hypot(x, y, z);
    if (angle > 1e-7) {
      motionAxis.set(x / angle, y / angle, z / angle);
      motionQuat.setFromAxisAngle(motionAxis, angle);
      objectRoot.quaternion.copy(motionQuat);
    }
  }

  if (!hasSurfaceMotion && translation && translation.length >= (clamped + 1) * 3) {
    const i = clamped * 3;
    motionOffset.set(translation[i], translation[i + 1], translation[i + 2]);
    objectRoot.position.add(motionOffset);
  }

  let jawOpen = 0;
  if (jawPose && jawPose.length >= (clamped + 1) * 3) {
    jawOpen = clamp01((jawPose[clamped * 3] - 0.015) / 0.345);
  }
  const exprMax = state.data?._exprNormMax || 1;
  const eyesMax = state.data?._eyesNormMax || 1;
  const exprActivity = exprNorm.length ? clamp01((exprNorm[clamped] || 0) / exprMax) : 0;
  const eyeActivity = eyesNorm.length ? clamp01((eyesNorm[clamped] || 0) / eyesMax) : 0;
  updateMotionSignals(jawOpen, exprActivity, eyeActivity);

  const input = document.getElementById("timestep");
  if (input) {
    input.value = String(clamped);
    input.parentElement.querySelector("output").textContent = String(clamped);
  }
}

function updateStats() {
  const data = state.data;
  const stats = document.getElementById("stats");
  const motion = data.motion || {};
  const surface = data.surface_mesh || {};
  const items = [
    ["renderer", "WebGL points"],
    ["mapped points", data.points.exported_points.toLocaleString()],
    ["FLAME faces", data.points.binding_count ? data.points.binding_count.toLocaleString() : "n/a"],
    ["mesh vertices", surface.vertices ? (surface.vertices.length / 3).toLocaleString() : "n/a"],
    ["mesh triangles", surface.faces ? (surface.faces.length / 3).toLocaleString() : "n/a"],
    ["motion frames", motion.timesteps ? motion.timesteps.toLocaleString() : "n/a"],
    ["mesh motion step", data.surface_motion?.step ? String(data.surface_motion.step) : "n/a"],
    ["opacity mean", data.points.stats.opacity.mean.toFixed(3)],
    ["scale mean", data.points.stats.scale_mean.mean.toFixed(4)],
    ["preview frame", String(state.timestep)],
    ["jaw signal", state.jawOpen.toFixed(2)],
    ["expression signal", state.exprActivity.toFixed(2)],
    ["eye signal", state.eyeActivity.toFixed(2)],
  ];
  stats.replaceChildren();
  for (const [key, value] of items) {
    const dt = document.createElement("dt");
    dt.textContent = key;
    const dd = document.createElement("dd");
    dd.textContent = value;
    stats.append(dt, dd);
  }
}

function getMetric(name) {
  const motion = state.data?.motion || {};
  return motion[name] || [];
}

function drawChart() {
  const chart = document.getElementById("chart");
  const ctx = chart.getContext("2d");
  const metricName = document.getElementById("metricSelect").value;
  const series = getMetric(metricName);
  const w = chart.width;
  const h = chart.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#fbfcfd";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#d9dee7";
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const y = (h * i) / 4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  if (!series.length) return;

  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = Math.max(max - min, 1e-6);
  ctx.strokeStyle = "#0f766e";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < series.length; i++) {
    const x = (i / Math.max(series.length - 1, 1)) * (w - 16) + 8;
    const y = h - 10 - ((series[i] - min) / span) * (h - 20);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  const tx = (state.timestep / Math.max(series.length - 1, 1)) * (w - 16) + 8;
  ctx.strokeStyle = "#111827";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(tx, 6);
  ctx.lineTo(tx, h - 6);
  ctx.stroke();
}

function updatePlaybackButton() {
  const playBtn = document.getElementById("playBtn");
  playBtn.textContent = state.playing ? "Pause" : "Play";
  playBtn.classList.toggle("active", state.playing);
  playBtn.setAttribute("aria-pressed", String(state.playing));
}

function stepPlayback() {
  if (!state.playing || state.maxTimestep <= 0) return;
  const now = performance.now();
  const frameMs = 1000 / Math.max(state.playbackFps, 1);
  const elapsed = state.playbackLastAt ? now - state.playbackLastAt : frameMs;
  state.playbackLastAt = now;
  const frameDelta = Math.max(1, Math.round(elapsed / frameMs));
  setTimestep((state.timestep + frameDelta) % (state.maxTimestep + 1));
}

function syncPlaybackTimer() {
  if (state.playbackTimer) {
    window.clearInterval(state.playbackTimer);
    state.playbackTimer = null;
  }
  if (state.playing) {
    const interval = 1000 / Math.max(state.playbackFps, 1);
    state.playbackLastAt = performance.now();
    state.playbackTimer = window.setInterval(stepPlayback, interval);
  } else {
    state.playbackLastAt = 0;
  }
}

function setPlaying(playing) {
  state.playing = Boolean(playing && state.maxTimestep > 0);
  syncPlaybackTimer();
  updatePlaybackButton();
}

function setTimestep(value) {
  applyMotionFrame(value);
  drawChart();
  updateStats();
}

function resize() {
  const rect = canvas.parentElement.getBoundingClientRect();
  renderer.setSize(rect.width, rect.height, false);
  camera.aspect = rect.width / Math.max(rect.height, 1);
  camera.updateProjectionMatrix();
}

function animate() {
  resize();
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

function wireControls() {
  document.getElementById("rgbBtn").addEventListener("click", () => setMode("rgb"));
  document.getElementById("bindingBtn").addEventListener("click", () => setMode("binding"));
  document.getElementById("opacityBtn").addEventListener("click", () => setMode("opacity"));
  document.getElementById("scaleBtn").addEventListener("click", () => setMode("scale"));
  document.getElementById("appearancePresetBtn").addEventListener("click", () => applyViewPreset("appearance"));
  document.getElementById("structurePresetBtn").addEventListener("click", () => applyViewPreset("structure"));
  document.getElementById("motionPresetBtn").addEventListener("click", () => applyViewPreset("motion"));
  document.getElementById("pointSize").addEventListener("input", (event) => {
    state.pointSize = Number(event.target.value);
    pointMaterial.size = state.pointSize;
    event.target.parentElement.querySelector("output").textContent = state.pointSize.toFixed(1);
  });
  document.getElementById("meshOpacity").addEventListener("input", (event) => {
    state.meshOpacity = Number(event.target.value);
    surfaceMaterial.opacity = state.meshOpacity;
    event.target.parentElement.querySelector("output").textContent = state.meshOpacity.toFixed(2);
  });
  document.getElementById("showSplats").addEventListener("change", (event) => {
    state.showSplats = event.target.checked;
    syncLayerVisibility();
  });
  document.getElementById("showMesh").addEventListener("change", (event) => {
    state.showMesh = event.target.checked;
    syncLayerVisibility();
  });
  document.getElementById("showWire").addEventListener("change", (event) => {
    state.showWire = event.target.checked;
    syncLayerVisibility();
  });
  document.getElementById("timestep").addEventListener("input", () => setTimestep(document.getElementById("timestep").value));
  document.getElementById("playBtn").addEventListener("click", () => setPlaying(!state.playing));
  document.getElementById("playbackFps").addEventListener("input", (event) => {
    state.playbackFps = Number(event.target.value);
    event.target.parentElement.querySelector("output").textContent = String(state.playbackFps);
    syncPlaybackTimer();
  });
  document.getElementById("metricSelect").addEventListener("change", drawChart);
  document.getElementById("resetViewBtn").addEventListener("click", () => applyViewPreset("appearance"));
}

function syncInitialControls() {
  const pointSize = document.getElementById("pointSize");
  pointSize.value = String(state.pointSize);
  pointSize.parentElement.querySelector("output").textContent = state.pointSize.toFixed(1);

  const meshOpacity = document.getElementById("meshOpacity");
  meshOpacity.value = String(state.meshOpacity);
  meshOpacity.parentElement.querySelector("output").textContent = state.meshOpacity.toFixed(2);

  document.getElementById("showSplats").checked = state.showSplats;
  document.getElementById("showMesh").checked = state.showMesh;
  document.getElementById("showWire").checked = state.showWire;
  const playbackFps = document.getElementById("playbackFps");
  playbackFps.value = String(state.playbackFps);
  playbackFps.parentElement.querySelector("output").textContent = String(state.playbackFps);
  syncPresetButtons();
}

async function boot() {
  const res = await fetch(`./gaussian_avatar_data.json?v=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to load gaussian_avatar_data.json: ${res.status}`);
  const data = await res.json();
  data._pointBase = arr(data.points, "positions");
  data._pointLocal = arr(data.points, "local_positions");
  data._positions = new Float32Array(data._pointBase);
  data._colors = arr(data.points, "colors");
  data._opacityNorm = arr(data.points, "opacity_norm");
  data._scaleNorm = arr(data.points, "scale_norm");
  data._binding = new Int32Array(data.points.binding || []);
  data._surfaceFaces = new Uint32Array(data.surface_mesh?.faces || []);
  data._headRotation = arr(data.motion || {}, "head_rotation");
  data._translation = arr(data.motion || {}, "translation");
  data._jawPose = arr(data.motion || {}, "jaw_pose");
  data._surfaceMotionTimesteps = new Int32Array(data.surface_motion?.timesteps || []);
  data._surfaceMotionVertices = new Float32Array(data.surface_motion?.vertices || []);
  data._surfaceMotionFrameSize = (data.surface_motion?.vertex_count || 0) * 3;
  data._exprNormMax = Math.max(...(data.motion?.expr_norm || [1]), 1e-6);
  data._eyesNormMax = Math.max(...(data.motion?.eyes_norm || [1]), 1e-6);
  state.data = data;

  const motion = data.motion || {};
  state.maxTimestep = Math.max(0, (motion.timesteps || 1) - 1);
  const timestep = document.getElementById("timestep");
  timestep.max = String(state.maxTimestep);
  state.timestep = Number(data.points.transform?.timestep || 0);
  timestep.value = String(state.timestep);
  timestep.parentElement.querySelector("output").textContent = String(state.timestep);

  document.getElementById("modelMeta").textContent =
    `${data.points.exported_points.toLocaleString()} mapped Gaussians, ${data.points.binding_count.toLocaleString()} FLAME faces, ${motion.timesteps || 0} motion frames, browser FLAME mesh preview.`;

  buildPointCloud(data);
  buildSurfaceMesh(data);
  frameObject();
  applyMotionFrame(state.timestep);
  syncInitialControls();
  wireControls();
  updatePlaybackButton();
  syncLayerVisibility();
  setMode("rgb");
  drawChart();
  updateStats();
  animate();
}

window.addEventListener("resize", resize);

boot().catch((err) => {
  document.getElementById("modelMeta").textContent = `Failed to load: ${err.message}`;
  console.error(err);
});
