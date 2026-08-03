import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

import {GNMHeadModel, parseContainer} from '../viewers/gnm-head/public/model.js';
import {GNMSamplers} from '../viewers/gnm-head/public/semantic-sampler.js';
import {
  mapGNMDemoControls,
  sampleGNMDemo,
} from '../viewers/gnm-head/public/demo-timeline.js';


const ROOT = new URL('../', import.meta.url);


async function readArrayBuffer(path) {
  const bytes = await readFile(new URL(path, ROOT));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}


function sparseVector(dimension, entries) {
  const values = new Float32Array(dimension);
  for (const [index, value] of Object.entries(entries)) values[Number(index)] = value;
  return values;
}


function assertVectorClose(actual, expected, tolerance, label) {
  assert.equal(actual.length, expected.length, `${label}: dimension`);
  for (let index = 0; index < actual.length; index += 1) {
    assert.ok(
      Math.abs(actual[index] - expected[index]) <= tolerance,
      `${label}[${index}]: ${actual[index]} vs ${expected[index]}`
    );
  }
}


function meanAxis(vertices, predicate, axis) {
  let sum = 0;
  let count = 0;
  for (let vertex = 0; vertex < vertices.length / 3; vertex += 1) {
    if (!predicate(vertex)) continue;
    sum += vertices[vertex * 3 + axis];
    count += 1;
  }
  return sum / count;
}


function applyDemoControls(model, controls) {
  controls.expression.forEach(([index, value]) => model.setExpressionParam(index, value));
  controls.identity.forEach(([index, value]) => model.setIdentityParam(index, value));
  model.setJointRotation(controls.leftEyeJoint, 0, controls.eyeYawRadians, 0);
  model.setJointRotation(controls.rightEyeJoint, 0, controls.eyeYawRadians, 0);
}


test('real GNMW forward agrees with the pinned official PyTorch CPU reference', async () => {
  const reference = JSON.parse(
    await readFile(new URL('tests/fixtures/gnm_official_reference.json', ROOT), 'utf8')
  );
  const {meta, sections} = parseContainer(
    await readArrayBuffer('viewers/gnm-head/public/assets/gnm_head_web.bin')
  );
  const model = new GNMHeadModel(meta, sections);
  assert.equal(meta.sourceCommit, reference.sourceCommit);
  assert.equal(meta.sourceModelSha256, reference.sourceModelSha256);

  const identity = sparseVector(model.identityDim, reference.parameters.identity);
  const expression = sparseVector(model.expressionDim, reference.parameters.expression);
  const vertices = new Float32Array(model.numVertices * 3);

  for (const scenario of reference.scenarios) {
    model.resetAll();
    if (scenario.name === 'identity' || scenario.name === 'pose') model.setIdentityVector(identity);
    if (scenario.name === 'expression' || scenario.name === 'pose') {
      model.setExpressionVector(expression);
    }
    if (scenario.name === 'pose') {
      reference.parameters.rotations.forEach((rotation, joint) => {
        model.setJointRotation(joint, ...rotation);
      });
      model.setTranslation(...reference.parameters.translation);
    }
    model.computeVertices(vertices);

    reference.vertexIndices.forEach((vertexIndex, sampleIndex) => {
      assertVectorClose(
        vertices.subarray(vertexIndex * 3, vertexIndex * 3 + 3),
        scenario.vertices[sampleIndex],
        0.0003,
        `${scenario.name}.vertex.${vertexIndex}`
      );
    });
    scenario.jointsWorld.forEach((joint, jointIndex) => {
      assertVectorClose(
        model.jointsWorld.subarray(jointIndex * 3, jointIndex * 3 + 3),
        joint,
        0.00001,
        `${scenario.name}.joint.${jointIndex}`
      );
    });
  }
});


test('real semantic sampler contract is finite, complete, and reproducible', async () => {
  const {meta, sections} = parseContainer(
    await readArrayBuffer('viewers/gnm-head/public/assets/gnm_samplers_web.bin')
  );
  const samplers = new GNMSamplers(meta, sections);
  assert.equal(samplers.expressionClasses.length, 20);
  assert.equal(new Set(samplers.expressionClasses).size, 20);

  samplers.seed(20260803);
  const identityA = samplers.sampleIdentity([1, 0], [0, 1, 0, 0], 0.85);
  samplers.seed(20260803);
  const identityB = samplers.sampleIdentity([1, 0], [0, 1, 0, 0], 0.85);
  assert.equal(identityA.length, 253);
  assert.deepEqual(identityA, identityB);
  assert.ok(identityA.every(Number.isFinite));

  samplers.seed(17);
  const expression = samplers.sampleExpression({5: 0.7, 10: 0.3}, 0.8);
  assert.equal(expression.length, 383);
  assert.ok(expression.every(Number.isFinite));
});


test('demo controls open the mouth and move the tongue forward on the real asset', async () => {
  const {meta, sections} = parseContainer(
    await readArrayBuffer('viewers/gnm-head/public/assets/gnm_head_web.bin')
  );
  const model = new GNMHeadModel(meta, sections);
  const neutral = new Float32Array(model.numVertices * 3);
  const deformed = new Float32Array(model.numVertices * 3);
  model.computeVertices(neutral);

  const upperLip = (vertex) => model.regionId[vertex] === 17;
  const lowerLip = (vertex) => model.regionId[vertex] === 18;
  const tongue = (vertex) => model.componentId[vertex] === 5;
  const neutralLipGap = meanAxis(neutral, upperLip, 1) - meanAxis(neutral, lowerLip, 1);
  const neutralTongueZ = meanAxis(neutral, tongue, 2);

  applyDemoControls(model, mapGNMDemoControls(sampleGNMDemo(9.75)));
  model.computeVertices(deformed);
  const teethLipGap = meanAxis(deformed, upperLip, 1) - meanAxis(deformed, lowerLip, 1);
  assert.ok(teethLipGap - neutralLipGap > 0.006, 'teeth phase must open the lips by more than 6 mm');

  model.resetAll();
  applyDemoControls(model, mapGNMDemoControls(sampleGNMDemo(13.25)));
  model.computeVertices(deformed);
  const tongueZ = meanAxis(deformed, tongue, 2);
  const tongueAdvance = tongueZ - neutralTongueZ;
  assert.ok(
    tongueAdvance > 0.004,
    `tongue phase must move forward by more than 4 mm; received ${tongueAdvance * 1000} mm`
  );
});
