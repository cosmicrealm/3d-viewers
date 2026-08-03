import assert from 'node:assert/strict';
import test from 'node:test';

import {
  GNMHeadModel,
  axisAngleToMatrix,
  parseContainer,
} from '../viewers/gnm-head/public/model.js';
import {
  GNMSamplers,
  createRng,
} from '../viewers/gnm-head/public/semantic-sampler.js';


function tinyModel(sectionOverrides = {}) {
  const meta = {
    numVertices: 2,
    numTriangles: 0,
    numQuads: 0,
    numJoints: 1,
    identityDim: 1,
    expressionDim: 1,
  };
  const sections = {
    template: new Float32Array([0, 0, 0, 1, 0, 0]),
    triangles: new Uint16Array(),
    quads: new Uint16Array(),
    template_joints: new Float32Array([0, 0, 0]),
    joint_parents: new Int32Array([-1]),
    skinning_weights: new Float32Array([1, 1]),
    joint_identity_basis: new Float32Array([0, 0, 0]),
    identity_basis: new Int8Array([127, 0, 0, 127, 0, 0]),
    identity_scales: new Float32Array([0.01]),
    expression_basis: new Int8Array([0, 127, 0, 0, 127, 0]),
    expression_scales: new Float32Array([0.02]),
    component_id: new Uint8Array([0, 0]),
    material_id: new Uint8Array([0, 0]),
    region_id: new Uint8Array([255, 255]),
    landmark_indices: new Uint16Array(),
    landmark_weights: new Float32Array(),
    ...sectionOverrides,
  };
  return new GNMHeadModel(meta, sections);
}


test('axisAngleToMatrix returns identity for a zero rotation', () => {
  const matrix = new Float32Array(9);
  axisAngleToMatrix(0, 0, 0, matrix);
  assert.deepEqual(Array.from(matrix), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
});


test('GNMHeadModel applies quantized identity, expression, and translation', () => {
  const model = tinyModel();
  const vertices = new Float32Array(6);

  model.setIdentityParam(0, 2);
  model.setExpressionParam(0, -0.5);
  model.setTranslation(0.25, 0.5, -0.25);
  model.computeVertices(vertices);

  assert.deepEqual(
    Array.from(vertices).map((value) => Number(value.toFixed(5))),
    [2.79, -0.77, -0.25, 3.79, -0.77, -0.25]
  );
  assert.deepEqual(
    Array.from(model.jointsWorld).map((value) => Number(value.toFixed(5))),
    [0.25, 0.5, -0.25]
  );
});


test('GNMHeadModel reset restores its neutral template', () => {
  const model = tinyModel();
  const vertices = new Float32Array(6);
  model.setIdentityParam(0, 1);
  model.setExpressionParam(0, 1);
  model.setTranslation(1, 2, 3);

  model.resetAll();
  model.computeVertices(vertices);

  assert.deepEqual(Array.from(vertices), [0, 0, 0, 1, 0, 0]);
});


test('GNMHeadModel fails closed on an incomplete topology contract', () => {
  assert.throws(() => tinyModel({quads: undefined}), /quads.*invalid length/i);
  assert.throws(
    () => tinyModel({component_id: new Uint8Array([0])}),
    /componentId.*invalid length/i
  );
});


test('createRng is deterministic', () => {
  const a = createRng(1234);
  const b = createRng(1234);
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
});


test('GNMSamplers returns deterministic finite vectors with expected dimensions', () => {
  const meta = {
    identity: {
      latentDim: 1,
      conditionDim: 2,
      genders: ['a'],
      ethnicities: ['b'],
      layers: [
        {weights: 'identity_w0', bias: 'identity_b0', activation: 'linear', inputDim: 3, outputDim: 2},
      ],
    },
    expression: {
      latentDim: 1,
      conditionDim: 1,
      labels: ['smile'],
      layers: [
        {weights: 'expression_w0', bias: 'expression_b0', activation: 'linear', inputDim: 2, outputDim: 3},
      ],
    },
  };
  const sections = {
    identity_w0: new Float32Array([1, 2, 3, 4, 5, 6]),
    identity_b0: new Float32Array([0, 0]),
    expression_w0: new Float32Array([1, 2, 3, 4, 5, 6]),
    expression_b0: new Float32Array([0, 0, 0]),
  };
  const first = new GNMSamplers(meta, sections);
  const second = new GNMSamplers(meta, sections);
  first.seed(99);
  second.seed(99);

  const identityA = first.sampleIdentity([1], [1], 0.5);
  const identityB = second.sampleIdentity([1], [1], 0.5);
  const expression = first.sampleExpression(0, 0.5);

  assert.deepEqual(identityA, identityB);
  assert.equal(identityA.length, 2);
  assert.equal(expression.length, 3);
  assert.ok([...identityA, ...expression].every(Number.isFinite));
});


test('GNMSamplers rejects invalid conditioning dimensions and labels', () => {
  const meta = {
    identity: {
      latentDim: 1,
      conditionDim: 2,
      genders: ['a'],
      ethnicities: ['b'],
      layers: [
        {weights: 'iw', bias: 'ib', activation: 'linear', inputDim: 3, outputDim: 2},
      ],
    },
    expression: {
      latentDim: 1,
      conditionDim: 1,
      labels: ['smile'],
      layers: [
        {weights: 'ew', bias: 'eb', activation: 'linear', inputDim: 2, outputDim: 3},
      ],
    },
  };
  const samplers = new GNMSamplers(meta, {
    iw: new Float32Array(6),
    ib: new Float32Array(2),
    ew: new Float32Array(6),
    eb: new Float32Array(3),
  });
  assert.throws(() => samplers.sampleIdentity([], [1]), /gender weights/i);
  assert.throws(() => samplers.sampleExpression(2), /expression class/i);
  assert.equal(samplers.randomExpression().length, 3);
});


test('parseContainer rejects non-GNMW data', () => {
  assert.throws(() => parseContainer(new ArrayBuffer(16)), /GNMW/);
});
