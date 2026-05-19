import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const params = new URLSearchParams(window.location.search);
const dataFile = params.get("data") || "smplx_data.json";
const requestedMode = params.get("mode");
const initialMode = ["study", "solid", "wire", "regions", "joints"].includes(requestedMode)
  ? requestedMode
  : "study";

const state = {
  data: null,
  shape: [],
  expr: [],
  pose: {},
  mode: initialMode,
};

const canvas = document.getElementById("scene");
const labelLayer = document.getElementById("labelLayer");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(0xe7edf4, 1);

const scene = new THREE.Scene();
const objectRoot = new THREE.Group();
scene.add(objectRoot);

const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
camera.position.set(0, 0, 2.0);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

const hemi = new THREE.HemisphereLight(0xffffff, 0x7c8798, 2.35);
scene.add(hemi);

const key = new THREE.DirectionalLight(0xffffff, 2.3);
key.position.set(2.4, 3.2, 2.2);
scene.add(key);

const fill = new THREE.DirectionalLight(0xc9ddff, 1.1);
fill.position.set(-2.5, 1.5, -1.2);
scene.add(fill);

let mesh;
let wire;
let jointPoints;
let boneLines;
let jointSphereGroup;
let boneCylinderGroup;
let geometry;
let positions;
let regionColorByVertex;
let currentJoints = new Float32Array();
let boneEdges = [];
let jointSpheres = [];
let boneCylinders = [];
let jointLabelElements = [];
let labelJointIndices = [];

const UNIT_Y = new THREE.Vector3(0, 1, 0);
const scratchA = new THREE.Vector3();
const scratchB = new THREE.Vector3();
const scratchMid = new THREE.Vector3();
const scratchDir = new THREE.Vector3();
const scratchProjected = new THREE.Vector3();

const solidMaterial = new THREE.MeshStandardMaterial({
  color: 0xd9c5b7,
  roughness: 0.68,
  metalness: 0.02,
  side: THREE.DoubleSide,
});

const fadedMaterial = new THREE.MeshStandardMaterial({
  color: 0xd9c5b7,
  roughness: 0.72,
  metalness: 0.02,
  transparent: true,
  opacity: 0.28,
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

const jointMaterial = new THREE.PointsMaterial({
  color: 0x0f766e,
  size: 0.018,
  sizeAttenuation: true,
});

const boneMaterial = new THREE.LineBasicMaterial({
  color: 0x0f766e,
  transparent: true,
  opacity: 0.68,
});

const jointSphereMaterial = new THREE.MeshStandardMaterial({
  color: 0x18d65f,
  roughness: 0.42,
  metalness: 0.02,
  depthTest: false,
});

const boneCylinderMaterial = new THREE.MeshStandardMaterial({
  color: 0xffffff,
  roughness: 0.55,
  metalness: 0.0,
  transparent: true,
  opacity: 0.92,
  depthTest: false,
});

function arr(data, key, Type = Float32Array) {
  return new Type(data[key] || []);
}

function idx3(i, c) {
  return i * 3 + c;
}

function axisIndex(axis) {
  return axis === "x" ? 0 : axis === "y" ? 1 : 2;
}

function mat3Identity() {
  return [1, 0, 0, 0, 1, 0, 0, 0, 1];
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

function transformFromRotationTranslation(R, tx, ty, tz) {
  return [R[0], R[1], R[2], tx, R[3], R[4], R[5], ty, R[6], R[7], R[8], tz];
}

function multiplyTransforms(A, B) {
  return [
    A[0] * B[0] + A[1] * B[4] + A[2] * B[8],
    A[0] * B[1] + A[1] * B[5] + A[2] * B[9],
    A[0] * B[2] + A[1] * B[6] + A[2] * B[10],
    A[0] * B[3] + A[1] * B[7] + A[2] * B[11] + A[3],
    A[4] * B[0] + A[5] * B[4] + A[6] * B[8],
    A[4] * B[1] + A[5] * B[5] + A[6] * B[9],
    A[4] * B[2] + A[5] * B[6] + A[6] * B[10],
    A[4] * B[3] + A[5] * B[7] + A[6] * B[11] + A[7],
    A[8] * B[0] + A[9] * B[4] + A[10] * B[8],
    A[8] * B[1] + A[9] * B[5] + A[10] * B[9],
    A[8] * B[2] + A[9] * B[6] + A[10] * B[10],
    A[8] * B[3] + A[9] * B[7] + A[10] * B[11] + A[11],
  ];
}

function flattenControls() {
  const controlsOut = [];
  for (const group of state.data.control_groups || []) {
    for (const control of group.controls || []) controlsOut.push(control);
  }
  return controlsOut;
}

function buildScalarControls(containerId, prefix, count, min, max, step, target) {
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
  const container = document.getElementById("poseGroups");
  container.replaceChildren();
  for (const group of state.data.control_groups || []) {
    if (!group.controls?.length) continue;
    const section = document.createElement("section");
    section.className = "poseSubgroup";
    const heading = document.createElement("h2");
    heading.textContent = group.name;
    section.append(heading);
    for (const spec of group.controls) {
      state.pose[spec.id] = 0;
      const row = document.createElement("div");
      row.className = "control";
      const label = document.createElement("label");
      label.textContent = spec.label;
      const input = document.createElement("input");
      input.type = "range";
      input.min = String(spec.min ?? -1);
      input.max = String(spec.max ?? 1);
      input.step = String(spec.step ?? 0.01);
      input.value = "0";
      input.dataset.pose = spec.id;
      const output = document.createElement("output");
      output.textContent = "0.00";
      input.addEventListener("input", () => {
        state.pose[spec.id] = Number(input.value);
        output.textContent = Number(input.value).toFixed(2);
        updateMesh();
      });
      row.append(label, input, output);
      section.append(row);
    }
    container.append(section);
  }
}

function setRangeValue(input, value) {
  if (!input) return;
  input.value = String(value);
  const output = input.parentElement.querySelector("output");
  if (output) output.textContent = Number(value).toFixed(2);
}

function resetAll() {
  state.shape.fill(0);
  state.expr.fill(0);
  for (const key of Object.keys(state.pose)) state.pose[key] = 0;
  document.querySelectorAll('input[type="range"]').forEach((input) => setRangeValue(input, 0));
  updateMesh();
}

function setPoseValues(values) {
  for (const [key, value] of Object.entries(values || {})) {
    if (!(key in state.pose)) continue;
    state.pose[key] = Number(value) || 0;
    setRangeValue(document.querySelector(`input[data-pose="${key}"]`), state.pose[key]);
  }
  updateMesh();
}

function setViewMode(mode) {
  if (!["study", "solid", "wire", "regions", "joints"].includes(mode)) return;
  state.mode = mode;
  updateViewMode();
}

function computeRegionColors(V, data) {
  const base = new Float32Array(V * 3);
  for (let i = 0; i < V; i++) {
    base[idx3(i, 0)] = 0.68;
    base[idx3(i, 1)] = 0.68;
    base[idx3(i, 2)] = 0.68;
  }
  const palette = {
    torso: [0.82, 0.70, 0.58],
    pelvis: [0.70, 0.56, 0.78],
    head: [0.93, 0.66, 0.32],
    neck: [0.86, 0.73, 0.56],
    left_arm: [0.28, 0.58, 0.78],
    right_arm: [0.22, 0.70, 0.58],
    left_upper_arm: [0.28, 0.58, 0.78],
    right_upper_arm: [0.22, 0.70, 0.58],
    left_forearm: [0.18, 0.48, 0.70],
    right_forearm: [0.18, 0.62, 0.48],
    left_hand: [0.45, 0.68, 0.90],
    right_hand: [0.48, 0.78, 0.68],
    left_leg: [0.84, 0.45, 0.45],
    right_leg: [0.64, 0.44, 0.82],
    left_thigh: [0.84, 0.45, 0.45],
    right_thigh: [0.64, 0.44, 0.82],
    left_shin: [0.74, 0.35, 0.35],
    right_shin: [0.54, 0.34, 0.72],
    left_foot: [0.55, 0.38, 0.30],
    right_foot: [0.48, 0.34, 0.54],
    left_toes: [0.76, 0.52, 0.22],
    right_toes: [0.60, 0.42, 0.70],
    palm: [0.83, 0.67, 0.54],
    wrist: [0.61, 0.52, 0.74],
    thumb: [0.90, 0.50, 0.35],
    index: [0.25, 0.58, 0.78],
    middle: [0.25, 0.68, 0.48],
    ring: [0.72, 0.48, 0.78],
    pinky: [0.86, 0.64, 0.28],
  };
  for (const [region, ids] of Object.entries(data.regions || {})) {
    const color = palette[region] || [0.56, 0.61, 0.68];
    for (const i of ids) {
      base[idx3(i, 0)] = color[0];
      base[idx3(i, 1)] = color[1];
      base[idx3(i, 2)] = color[2];
    }
  }
  return base;
}

function buildBoneEdges(parents) {
  const edges = [];
  for (let j = 0; j < parents.length; j++) {
    const p = parents[j];
    if (p >= 0 && p < parents.length) edges.push([j, p]);
  }
  return edges;
}

function labelName(name) {
  return name
    .replace(/^left_/, "L ")
    .replace(/^right_/, "R ")
    .replace(/_/g, " ");
}

function importantLabelNames(data) {
  const names = data.joint_names || [];
  const family = data.source?.kind || "";
  if (family.includes("mano")) return names;
  const body = [
    "pelvis",
    "spine3",
    "neck",
    "head",
    "left_shoulder",
    "left_elbow",
    "left_wrist",
    "right_shoulder",
    "right_elbow",
    "right_wrist",
    "left_hip",
    "left_knee",
    "left_ankle",
    "right_hip",
    "right_knee",
    "right_ankle",
  ];
  if (!family.includes("smplx") && !family.includes("supr")) return body;
  const expressive = body.concat([
    "jaw",
    "left_eye",
    "right_eye",
    "left_thumb1",
    "left_index1",
    "left_middle1",
    "right_thumb1",
    "right_index1",
    "right_middle1",
  ]);
  if (!family.includes("supr")) return expressive;
  return expressive.concat([
    "left_toe1_base",
    "left_toe1_tip",
    "left_toe3_base",
    "left_toe5_base",
    "right_toe1_base",
    "right_toe1_tip",
    "right_toe3_base",
    "right_toe5_base",
  ]);
}

function rebuildJointLabels(data) {
  labelLayer.replaceChildren();
  jointLabelElements = [];
  labelJointIndices = [];
  const nameSet = new Set(importantLabelNames(data));
  for (let i = 0; i < (data.joint_names || []).length; i++) {
    const name = data.joint_names[i];
    if (!nameSet.has(name)) continue;
    const label = document.createElement("div");
    label.className = "jointLabel";
    label.textContent = labelName(name);
    labelLayer.append(label);
    jointLabelElements.push(label);
    labelJointIndices.push(i);
  }
}

function updateCylinderBetween(cylinder, start, end) {
  scratchMid.copy(start).add(end).multiplyScalar(0.5);
  scratchDir.copy(end).sub(start);
  const length = scratchDir.length();
  cylinder.visible = length > 1e-5;
  if (!cylinder.visible) return;
  scratchDir.multiplyScalar(1 / length);
  cylinder.position.copy(scratchMid);
  cylinder.quaternion.setFromUnitVectors(UNIT_Y, scratchDir);
  const radius = cylinder.userData.radius || 0.01;
  cylinder.scale.set(radius, length, radius);
}

function updateLabels() {
  const show = state.mode === "joints";
  labelLayer.hidden = !show;
  if (!show || !currentJoints.length) return;
  const rect = canvas.parentElement.getBoundingClientRect();
  for (let n = 0; n < jointLabelElements.length; n++) {
    const joint = labelJointIndices[n];
    scratchProjected.set(
      currentJoints[idx3(joint, 0)],
      currentJoints[idx3(joint, 1)],
      currentJoints[idx3(joint, 2)]
    );
    objectRoot.localToWorld(scratchProjected);
    scratchProjected.project(camera);
    const visible =
      scratchProjected.z > -1 &&
      scratchProjected.z < 1 &&
      scratchProjected.x > -1.15 &&
      scratchProjected.x < 1.15 &&
      scratchProjected.y > -1.15 &&
      scratchProjected.y < 1.15;
    const label = jointLabelElements[n];
    label.hidden = !visible;
    if (!visible) continue;
    label.style.left = `${(scratchProjected.x * 0.5 + 0.5) * rect.width}px`;
    label.style.top = `${(-scratchProjected.y * 0.5 + 0.5) * rect.height}px`;
  }
}

function computeJoints(vShaped) {
  const data = state.data;
  const V = data.dims.vertices;
  const J = data.dims.joints;
  if (data._jRegressor && data._jRegressor.length === J * V) {
    const joints = new Float32Array(J * 3);
    for (let j = 0; j < J; j++) {
      for (let v = 0; v < V; v++) {
        const w = data._jRegressor[j * V + v];
        if (w === 0) continue;
        joints[idx3(j, 0)] += w * vShaped[idx3(v, 0)];
        joints[idx3(j, 1)] += w * vShaped[idx3(v, 1)];
        joints[idx3(j, 2)] += w * vShaped[idx3(v, 2)];
      }
    }
    return joints;
  }
  return new Float32Array(data._jointsTemplate);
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
  const lbsWeights = data._lbsWeights;

  const vShaped = new Float32Array(V * 3);
  for (let i = 0; i < V * 3; i++) vShaped[i] = vTemplate[i];

  for (let b = 0; b < shapeN; b++) {
    const coef = state.shape[b] || 0;
    if (coef === 0) continue;
    for (let i = 0; i < V * 3; i++) vShaped[i] += coef * shapeBasis[i * shapeN + b];
  }

  for (let b = 0; b < exprN; b++) {
    const coef = state.expr[b] || 0;
    if (coef === 0) continue;
    for (let i = 0; i < V * 3; i++) vShaped[i] += coef * exprBasis[i * exprN + b];
  }

  const restJoints = computeJoints(vShaped);
  const posedJoints = new Float32Array(restJoints.length);
  const verts = new Float32Array(V * 3);
  const rotVecs = Array.from({ length: J }, () => [0, 0, 0]);
  const translation = [0, 0, 0];

  for (const spec of flattenControls()) {
    const value = state.pose[spec.id] || 0;
    if (value === 0) continue;
    if (spec.type === "translation") {
      translation[axisIndex(spec.axis)] += value;
    } else if (Number.isInteger(spec.joint) && spec.joint >= 0 && spec.joint < J) {
      rotVecs[spec.joint][axisIndex(spec.axis)] += value;
    }
  }

  const parents = data.parents || [];
  const globalTransforms = Array(J);
  const skinningTransforms = Array(J);
  for (let j = 0; j < J; j++) {
    const [rx, ry, rz] = rotVecs[j];
    const R = rodrigues(rx, ry, rz);
    const parent = parents[j] ?? -1;
    const jx = restJoints[idx3(j, 0)];
    const jy = restJoints[idx3(j, 1)];
    const jz = restJoints[idx3(j, 2)];
    let local;
    if (parent >= 0 && parent < J) {
      local = transformFromRotationTranslation(
        R,
        jx - restJoints[idx3(parent, 0)],
        jy - restJoints[idx3(parent, 1)],
        jz - restJoints[idx3(parent, 2)]
      );
      globalTransforms[j] = multiplyTransforms(globalTransforms[parent], local);
    } else {
      local = transformFromRotationTranslation(R, jx, jy, jz);
      globalTransforms[j] = local;
    }
    posedJoints[idx3(j, 0)] = globalTransforms[j][3] + translation[0];
    posedJoints[idx3(j, 1)] = globalTransforms[j][7] + translation[1];
    posedJoints[idx3(j, 2)] = globalTransforms[j][11] + translation[2];

    skinningTransforms[j] = globalTransforms[j].slice();
    skinningTransforms[j][3] -= globalTransforms[j][0] * jx + globalTransforms[j][1] * jy + globalTransforms[j][2] * jz;
    skinningTransforms[j][7] -= globalTransforms[j][4] * jx + globalTransforms[j][5] * jy + globalTransforms[j][6] * jz;
    skinningTransforms[j][11] -= globalTransforms[j][8] * jx + globalTransforms[j][9] * jy + globalTransforms[j][10] * jz;
  }

  for (let v = 0; v < V; v++) {
    const x = vShaped[idx3(v, 0)];
    const y = vShaped[idx3(v, 1)];
    const z = vShaped[idx3(v, 2)];
    let outX = 0;
    let outY = 0;
    let outZ = 0;
    let totalWeight = 0;
    for (let j = 0; j < J; j++) {
      const w = lbsWeights[v * J + j] || 0;
      if (w <= 1e-5) continue;
      const T = skinningTransforms[j];
      outX += w * (T[0] * x + T[1] * y + T[2] * z + T[3]);
      outY += w * (T[4] * x + T[5] * y + T[6] * z + T[7]);
      outZ += w * (T[8] * x + T[9] * y + T[10] * z + T[11]);
      totalWeight += w;
    }
    if (totalWeight <= 1e-5) {
      outX = x;
      outY = y;
      outZ = z;
    } else if (Math.abs(totalWeight - 1) > 1e-3) {
      outX /= totalWeight;
      outY /= totalWeight;
      outZ /= totalWeight;
    }
    verts[idx3(v, 0)] = outX + translation[0];
    verts[idx3(v, 1)] = outY + translation[1];
    verts[idx3(v, 2)] = outZ + translation[2];
  }
  return { verts, joints: posedJoints };
}

function updateDebugState(verts, joints) {
  const bounds = {
    min: [Infinity, Infinity, Infinity],
    max: [-Infinity, -Infinity, -Infinity],
  };
  for (let v = 0; v < verts.length / 3; v++) {
    for (let c = 0; c < 3; c++) {
      const value = verts[idx3(v, c)];
      bounds.min[c] = Math.min(bounds.min[c], value);
      bounds.max[c] = Math.max(bounds.max[c], value);
    }
  }
  globalThis.__parametricViewerDebug = {
    dataFile,
    model: state.data?.source?.kind || "",
    vertices: verts.length / 3,
    joints: joints.length / 3,
    bounds,
  };
}

function updateJointGeometry(joints) {
  currentJoints = joints;
  if (!jointPoints || !boneLines) return;
  jointPoints.geometry.setAttribute("position", new THREE.BufferAttribute(joints, 3));
  jointPoints.geometry.attributes.position.needsUpdate = true;

  const linePositions = [];
  for (const [j, p] of boneEdges) {
    linePositions.push(
      joints[idx3(j, 0)], joints[idx3(j, 1)], joints[idx3(j, 2)],
      joints[idx3(p, 0)], joints[idx3(p, 1)], joints[idx3(p, 2)]
    );
  }
  boneLines.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(linePositions), 3));
  boneLines.geometry.attributes.position.needsUpdate = true;

  for (let j = 0; j < jointSpheres.length; j++) {
    jointSpheres[j].position.set(joints[idx3(j, 0)], joints[idx3(j, 1)], joints[idx3(j, 2)]);
  }
  for (let i = 0; i < boneCylinders.length; i++) {
    const [j, p] = boneEdges[i];
    scratchA.set(joints[idx3(j, 0)], joints[idx3(j, 1)], joints[idx3(j, 2)]);
    scratchB.set(joints[idx3(p, 0)], joints[idx3(p, 1)], joints[idx3(p, 2)]);
    updateCylinderBetween(boneCylinders[i], scratchA, scratchB);
  }
}

function updateMesh() {
  if (!state.data || !geometry) return;
  const { verts, joints } = computeVertices();
  positions.set(verts);
  geometry.attributes.position.needsUpdate = true;
  geometry.computeVertexNormals();
  updateDebugState(verts, joints);
  updateJointGeometry(joints);
  wire.geometry.dispose();
  wire.geometry = new THREE.WireframeGeometry(geometry);
}

function updateViewMode() {
  document.getElementById("studyBtn").classList.toggle("active", state.mode === "study");
  document.getElementById("solidBtn").classList.toggle("active", state.mode === "solid");
  document.getElementById("wireBtn").classList.toggle("active", state.mode === "wire");
  document.getElementById("regionBtn").classList.toggle("active", state.mode === "regions");
  document.getElementById("jointBtn").classList.toggle("active", state.mode === "joints");
  document.getElementById("modeLabel").textContent =
    state.mode === "study"
      ? "Study view"
      : state.mode === "solid"
        ? "Mesh surface"
      : state.mode === "wire"
        ? "Wireframe topology"
        : state.mode === "regions"
          ? "Region colors"
          : "Joint skeleton";
  document.getElementById("modeHelp").textContent =
    state.mode === "study"
      ? "Mesh, wire topology, joint centers, and skeleton are shown together for model inspection."
      : state.mode === "solid"
        ? "Surface-only view for reading the body or hand shape."
        : state.mode === "wire"
          ? "Topology-first view. The surface is hidden and the mesh edges stay readable."
          : state.mode === "regions"
            ? "Region colors approximate body parts, fingers, and semantic control areas."
            : "Skeleton and labeled joints show where pose controls act.";
  if (!mesh || !wire || !jointPoints || !boneLines) return;
  renderer.setClearColor(state.mode === "wire" ? 0x0b0f14 : 0xe7edf4, 1);
  wireMaterial.color.set(state.mode === "wire" ? 0xf8fafc : 0x1f2937);
  wireMaterial.opacity = state.mode === "study" ? 0.2 : 0.36;
  if (state.mode === "regions") {
    geometry.setAttribute("color", new THREE.BufferAttribute(regionColorByVertex, 3));
    mesh.material = regionMaterial;
  } else if (state.mode === "joints") {
    mesh.material = fadedMaterial;
  } else {
    mesh.material = solidMaterial;
  }
  mesh.visible = state.mode !== "wire";
  wire.visible = state.mode === "study" || state.mode === "wire" || state.mode === "joints";
  jointPoints.visible = false;
  boneLines.visible = false;
  const skeletonVisible = state.mode === "study" || state.mode === "joints";
  if (jointSphereGroup) jointSphereGroup.visible = skeletonVisible;
  if (boneCylinderGroup) boneCylinderGroup.visible = skeletonVisible;
  if (labelLayer) labelLayer.hidden = state.mode !== "joints";
}

function initSkeletonObjects(data, sceneSize) {
  if (jointSphereGroup) objectRoot.remove(jointSphereGroup);
  if (boneCylinderGroup) objectRoot.remove(boneCylinderGroup);
  jointSphereGroup = new THREE.Group();
  boneCylinderGroup = new THREE.Group();
  jointSpheres = [];
  boneCylinders = [];
  boneEdges = buildBoneEdges(data.parents || []);

  const jointGeometry = new THREE.SphereGeometry(1, 14, 10);
  const boneGeometry = new THREE.CylinderGeometry(1, 1, 1, 10);
  const jointRadius = Math.max(sceneSize * 0.008, 0.006);
  const boneRadius = Math.max(sceneSize * 0.0032, 0.0028);

  for (let j = 0; j < data.dims.joints; j++) {
    const sphere = new THREE.Mesh(jointGeometry, jointSphereMaterial);
    sphere.scale.setScalar(jointRadius);
    sphere.renderOrder = 10;
    jointSphereGroup.add(sphere);
    jointSpheres.push(sphere);
  }
  for (const _edge of boneEdges) {
    const cylinder = new THREE.Mesh(boneGeometry, boneCylinderMaterial);
    cylinder.userData.radius = boneRadius;
    cylinder.renderOrder = 9;
    boneCylinderGroup.add(cylinder);
    boneCylinders.push(cylinder);
  }
  objectRoot.add(boneCylinderGroup);
  objectRoot.add(jointSphereGroup);
  rebuildJointLabels(data);
}

function initMesh(data) {
  const V = data.dims.vertices;
  positions = new Float32Array(data._vTemplate);
  const indices = new Uint32Array(data.faces);
  regionColorByVertex = computeRegionColors(V, data);

  geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(regionColorByVertex, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();

  mesh = new THREE.Mesh(geometry, solidMaterial);
  objectRoot.add(mesh);

  wire = new THREE.LineSegments(new THREE.WireframeGeometry(geometry), wireMaterial);
  wire.visible = false;
  objectRoot.add(wire);

  jointPoints = new THREE.Points(new THREE.BufferGeometry(), jointMaterial);
  jointPoints.visible = false;
  objectRoot.add(jointPoints);

  boneLines = new THREE.LineSegments(new THREE.BufferGeometry(), boneMaterial);
  boneLines.visible = false;
  objectRoot.add(boneLines);

  const box = new THREE.Box3().setFromObject(mesh);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  initSkeletonObjects(data, Math.max(size.x, size.y, size.z));
  objectRoot.position.copy(center).multiplyScalar(-1);
  controls.target.set(0, 0, 0);
  const rect = canvas.parentElement.getBoundingClientRect();
  const aspect = rect.width / Math.max(rect.height, 1);
  const fov = THREE.MathUtils.degToRad(camera.fov);
  const ranges = [size.x, size.y, size.z];
  const viewAxis = ranges.indexOf(Math.min(...ranges));
  const viewWidth = viewAxis === 0 ? size.z : size.x;
  const viewHeight = viewAxis === 1 ? size.z : size.y;
  const viewDepth = ranges[viewAxis];
  const fitHeightDistance = viewHeight / (2 * Math.tan(fov / 2));
  const fitWidthDistance = viewWidth / (2 * Math.tan(fov / 2) * Math.max(aspect, 0.1));
  const distance = Math.max(fitHeightDistance, fitWidthDistance, viewDepth * 3, 0.9) * 1.42;
  if (viewAxis === 0) {
    camera.up.set(0, 1, 0);
    camera.position.set(distance, size.y * 0.02, 0);
  } else if (viewAxis === 1) {
    camera.up.set(0, 0, 1);
    camera.position.set(0, distance, 0);
  } else {
    camera.up.set(0, 1, 0);
    camera.position.set(0, size.y * 0.02, distance);
  }
  camera.lookAt(controls.target);
  controls.update();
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
  controls.update();
  renderer.render(scene, camera);
  updateLabels();
  requestAnimationFrame(animate);
}

async function boot() {
  const res = await fetch(dataFile);
  if (!res.ok) throw new Error(`Failed to load ${dataFile}: ${res.status}`);
  const data = await res.json();
  data._vTemplate = arr(data, "v_template");
  data._shapeBasis = arr(data, "shape_basis");
  data._exprBasis = arr(data, "expr_basis");
  data._jRegressor = arr(data, "j_regressor");
  data._jointsTemplate = arr(data, "joints_template");
  data._lbsWeights = arr(data, "lbs_weights");
  state.data = data;
  state.shape = Array(data.dims.shape).fill(0);
  state.expr = Array(data.dims.expression).fill(0);
  boneEdges = buildBoneEdges(data.parents || []);

  const family = data.source?.kind || dataFile;
  document.getElementById("modelMeta").textContent =
    `${family}: ${data.dims.vertices} vertices, ${data.dims.faces} faces, ${data.dims.joints} joints, ${data.dims.shape} shape sliders${data.dims.expression ? `, ${data.dims.expression} expression sliders` : ""}.`;
  document.getElementById("bodyLink").classList.toggle("active", dataFile.includes("smplx"));
  document.getElementById("suprLink").classList.toggle("active", dataFile.includes("supr"));
  document.getElementById("handLink").classList.toggle("active", dataFile.includes("mano"));

  buildPoseControls();
  buildScalarControls("shapeControls", "shape ", data.dims.shape, -3, 3, 0.05, state.shape);
  buildScalarControls("exprControls", "expr ", data.dims.expression, -4, 4, 0.05, state.expr);
  document.getElementById("exprDetails").hidden = data.dims.expression === 0;
  document.querySelector(".panel")?.scrollTo(0, 0);
  initMesh(data);
  updateViewMode();
  globalThis.__parametricViewer = {
    resetAll,
    setPoseValues,
    setViewMode,
  };
  animate();
}

document.getElementById("studyBtn").addEventListener("click", () => {
  state.mode = "study";
  updateViewMode();
});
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
document.getElementById("jointBtn").addEventListener("click", () => {
  state.mode = "joints";
  updateViewMode();
});
document.getElementById("resetBtn").addEventListener("click", resetAll);
window.addEventListener("resize", resize);

boot().catch((err) => {
  document.getElementById("modelMeta").textContent = `Failed to load: ${err.message}`;
  console.error(err);
});
