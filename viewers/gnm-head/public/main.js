import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';

import {GNMHeadModel} from './model.js';
import {GNMSamplers} from './semantic-sampler.js';
import {GNM_DEMO_PHASES, mapGNMDemoControls, sampleGNMDemo} from './demo-timeline.js';


const MODE_INFO = {
  solid: ['VIEW 01 / 06', 'Solid geometry', 'Read the complete outer surface before isolating internal structures.'],
  wire: ['VIEW 02 / 06', 'True quad topology', 'Only authored quad edges are drawn; triangulation diagonals stay hidden.'],
  anatomy: ['VIEW 03 / 06', 'Anatomical materials', 'Separate skin, sclera, iris, pupil, teeth, gums and tongue materials.'],
  regions: ['VIEW 04 / 06', 'Twenty face regions', 'Inspect the released semantic facial partition on the deforming surface.'],
  skeleton: ['VIEW 05 / 06', 'Four-joint LBS rig', 'Trace neck, head and both eye joints after forward kinematics.'],
  landmarks: ['VIEW 06 / 06', 'Official 68 landmarks', 'Barycentric landmark anchors follow identity, expression and pose.'],
};

const MATERIAL_COLORS = [
  0xc8b7aa, // skin
  0xf3ead2, // teeth
  0xc98582, // gums
  0xd35e6e, // tongue
  0xdfe9e7, // scleras
  0x4d9da7, // irises
  0x1f292c, // pupils
];

const REGION_COLORS = [
  0xc86d46, 0xdf9460, 0xe3b370, 0xc79261, 0x8ab7ac,
  0x5f9e99, 0x62b4bb, 0x3a8f9e, 0xd08067, 0xb26158,
  0xe0aa6f, 0x8aa8a3, 0x577f7e, 0xd69a87, 0xa66c68,
  0xe0bd94, 0xb68975, 0xcf7468, 0xb75059, 0x8d5a58,
];

const COMPONENT_SOLID_COLORS = [0xc3b1a5, 0xdbe5e3, 0xdbe5e3, 0xeadfc4, 0xd8c9aa, 0xca6470];
const TAU = Math.PI * 2;

const DEMO_PHASE_HELP = Object.freeze({
  neutral: 'Begin from the released neutral template.',
  eyes: 'Left and right eye-region bases blend with coordinated eye-joint rotation.',
  'lower-face': 'Localized lower-face bases deform the lips, cheeks and mouth contour.',
  teeth: 'The mouth opens while two teeth identity components reveal internal geometry.',
  tongue: 'Lower-face support and tongue bases expose extension and recovery.',
  reset: 'All demonstrated coefficients ease back to zero before the loop repeats.',
});

const elements = {
  canvas: document.querySelector('#scene'),
  viewer: document.querySelector('.viewer'),
  loading: document.querySelector('#loading'),
  loadingLabel: document.querySelector('#loadingLabel'),
  loadingBar: document.querySelector('#loadingBar'),
  modelMeta: document.querySelector('#modelMeta'),
  status: document.querySelector('#statusText'),
  modeIndex: document.querySelector('#modeIndex'),
  modeLabel: document.querySelector('#modeLabel'),
  modeHelp: document.querySelector('#modeHelp'),
  identityGroups: document.querySelector('#identityGroups'),
  expressionGroups: document.querySelector('#expressionGroups'),
  poseControls: document.querySelector('#poseControls'),
  expressionChips: document.querySelector('#expressionChips'),
  gender: document.querySelector('#genderSelect'),
  ethnicity: document.querySelector('#ethnicitySelect'),
  variation: document.querySelector('#variationInput'),
  variationValue: document.querySelector('#variationValue'),
};

const renderer = new THREE.WebGLRenderer({canvas: elements.canvas, antialias: true, alpha: true});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(27, 1, 0.01, 10);
camera.position.set(0, 0.005, 0.72);

const controls = new OrbitControls(camera, elements.canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.075;
controls.enablePan = true;
controls.minDistance = 0.30;
controls.maxDistance = 1.6;
controls.target.set(0, 0.012, 0);

scene.add(new THREE.HemisphereLight(0xfff7e9, 0x263339, 2.2));
const keyLight = new THREE.DirectionalLight(0xffe5cd, 3.4);
keyLight.position.set(0.45, 0.65, 0.8);
scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0x68b5c1, 2.5);
rimLight.position.set(-0.6, 0.15, -0.35);
scene.add(rimLight);

const root = new THREE.Group();
scene.add(root);

let model;
let samplers;
let vertices;
let geometry;
let mesh;
let wire;
let wireGeometry;
let quadEdges;
let landmarkPoints;
let skeletonGroup;
let skeletonJoints = [];
let skeletonBones = [];
let currentMode = 'solid';
let needsGeometryUpdate = false;
let demoEnabled = false;
let demoStart = 0;
let demoState = null;
let sampleSeed = 0x474e4d03;
let centerOffset = new THREE.Vector3();
let debugSnapshot = Object.freeze({loaded: false});
const componentVisible = [];
const identityControls = new Map();
const expressionControls = new Map();
const poseControls = new Map();
const componentMaterials = [];


function updateLoading(modelProgress, samplerProgress) {
  const weighted = modelProgress * 0.93 + samplerProgress * 0.07;
  elements.loadingBar.style.width = `${Math.round(weighted * 100)}%`;
  elements.loadingLabel.textContent =
    weighted < 0.96
      ? `Reading complete basis… ${Math.round(weighted * 100)}%`
      : 'Building anatomical atlas…';
}


export function buildQuadEdges(quads) {
  const edgeKeys = new Set();
  const edges = [];
  const add = (a, b) => {
    const low = Math.min(a, b);
    const high = Math.max(a, b);
    const key = `${low}:${high}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push(low, high);
  };
  for (let index = 0; index < quads.length; index += 4) {
    const a = quads[index];
    const b = quads[index + 1];
    const c = quads[index + 2];
    const d = quads[index + 3];
    add(a, b);
    add(b, c);
    add(c, d);
    add(d, a);
  }
  return new Uint32Array(edges);
}


function triangleComponent(a, b, c) {
  const ca = model.componentId[a];
  const cb = model.componentId[b];
  const cc = model.componentId[c];
  if (ca === cb || ca === cc) return ca;
  return cb === cc ? cb : ca;
}


function buildGroupedTriangleIndex() {
  const perComponent = model.meta.componentNames.map(() => []);
  for (let index = 0; index < model.triangles.length; index += 3) {
    const a = model.triangles[index];
    const b = model.triangles[index + 1];
    const c = model.triangles[index + 2];
    perComponent[triangleComponent(a, b, c)].push(a, b, c);
  }
  const combined = new Uint32Array(model.triangles.length);
  let cursor = 0;
  geometry.clearGroups();
  perComponent.forEach((indices, component) => {
    combined.set(indices, cursor);
    geometry.addGroup(cursor, indices.length, component);
    cursor += indices.length;
  });
  return combined;
}


function createMaterials() {
  for (let index = 0; index < model.meta.componentNames.length; index += 1) {
    componentMaterials.push(
      new THREE.MeshStandardMaterial({
        color: COMPONENT_SOLID_COLORS[index] ?? 0xc3b1a5,
        roughness: 0.66,
        metalness: 0,
        side: THREE.DoubleSide,
        vertexColors: true,
      })
    );
    componentVisible[index] = true;
  }
}


function setVertexColors(mode) {
  const color = geometry.getAttribute('color');
  const scratch = new THREE.Color();
  for (let vertex = 0; vertex < model.numVertices; vertex += 1) {
    if (mode === 'anatomy') {
      scratch.setHex(MATERIAL_COLORS[model.materialId[vertex]] ?? 0xb8aaa0);
    } else if (mode === 'regions' && model.regionId[vertex] < REGION_COLORS.length) {
      scratch.setHex(REGION_COLORS[model.regionId[vertex]]);
    } else if (mode === 'regions') {
      scratch.setHex(MATERIAL_COLORS[model.materialId[vertex]] ?? 0x756f68);
    } else {
      scratch.setHex(0xffffff);
    }
    color.setXYZ(vertex, scratch.r, scratch.g, scratch.b);
  }
  color.needsUpdate = true;
}


function updateMaterialMode() {
  const faded = currentMode === 'skeleton' || currentMode === 'landmarks';
  componentMaterials.forEach((material, index) => {
    material.visible = componentVisible[index];
    material.color.setHex(
      currentMode === 'anatomy' || currentMode === 'regions'
        ? 0xffffff
        : COMPONENT_SOLID_COLORS[index] ?? 0xc3b1a5
    );
    material.transparent = faded || (currentMode === 'anatomy' && index === 0);
    material.opacity = faded ? 0.16 : currentMode === 'anatomy' && index === 0 ? 0.52 : 1;
    material.depthWrite = !material.transparent;
    material.roughness = currentMode === 'regions' ? 0.82 : 0.66;
    material.needsUpdate = true;
  });
  setVertexColors(currentMode);
}


function updateQuadWire() {
  if (!wireGeometry || !quadEdges) return;
  const visiblePositions = [];
  for (let index = 0; index < quadEdges.length; index += 2) {
    const a = quadEdges[index];
    const b = quadEdges[index + 1];
    if (!componentVisible[model.componentId[a]] || !componentVisible[model.componentId[b]]) continue;
    visiblePositions.push(
      vertices[a * 3], vertices[a * 3 + 1], vertices[a * 3 + 2],
      vertices[b * 3], vertices[b * 3 + 1], vertices[b * 3 + 2]
    );
  }
  wireGeometry.setAttribute('position', new THREE.Float32BufferAttribute(visiblePositions, 3));
  wireGeometry.computeBoundingSphere();
}


function positionBone(bone, ax, ay, az, bx, by, bz) {
  const start = new THREE.Vector3(ax, ay, az);
  const end = new THREE.Vector3(bx, by, bz);
  const direction = end.clone().sub(start);
  bone.position.copy(start).addScaledVector(direction, 0.5);
  bone.scale.set(1, Math.max(direction.length(), 1e-5), 1);
  bone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
}


function updateSkeleton() {
  if (!skeletonGroup) return;
  for (let joint = 0; joint < model.numJoints; joint += 1) {
    skeletonJoints[joint].position.fromArray(model.jointsWorld, joint * 3);
    const parent = model.jointParents[joint];
    if (parent < 0) continue;
    positionBone(
      skeletonBones[joint],
      model.jointsWorld[parent * 3],
      model.jointsWorld[parent * 3 + 1],
      model.jointsWorld[parent * 3 + 2],
      model.jointsWorld[joint * 3],
      model.jointsWorld[joint * 3 + 1],
      model.jointsWorld[joint * 3 + 2]
    );
  }
}


function updateLandmarks() {
  if (!landmarkPoints) return;
  const positions = landmarkPoints.geometry.getAttribute('position');
  model.computeLandmarks(vertices, positions.array);
  positions.needsUpdate = true;
  landmarkPoints.geometry.computeBoundingSphere();
}


function computeBounds(array) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let index = 0; index < array.length; index += 3) {
    for (let axis = 0; axis < 3; axis += 1) {
      min[axis] = Math.min(min[axis], array[index + axis]);
      max[axis] = Math.max(max[axis], array[index + axis]);
    }
  }
  return {min, max};
}


function publishDebug(bounds = computeBounds(vertices)) {
  debugSnapshot = Object.freeze({
    loaded: true,
    vertices: model.numVertices,
    triangles: model.meta.numTriangles,
    quads: model.meta.numQuads,
    joints: model.numJoints,
    landmarks: model.landmarkIndices.length / 3,
    mode: currentMode,
    demo: demoEnabled,
    demoPhase: demoState?.phaseId ?? null,
    demoProgress: demoState?.progress ?? 0,
    sourceCommit: model.meta.sourceCommit,
    bounds: Object.freeze({
      min: Object.freeze([...bounds.min]),
      max: Object.freeze([...bounds.max]),
    }),
  });
}


function updateGeometry() {
  model.computeVertices(vertices);
  const position = geometry.getAttribute('position');
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  updateQuadWire();
  updateSkeleton();
  updateLandmarks();
  publishDebug();
  needsGeometryUpdate = false;
}


function requestGeometryUpdate(status = 'Forward model updated') {
  needsGeometryUpdate = true;
  elements.status.textContent = status;
}


function createSkeleton() {
  skeletonGroup = new THREE.Group();
  const jointGeometry = new THREE.SphereGeometry(0.006, 16, 12);
  const boneGeometry = new THREE.CylinderGeometry(0.0022, 0.0022, 1, 10);
  const jointMaterial = new THREE.MeshBasicMaterial({color: 0xc85d39, depthTest: false});
  const boneMaterial = new THREE.MeshBasicMaterial({color: 0x2a7e88, depthTest: false});
  for (let joint = 0; joint < model.numJoints; joint += 1) {
    const sphere = new THREE.Mesh(jointGeometry, jointMaterial);
    sphere.renderOrder = 5;
    skeletonGroup.add(sphere);
    skeletonJoints.push(sphere);
    if (model.jointParents[joint] < 0) {
      skeletonBones.push(null);
    } else {
      const bone = new THREE.Mesh(boneGeometry, boneMaterial);
      bone.renderOrder = 4;
      skeletonGroup.add(bone);
      skeletonBones.push(bone);
    }
  }
  skeletonGroup.visible = false;
  root.add(skeletonGroup);
}


function createLandmarks() {
  const count = model.landmarkIndices.length / 3;
  const landmarkGeometry = new THREE.BufferGeometry();
  landmarkGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  landmarkPoints = new THREE.Points(
    landmarkGeometry,
    new THREE.PointsMaterial({color: 0xd65e38, size: 0.007, sizeAttenuation: true, depthTest: false})
  );
  landmarkPoints.renderOrder = 6;
  landmarkPoints.visible = false;
  root.add(landmarkPoints);
}


function createSceneModel() {
  vertices = new Float32Array(model.numVertices * 3);
  model.computeVertices(vertices);
  geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(vertices.length).fill(1), 3));
  geometry.setIndex(new THREE.BufferAttribute(buildGroupedTriangleIndex(), 1));
  geometry.computeVertexNormals();
  createMaterials();
  mesh = new THREE.Mesh(geometry, componentMaterials);
  root.add(mesh);

  quadEdges = buildQuadEdges(model.quads);
  wireGeometry = new THREE.BufferGeometry();
  wire = new THREE.LineSegments(
    wireGeometry,
    new THREE.LineBasicMaterial({color: 0x2a3a3d, transparent: true, opacity: 0.78})
  );
  wire.visible = false;
  root.add(wire);

  createSkeleton();
  createLandmarks();
  updateQuadWire();
  updateSkeleton();
  updateLandmarks();

  const bounds = computeBounds(vertices);
  centerOffset.set(
    -(bounds.min[0] + bounds.max[0]) * 0.5,
    -(bounds.min[1] + bounds.max[1]) * 0.5,
    -(bounds.min[2] + bounds.max[2]) * 0.5
  );
  root.position.copy(centerOffset);
  const height = bounds.max[1] - bounds.min[1];
  camera.position.set(0, height * 0.02, Math.max(height * 1.85, 0.55));
  controls.target.set(0, 0.01, 0);
  controls.update();
  setMode(currentMode);
  publishDebug(bounds);
}


function setMode(mode) {
  if (!MODE_INFO[mode]) mode = 'solid';
  currentMode = mode;
  document.querySelectorAll('[data-mode]').forEach((button) => {
    button.classList.toggle('active', button.dataset.mode === mode);
  });
  const [index, label, help] = MODE_INFO[mode];
  elements.modeIndex.textContent = index;
  elements.modeLabel.textContent = label;
  elements.modeHelp.textContent = help;
  if (mesh) {
    mesh.visible = mode !== 'wire';
    wire.visible = mode === 'wire';
    skeletonGroup.visible = mode === 'skeleton';
    landmarkPoints.visible = mode === 'landmarks';
    updateMaterialMode();
    if (mode === 'wire') updateQuadWire();
    publishDebug();
  }
  elements.status.textContent = label;
}


function prettyName(name) {
  return name.replace(/_region$/, '').replaceAll('_', ' ');
}


function createParameterRow(kind, index, name, controlsMap) {
  const row = document.createElement('div');
  row.className = 'parameterRow';
  const label = document.createElement('label');
  label.htmlFor = `${kind}-${index}`;
  label.textContent = name;
  label.title = name;
  const input = document.createElement('input');
  input.id = `${kind}-${index}`;
  input.type = 'range';
  input.min = '-3';
  input.max = '3';
  input.step = '0.01';
  input.value = '0';
  const output = document.createElement('output');
  output.htmlFor = input.id;
  output.textContent = '0.00';
  input.addEventListener('input', () => {
    const value = Number(input.value);
    output.textContent = value.toFixed(2);
    if (kind === 'identity') model.setIdentityParam(index, value);
    else model.setExpressionParam(index, value);
    requestGeometryUpdate(`${kind} ${String(index).padStart(3, '0')} · ${value.toFixed(2)}σ`);
  });
  row.append(label, input, output);
  controlsMap.set(index, {input, output});
  return row;
}


function buildParameterGroups(target, groups, names, kind, controlsMap) {
  groups.forEach((group, groupIndex) => {
    const details = document.createElement('details');
    details.className = 'parameterGroup';
    details.open = groupIndex === 0;
    const summary = document.createElement('summary');
    summary.innerHTML = `<strong>${prettyName(group.name)}</strong><span>${group.count} components</span>`;
    const body = document.createElement('div');
    body.className = 'parameterGroupBody';
    let rendered = Math.min(10, group.count);
    for (let local = 0; local < rendered; local += 1) {
      const index = group.start + local;
      body.append(createParameterRow(kind, index, names[index], controlsMap));
    }
    if (rendered < group.count) {
      const reveal = document.createElement('button');
      reveal.type = 'button';
      reveal.className = 'revealButton';
      reveal.textContent = `Show remaining ${group.count - rendered}`;
      reveal.addEventListener('click', () => {
        const fragment = document.createDocumentFragment();
        for (let local = rendered; local < group.count; local += 1) {
          const index = group.start + local;
          fragment.append(createParameterRow(kind, index, names[index], controlsMap));
        }
        reveal.before(fragment);
        reveal.remove();
        rendered = group.count;
        syncParameterControls(kind);
      });
      body.append(reveal);
    }
    details.append(summary, body);
    target.append(details);
  });
}


function syncParameterControls(kind) {
  const values = kind === 'identity' ? model.identity : model.expression;
  const controlsMap = kind === 'identity' ? identityControls : expressionControls;
  for (const [index, control] of controlsMap) {
    control.input.value = String(values[index]);
    control.output.textContent = values[index].toFixed(2);
  }
}


function createPoseRow(joint, axis) {
  const key = `${joint}:${axis}`;
  const row = document.createElement('div');
  row.className = 'parameterRow';
  const label = document.createElement('label');
  label.textContent = `${axis.toUpperCase()} rotation`;
  const input = document.createElement('input');
  input.id = `pose-${joint}-${axis}`;
  label.htmlFor = input.id;
  input.type = 'range';
  input.min = '-35';
  input.max = '35';
  input.step = '1';
  input.value = '0';
  const output = document.createElement('output');
  output.htmlFor = input.id;
  output.textContent = '0°';
  input.addEventListener('input', () => {
    output.textContent = `${input.value}°`;
    const base = joint * 3;
    const values = [model.rotations[base], model.rotations[base + 1], model.rotations[base + 2]];
    values['xyz'.indexOf(axis)] = Number(input.value) * Math.PI / 180;
    model.setJointRotation(joint, ...values);
    requestGeometryUpdate(`${model.meta.jointNames[joint]} ${axis.toUpperCase()} · ${input.value}°`);
  });
  row.append(label, input, output);
  poseControls.set(key, {input, output});
  return row;
}


function buildPoseControls() {
  model.meta.jointNames.forEach((name, joint) => {
    const details = document.createElement('details');
    details.className = 'parameterGroup';
    details.open = joint < 2;
    const summary = document.createElement('summary');
    summary.innerHTML = `<strong>${prettyName(name)}</strong><span>axis-angle</span>`;
    const body = document.createElement('div');
    body.className = 'parameterGroupBody';
    for (const axis of 'xyz') body.append(createPoseRow(joint, axis));
    details.append(summary, body);
    elements.poseControls.append(details);
  });

  const translation = document.createElement('details');
  translation.className = 'parameterGroup';
  const summary = document.createElement('summary');
  summary.innerHTML = '<strong>translation</strong><span>millimetres</span>';
  const body = document.createElement('div');
  body.className = 'parameterGroupBody';
  for (let axis = 0; axis < 3; axis += 1) {
    const row = document.createElement('div');
    row.className = 'parameterRow';
    const label = document.createElement('label');
    label.textContent = `${'XYZ'[axis]} translation`;
    const input = document.createElement('input');
    input.id = `translation-${axis}`;
    label.htmlFor = input.id;
    input.type = 'range';
    input.min = '-60';
    input.max = '60';
    input.step = '1';
    input.value = '0';
    const output = document.createElement('output');
    output.htmlFor = input.id;
    output.textContent = '0 mm';
    input.addEventListener('input', () => {
      output.textContent = `${input.value} mm`;
      const values = [...model.translation];
      values[axis] = Number(input.value) / 1000;
      model.setTranslation(...values);
      requestGeometryUpdate(`Translation ${'XYZ'[axis]} · ${input.value} mm`);
    });
    row.append(label, input, output);
    body.append(row);
    poseControls.set(`translation:${axis}`, {input, output});
  }
  translation.append(summary, body);
  elements.poseControls.append(translation);
}


function syncPoseControls() {
  for (let joint = 0; joint < model.numJoints; joint += 1) {
    for (let axis = 0; axis < 3; axis += 1) {
      const control = poseControls.get(`${joint}:${'xyz'[axis]}`);
      if (!control) continue;
      const degrees = model.rotations[joint * 3 + axis] * 180 / Math.PI;
      control.input.value = String(degrees);
      control.output.textContent = `${Math.round(degrees)}°`;
    }
  }
  for (let axis = 0; axis < 3; axis += 1) {
    const control = poseControls.get(`translation:${axis}`);
    if (!control) continue;
    const millimetres = model.translation[axis] * 1000;
    control.input.value = String(millimetres);
    control.output.textContent = `${Math.round(millimetres)} mm`;
  }
}


function optionLabel(value) {
  return String(value).replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}


function populateSemanticControls() {
  samplers.genders.forEach((gender, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = optionLabel(gender);
    elements.gender.append(option);
  });
  samplers.ethnicities.forEach((ethnicity, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = optionLabel(ethnicity);
    elements.ethnicity.append(option);
  });
  samplers.expressionClasses.forEach((label, index) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.textContent = optionLabel(label);
    chip.addEventListener('click', () => sampleExpression(index, chip));
    elements.expressionChips.append(chip);
  });
}


function selectionWeights(select, length) {
  if (select.value === 'blend') return new Array(length).fill(1);
  const weights = new Array(length).fill(0);
  weights[Number(select.value)] = 1;
  return weights;
}


function sampleIdentity(randomMix = false) {
  samplers.seed(sampleSeed++);
  const sigma = Number(elements.variation.value);
  const vector = randomMix
    ? samplers.randomIdentity(sigma)
    : samplers.sampleIdentity(
        selectionWeights(elements.gender, samplers.genders.length),
        selectionWeights(elements.ethnicity, samplers.ethnicities.length),
        sigma
      );
  model.setIdentityVector(vector);
  syncParameterControls('identity');
  requestGeometryUpdate(randomMix ? 'Random demographic blend sampled' : 'Semantic identity sampled');
}


function sampleExpression(classIndex, chip = null) {
  samplers.seed(sampleSeed++);
  const vector = samplers.sampleExpression(classIndex, 0.82);
  model.setExpressionVector(vector);
  syncParameterControls('expression');
  document.querySelectorAll('.chip').forEach((button) => button.classList.toggle('active', button === chip));
  requestGeometryUpdate(`${samplers.expressionClasses[classIndex]} expression sampled`);
}


function resetIdentity() {
  model.resetIdentity();
  syncParameterControls('identity');
  requestGeometryUpdate('Identity returned to template');
}


function resetExpression() {
  model.resetExpression();
  syncParameterControls('expression');
  document.querySelectorAll('.chip').forEach((button) => button.classList.remove('active'));
  requestGeometryUpdate('Expression returned to neutral');
}


function resetPose() {
  model.resetPose();
  syncPoseControls();
  requestGeometryUpdate('Four-joint pose reset');
}


function resetAll() {
  model.resetAll();
  syncParameterControls('identity');
  syncParameterControls('expression');
  syncPoseControls();
  document.querySelectorAll('.chip').forEach((button) => button.classList.remove('active'));
  componentVisible.fill(true);
  document.querySelectorAll('[data-component]').forEach((checkbox) => { checkbox.checked = true; });
  updateMaterialMode();
  controls.reset();
  requestGeometryUpdate('Complete model reset');
}


function bindUi() {
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((button) => button.classList.toggle('active', button === tab));
      document.querySelectorAll('.panelPage').forEach((page) => page.classList.toggle('active', page.dataset.page === tab.dataset.tab));
    });
  });
  document.querySelectorAll('[data-mode]').forEach((button) => {
    button.addEventListener('click', () => setMode(button.dataset.mode));
  });
  document.querySelectorAll('[data-component]').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      const index = model.meta.componentNames.indexOf(checkbox.dataset.component);
      componentVisible[index] = checkbox.checked;
      updateMaterialMode();
      updateQuadWire();
      elements.status.textContent = `${prettyName(checkbox.dataset.component)} ${checkbox.checked ? 'visible' : 'hidden'}`;
    });
  });
  elements.variation.addEventListener('input', () => {
    elements.variationValue.textContent = Number(elements.variation.value).toFixed(2);
  });
  document.querySelector('#newIdentityBtn').addEventListener('click', () => sampleIdentity(false));
  document.querySelector('#randomIdentityBtn').addEventListener('click', () => sampleIdentity(true));
  document.querySelector('#neutralIdentityBtn').addEventListener('click', resetIdentity);
  document.querySelector('#randomExpressionBtn').addEventListener('click', () => {
    samplers.seed(sampleSeed++);
    model.setExpressionVector(samplers.randomExpression(0.82));
    syncParameterControls('expression');
    document.querySelectorAll('.chip').forEach((button) => button.classList.remove('active'));
    requestGeometryUpdate('Multi-class expression blend sampled');
  });
  document.querySelector('#neutralExpressionBtn').addEventListener('click', resetExpression);
  document.querySelector('#neutralPoseBtn').addEventListener('click', resetPose);
  document.querySelector('#resetAllBtn').addEventListener('click', resetAll);
}


function resize() {
  const {clientWidth: width, clientHeight: height} = elements.viewer;
  if (!width || !height) return;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}


function enableDemo() {
  demoEnabled = true;
  demoStart = performance.now();
  model.resetAll();
  root.rotation.set(0, 0, 0);
  setMode('anatomy');
  requestGeometryUpdate('Demo · neutral anatomy');
}


function updateDemo(now) {
  const next = sampleGNMDemo((now - demoStart) / 1000);
  const demoControls = mapGNMDemoControls(next);
  const phaseChanged = demoState?.phaseId !== next.phaseId;
  demoState = next;

  demoControls.expression.forEach(([index, value]) => model.setExpressionParam(index, value));
  demoControls.identity.forEach(([index, value]) => model.setIdentityParam(index, value));
  model.setJointRotation(demoControls.leftEyeJoint, 0, demoControls.eyeYawRadians, 0);
  model.setJointRotation(demoControls.rightEyeJoint, 0, demoControls.eyeYawRadians, 0);
  root.rotation.y = Math.sin(next.progress * TAU) * 0.105;

  if (phaseChanged) {
    setMode(next.mode);
    const featureIndex = GNM_DEMO_PHASES.findIndex((phase) => phase.id === next.phaseId) + 1;
    const featureCount = GNM_DEMO_PHASES.length;
    elements.modeIndex.textContent =
      `DEMO ${String(featureIndex).padStart(2, '0')} / ${String(featureCount).padStart(2, '0')}`;
    elements.modeLabel.textContent = next.phaseLabel;
    elements.modeHelp.textContent = DEMO_PHASE_HELP[next.phaseId];
  }
  needsGeometryUpdate = true;
  elements.status.textContent = `Continuous demo · ${next.phaseLabel}`;
}


function animate(now) {
  requestAnimationFrame(animate);
  if (demoEnabled) updateDemo(now);
  if (needsGeometryUpdate) updateGeometry();
  controls.update();
  renderer.render(scene, camera);
}


async function initialize() {
  let modelProgress = 0;
  let samplerProgress = 0;
  try {
    [model, samplers] = await Promise.all([
      GNMHeadModel.load('./assets/gnm_head_web.bin', (progress) => {
        modelProgress = progress;
        updateLoading(modelProgress, samplerProgress);
      }),
      GNMSamplers.load('./assets/gnm_samplers_web.bin', (progress) => {
        samplerProgress = progress;
        updateLoading(modelProgress, samplerProgress);
      }),
    ]);

    createSceneModel();
    buildParameterGroups(elements.identityGroups, model.meta.identityGroups, model.meta.identityNames, 'identity', identityControls);
    buildParameterGroups(elements.expressionGroups, model.meta.expressionGroups, model.meta.expressionNames, 'expression', expressionControls);
    buildPoseControls();
    populateSemanticControls();
    bindUi();

    elements.modelMeta.textContent = `${model.numVertices.toLocaleString()} vertices · ${model.meta.numTriangles.toLocaleString()} triangles · ${model.numJoints} joints`;
    elements.status.textContent = `GNM ${model.meta.gnmVersion} · ${model.meta.sourceCommit.slice(0, 7)}`;
    const query = new URLSearchParams(window.location.search);
    setMode(query.get('mode') || 'solid');
    elements.loadingBar.style.width = '100%';
    window.setTimeout(() => elements.loading.classList.add('hidden'), 140);
    if (query.get('demo') === '1') enableDemo();
  } catch (error) {
    console.error(error);
    elements.loadingLabel.textContent = `Unable to load GNM Head: ${error.message}`;
    elements.loadingBar.style.width = '100%';
    elements.loadingBar.style.background = '#d35e6e';
    elements.status.textContent = 'Model load failed';
    debugSnapshot = Object.freeze({loaded: false, error: error.message});
  }
}


Object.defineProperty(globalThis, '__gnmViewerDebug', {
  configurable: false,
  enumerable: true,
  get: () => debugSnapshot,
});
new ResizeObserver(resize).observe(elements.viewer);
resize();
requestAnimationFrame(animate);
initialize();
