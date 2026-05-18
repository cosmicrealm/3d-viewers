import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const urlParams = new URLSearchParams(window.location.search);
const requestedMode = urlParams.get("mode");
const initialMode = ["solid", "wire", "regions"].includes(requestedMode)
  ? requestedMode
  : "solid";

const state = {
  data: null,
  shape: [],
  expr: [],
  pose: {
    headX: 0,
    headY: 0,
    headZ: 0,
    neckX: 0,
    neckY: 0,
    neckZ: 0,
    jawX: 0,
    jawY: 0,
    jawZ: 0,
    eyeLX: 0,
    eyeLY: 0,
    eyeLZ: 0,
    eyeRX: 0,
    eyeRY: 0,
    eyeRZ: 0,
    transX: 0,
    transY: 0,
    transZ: 0,
  },
  mode: initialMode,
};

const demoEnabled = urlParams.has("demo");

const canvas = document.getElementById("scene");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(0xe7edf4, 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
camera.position.set(0, 0.0, 1.15);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0, -0.025, 0);

const hemi = new THREE.HemisphereLight(0xffffff, 0x7c8798, 2.4);
scene.add(hemi);

const key = new THREE.DirectionalLight(0xffffff, 2.2);
key.position.set(2.4, 3.2, 2.2);
scene.add(key);

const fill = new THREE.DirectionalLight(0xbdd7ff, 1.0);
fill.position.set(-2.5, 1.5, -1.2);
scene.add(fill);

let mesh;
let wire;
let geometry;
let positions;
let colors;
let regionColorByVertex;
let demoStartedAt = null;

const solidMaterial = new THREE.MeshStandardMaterial({
  color: 0xd9c5b7,
  roughness: 0.68,
  metalness: 0.02,
  side: THREE.DoubleSide,
});

const regionMaterial = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.76,
  metalness: 0.02,
  side: THREE.DoubleSide,
});

const wireMaterial = new THREE.LineBasicMaterial({
  color: 0x1f2937,
  transparent: true,
  opacity: 0.28,
});

function arr(data, key, Type = Float32Array) {
  return new Type(data[key]);
}

function idx3(i, c) {
  return i * 3 + c;
}

function mat3Identity() {
  return [1, 0, 0, 0, 1, 0, 0, 0, 1];
}

function mat4Identity() {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

function rodrigues(x, y, z) {
  const angle = Math.hypot(x, y, z);
  if (angle < 1e-8) return mat3Identity();
  const rx = x / angle;
  const ry = y / angle;
  const rz = z / angle;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  return [
    c + rx * rx * t,
    rx * ry * t - rz * s,
    rx * rz * t + ry * s,
    ry * rx * t + rz * s,
    c + ry * ry * t,
    ry * rz * t - rx * s,
    rz * rx * t - ry * s,
    rz * ry * t + rx * s,
    c + rz * rz * t,
  ];
}

function transformMat(R, t) {
  return [
    R[0], R[1], R[2], t[0],
    R[3], R[4], R[5], t[1],
    R[6], R[7], R[8], t[2],
    0, 0, 0, 1,
  ];
}

function mat4Mul(a, b) {
  const out = new Array(16).fill(0);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      out[r * 4 + c] =
        a[r * 4 + 0] * b[0 * 4 + c] +
        a[r * 4 + 1] * b[1 * 4 + c] +
        a[r * 4 + 2] * b[2 * 4 + c] +
        a[r * 4 + 3] * b[3 * 4 + c];
    }
  }
  return out;
}

function mat4Vec3(m, x, y, z) {
  return [
    m[0] * x + m[1] * y + m[2] * z + m[3],
    m[4] * x + m[5] * y + m[6] * z + m[7],
    m[8] * x + m[9] * y + m[10] * z + m[11],
  ];
}

function buildControls(containerId, prefix, count, min, max, step, target) {
  const container = document.getElementById(containerId);
  container.replaceChildren();
  for (let i = 0; i < count; i++) {
    const row = document.createElement("div");
    row.className = "control";
    const label = document.createElement("label");
    label.textContent = `${prefix}${i}`;
    const input = document.createElement("input");
    input.type = "range";
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = "0";
    input.dataset.group = containerId;
    input.dataset.index = String(i);
    const output = document.createElement("output");
    output.textContent = "0.00";
    input.addEventListener("input", () => {
      target[i] = Number(input.value);
      output.textContent = Number(input.value).toFixed(2);
      updateMesh();
    });
    row.append(label, input, output);
    container.append(row);
  }
}

function buildPoseControls() {
  const specs = [
    ["headX", "head x"], ["headY", "head y"], ["headZ", "head z"],
    ["neckX", "neck x"], ["neckY", "neck y"], ["neckZ", "neck z"],
    ["jawX", "jaw x"], ["jawY", "jaw y"], ["jawZ", "jaw z"],
    ["eyeLX", "eye L x"], ["eyeLY", "eye L y"], ["eyeLZ", "eye L z"],
    ["eyeRX", "eye R x"], ["eyeRY", "eye R y"], ["eyeRZ", "eye R z"],
    ["transX", "trans x"], ["transY", "trans y"], ["transZ", "trans z"],
  ];
  const container = document.getElementById("poseControls");
  container.replaceChildren();
  for (const [name, labelText] of specs) {
    const row = document.createElement("div");
    row.className = "control";
    const label = document.createElement("label");
    label.textContent = labelText;
    const input = document.createElement("input");
    input.type = "range";
    const isTranslation = name.startsWith("trans");
    input.min = isTranslation ? "-0.25" : "-0.8";
    input.max = isTranslation ? "0.25" : "0.8";
    input.step = isTranslation ? "0.005" : "0.01";
    input.value = "0";
    input.dataset.pose = name;
    const output = document.createElement("output");
    output.textContent = "0.00";
    input.addEventListener("input", () => {
      state.pose[name] = Number(input.value);
      output.textContent = Number(input.value).toFixed(2);
      updateMesh();
    });
    row.append(label, input, output);
    container.append(row);
  }
}

function setRangeDisplay(input, value) {
  if (!input) return;
  input.value = String(value);
  const output = input.parentElement.querySelector("output");
  if (output) output.textContent = Number(value).toFixed(2);
}

function setShapeValue(index, value) {
  state.shape[index] = value;
  setRangeDisplay(document.querySelector(`#shapeControls input[data-index="${index}"]`), value);
}

function setExprValue(index, value) {
  state.expr[index] = value;
  setRangeDisplay(document.querySelector(`#exprControls input[data-index="${index}"]`), value);
}

function setPoseValue(name, value) {
  state.pose[name] = value;
  setRangeDisplay(document.querySelector(`#poseControls input[data-pose="${name}"]`), value);
}

function computeRegionColors(V, data) {
  const base = new Float32Array(V * 3);
  for (let i = 0; i < V; i++) {
    base[idx3(i, 0)] = 0.68;
    base[idx3(i, 1)] = 0.68;
    base[idx3(i, 2)] = 0.68;
  }
  const palette = {
    face: [0.84, 0.72, 0.62],
    lips: [0.86, 0.20, 0.26],
    nose: [0.95, 0.65, 0.20],
    eye_region: [0.22, 0.46, 0.90],
    left_ear: [0.45, 0.73, 0.38],
    right_ear: [0.45, 0.73, 0.38],
    neck: [0.55, 0.42, 0.77],
    scalp: [0.20, 0.57, 0.58],
    forehead: [0.95, 0.78, 0.32],
    boundary: [0.08, 0.10, 0.12],
  };
  for (const [region, ids] of Object.entries(data.masks)) {
    const color = palette[region];
    if (!color) continue;
    for (const i of ids) {
      base[idx3(i, 0)] = color[0];
      base[idx3(i, 1)] = color[1];
      base[idx3(i, 2)] = color[2];
    }
  }
  return base;
}

function computeVertices() {
  const data = state.data;
  const V = data.dims.vertices;
  const J = data.dims.joints;
  const shapeN = data.dims.shape;
  const exprN = data.dims.expression;
  const vTemplate = data._vTemplate;
  const shapeBasis = data._shapeBasis;
  const exprBasis = data._exprBasis;
  const jReg = data._jRegressor;
  const weights = data._lbsWeights;

  const vShaped = new Float32Array(V * 3);
  for (let i = 0; i < V * 3; i++) vShaped[i] = vTemplate[i];

  for (let b = 0; b < shapeN; b++) {
    const coef = state.shape[b] || 0;
    if (coef === 0) continue;
    for (let i = 0; i < V * 3; i++) {
      vShaped[i] += coef * shapeBasis[i * shapeN + b];
    }
  }

  for (let b = 0; b < exprN; b++) {
    const coef = state.expr[b] || 0;
    if (coef === 0) continue;
    for (let i = 0; i < V * 3; i++) {
      vShaped[i] += coef * exprBasis[i * exprN + b];
    }
  }

  const joints = new Float32Array(J * 3);
  for (let j = 0; j < J; j++) {
    for (let v = 0; v < V; v++) {
      const w = jReg[j * V + v];
      if (w === 0) continue;
      joints[idx3(j, 0)] += w * vShaped[idx3(v, 0)];
      joints[idx3(j, 1)] += w * vShaped[idx3(v, 1)];
      joints[idx3(j, 2)] += w * vShaped[idx3(v, 2)];
    }
  }

  const rotVecs = {
    head: [state.pose.headX, state.pose.headY, state.pose.headZ],
    neck: [state.pose.neckX, state.pose.neckY, state.pose.neckZ],
    jaw: [state.pose.jawX, state.pose.jawY, state.pose.jawZ],
    leftEye: [state.pose.eyeLX, state.pose.eyeLY, state.pose.eyeLZ],
    rightEye: [state.pose.eyeRX, state.pose.eyeRY, state.pose.eyeRZ],
  };
  const rotMats = {
    head: rodrigues(...rotVecs.head),
    neck: rodrigues(...rotVecs.neck),
    jaw: rodrigues(...rotVecs.jaw),
    leftEye: rodrigues(...rotVecs.leftEye),
    rightEye: rodrigues(...rotVecs.rightEye),
  };

  const verts = new Float32Array(vShaped);

  function applyWeightedRotation(jointIndex, R, strengthFn) {
    const cx = joints[idx3(jointIndex, 0)];
    const cy = joints[idx3(jointIndex, 1)];
    const cz = joints[idx3(jointIndex, 2)];
    for (let v = 0; v < V; v++) {
      const strength = strengthFn(v);
      if (strength <= 1e-4) continue;
      const x = verts[idx3(v, 0)] - cx;
      const y = verts[idx3(v, 1)] - cy;
      const z = verts[idx3(v, 2)] - cz;
      const rx = R[0] * x + R[1] * y + R[2] * z + cx;
      const ry = R[3] * x + R[4] * y + R[5] * z + cy;
      const rz = R[6] * x + R[7] * y + R[8] * z + cz;
      verts[idx3(v, 0)] = verts[idx3(v, 0)] * (1 - strength) + rx * strength;
      verts[idx3(v, 1)] = verts[idx3(v, 1)] * (1 - strength) + ry * strength;
      verts[idx3(v, 2)] = verts[idx3(v, 2)] * (1 - strength) + rz * strength;
    }
  }

  // This viewer is for intuition. Keep the neutral mesh exact, then use
  // joint-weighted rotations to make pose sliders visually understandable.
  applyWeightedRotation(0, rotMats.head, () => 1);
  applyWeightedRotation(1, rotMats.neck, (v) => {
    const y = vShaped[idx3(v, 1)];
    return Math.max(0, Math.min(1, (y + 0.16) / 0.14));
  });
  applyWeightedRotation(2, rotMats.jaw, (v) => Math.min(1, Math.max(0, weights[v * J + 2] * 1.7)));
  applyWeightedRotation(3, rotMats.leftEye, (v) => Math.min(1, Math.max(0, weights[v * J + 3] * 1.5)));
  applyWeightedRotation(4, rotMats.rightEye, (v) => Math.min(1, Math.max(0, weights[v * J + 4] * 1.5)));

  for (let v = 0; v < V; v++) {
    verts[idx3(v, 0)] += state.pose.transX;
    verts[idx3(v, 1)] += state.pose.transY;
    verts[idx3(v, 2)] += state.pose.transZ;
  }

  return verts;
}

function updateViewMode() {
  document.getElementById("solidBtn").classList.toggle("active", state.mode === "solid");
  document.getElementById("wireBtn").classList.toggle("active", state.mode === "wire");
  document.getElementById("regionBtn").classList.toggle("active", state.mode === "regions");
  document.getElementById("modeLabel").textContent =
    state.mode === "solid"
      ? "Solid mesh"
      : state.mode === "wire"
        ? "Wireframe topology"
        : "Semantic FLAME regions";
  if (!mesh || !wire) return;
  if (state.mode === "regions") {
    geometry.setAttribute("color", new THREE.BufferAttribute(regionColorByVertex, 3));
    mesh.material = regionMaterial;
  } else {
    mesh.material = solidMaterial;
  }
  mesh.visible = state.mode !== "wire";
  wire.visible = state.mode === "wire";
}

function updateMesh() {
  if (!state.data || !geometry) return;
  const verts = computeVertices();
  positions.set(verts);
  geometry.attributes.position.needsUpdate = true;
  geometry.computeVertexNormals();
  wire.geometry.dispose();
  wire.geometry = new THREE.WireframeGeometry(geometry);
}

function resetAll() {
  state.shape.fill(0);
  state.expr.fill(0);
  for (const key of Object.keys(state.pose)) state.pose[key] = 0;
  document.querySelectorAll('input[type="range"]').forEach((input) => {
    input.value = "0";
    const output = input.parentElement.querySelector("output");
    if (output) output.textContent = "0.00";
  });
  updateMesh();
}

function initMesh(data) {
  const V = data.dims.vertices;
  positions = new Float32Array(data._vTemplate);
  const indices = new Uint32Array(data.faces);
  colors = regionColorByVertex;

  geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();

  mesh = new THREE.Mesh(geometry, solidMaterial);
  scene.add(mesh);

  wire = new THREE.LineSegments(new THREE.WireframeGeometry(geometry), wireMaterial);
  wire.visible = false;
  scene.add(wire);

  const box = new THREE.Box3().setFromObject(mesh);
  const center = box.getCenter(new THREE.Vector3());
  center.y -= 0.025;
  controls.target.set(0, -0.025, 0);
  mesh.position.sub(center);
  wire.position.copy(mesh.position);
  camera.position.set(0, -0.005, 1.15);
  camera.lookAt(controls.target);
  updateMesh();
}

function resize() {
  const rect = canvas.parentElement.getBoundingClientRect();
  renderer.setSize(rect.width, rect.height, false);
  camera.aspect = rect.width / Math.max(rect.height, 1);
  camera.updateProjectionMatrix();
}

function animate() {
  resize();
  if (demoEnabled) updateDemo(performance.now());
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

function updateDemo(now) {
  if (!state.data || !geometry) return;
  if (demoStartedAt === null) demoStartedAt = now;
  const t = (now - demoStartedAt) / 1000;
  setShapeValue(0, 1.25 * Math.sin(t * 0.75));
  setShapeValue(1, 0.75 * Math.sin(t * 0.55 + 1.4));
  setExprValue(0, 1.2 * Math.max(0, Math.sin(t * 1.15)));
  setExprValue(1, 0.9 * Math.sin(t * 0.95 + 1.7));
  setPoseValue("headY", 0.28 * Math.sin(t * 0.55));
  setPoseValue("jawX", 0.24 * Math.max(0, Math.sin(t * 1.05)));

  const demoModes = ["solid", "wire", "regions"];
  const mode = demoModes[Math.floor((t % 7.2) / 2.4)];
  if (state.mode !== mode) {
    state.mode = mode;
    updateViewMode();
  }
  updateMesh();
}

async function boot() {
  const res = await fetch("./flame_data.json");
  const data = await res.json();
  data._vTemplate = arr(data, "v_template");
  data._shapeBasis = arr(data, "shape_basis");
  data._exprBasis = arr(data, "expr_basis");
  data._posedirs = arr(data, "posedirs");
  data._jRegressor = arr(data, "j_regressor");
  data._lbsWeights = arr(data, "lbs_weights");
  state.data = data;
  state.shape = Array(data.dims.shape).fill(0);
  state.expr = Array(data.dims.expression).fill(0);
  regionColorByVertex = computeRegionColors(data.dims.vertices, data);

  document.getElementById("modelMeta").textContent =
    `${data.dims.vertices} vertices, ${data.dims.faces} faces, ${data.dims.shape} shape sliders, ${data.dims.expression} expression sliders.`;
  buildPoseControls();
  buildControls("shapeControls", "s", data.dims.shape, -3, 3, 0.05, state.shape);
  buildControls("exprControls", "e", data.dims.expression, -4, 4, 0.05, state.expr);
  initMesh(data);
  updateViewMode();
  animate();
}

document.getElementById("solidBtn").addEventListener("click", () => {
  state.mode = "solid";
  updateViewMode();
});
document.getElementById("wireBtn").addEventListener("click", () => {
  state.mode = "wire";
  updateViewMode();
});
document.getElementById("regionBtn").addEventListener("click", () => {
  state.mode = "regions";
  updateViewMode();
});
document.getElementById("resetBtn").addEventListener("click", resetAll);
window.addEventListener("resize", resize);

boot().catch((err) => {
  document.getElementById("modelMeta").textContent = `Failed to load: ${err.message}`;
  console.error(err);
});
