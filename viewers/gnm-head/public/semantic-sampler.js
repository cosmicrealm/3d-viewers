/**
 * Dependency-free conditional-VAE decoders for GNM semantic parameters.
 * Adapted from Google XR Blocks' Apache-2.0 SemanticSampler.js:
 * https://github.com/google/xrblocks/blob/main/demos/gnm/SemanticSampler.js
 */

import {fetchWithProgress, parseContainer} from './model.js';


export function createRng(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}


function gaussian(rng) {
  let u = 0;
  while (u === 0) u = rng();
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}


class MLPDecoder {
  constructor(layers) {
    if (!Array.isArray(layers) || layers.length === 0) {
      throw new Error('Semantic decoder must contain at least one layer.');
    }
    for (let index = 0; index < layers.length; index += 1) {
      const layer = layers[index];
      if (
        !layer.weights ||
        layer.weights.length !== layer.inputDim * layer.outputDim ||
        !layer.bias ||
        layer.bias.length !== layer.outputDim ||
        (index > 0 && layers[index - 1].outputDim !== layer.inputDim)
      ) {
        throw new Error(`Semantic decoder layer ${index} has an invalid contract.`);
      }
    }
    this.layers = layers;
    this.inputDim = layers[0].inputDim;
    this.outputDim = layers.at(-1).outputDim;
    let maxDim = this.inputDim;
    for (const layer of layers) maxDim = Math.max(maxDim, layer.outputDim);
    this._bufferA = new Float32Array(maxDim);
    this._bufferB = new Float32Array(maxDim);
  }

  forward(input) {
    if (input.length !== this.inputDim || !input.every(Number.isFinite)) {
      throw new Error('Semantic decoder input has an invalid contract.');
    }
    let current = this._bufferA;
    let output = this._bufferB;
    current.fill(0);
    current.set(input);
    let currentDim = this.inputDim;
    for (const layer of this.layers) {
      const {weights, bias, activation, outputDim} = layer;
      for (let outIndex = 0; outIndex < outputDim; outIndex += 1) {
        let total = bias[outIndex];
        for (let inputIndex = 0; inputIndex < currentDim; inputIndex += 1) {
          total += current[inputIndex] * weights[inputIndex * outputDim + outIndex];
        }
        output[outIndex] = activation === 'relu' && total < 0 ? 0 : total;
      }
      [current, output] = [output, current];
      currentDim = outputDim;
    }
    return current.slice(0, currentDim);
  }
}


function normalizeInto(target, offset, weights) {
  let total = 0;
  for (const weight of weights) total += weight;
  if (!(total > 0)) total = 1;
  for (let index = 0; index < weights.length; index += 1) {
    target[offset + index] = weights[index] / total;
  }
}


function validateSigma(sigma) {
  if (!Number.isFinite(sigma) || sigma < 0) {
    throw new RangeError('Semantic sampler sigma must be finite and non-negative.');
  }
}


export class GNMSamplers {
  constructor(meta, sections) {
    this.identityMeta = meta.identity;
    this.expressionMeta = meta.expression;
    this.identityDecoder = new MLPDecoder(
      meta.identity.layers.map((layer) => ({
        ...layer,
        weights: sections[layer.weights],
        bias: sections[layer.bias],
      }))
    );
    this.expressionDecoder = new MLPDecoder(
      meta.expression.layers.map((layer) => ({
        ...layer,
        weights: sections[layer.weights],
        bias: sections[layer.bias],
      }))
    );
    this.genders = meta.identity.genders;
    this.ethnicities = meta.identity.ethnicities;
    this.expressionClasses = meta.expression.labels;
    this._rng = createRng(20260717);
  }

  static async load(url, onProgress) {
    const buffer = await fetchWithProgress(url, onProgress);
    const {meta, sections} = parseContainer(buffer);
    return new GNMSamplers(meta, sections);
  }

  seed(value) {
    this._rng = createRng(value);
  }

  _sampleLatent(dimension, sigma) {
    const latent = new Float32Array(dimension);
    for (let index = 0; index < dimension; index += 1) {
      latent[index] = gaussian(this._rng) * sigma;
    }
    return latent;
  }

  sampleIdentity(genderWeights, ethnicityWeights, sigma = 1) {
    validateSigma(sigma);
    if (genderWeights.length !== this.genders.length) {
      throw new RangeError('Identity gender weights have the wrong length.');
    }
    if (ethnicityWeights.length !== this.ethnicities.length) {
      throw new RangeError('Identity ethnicity weights have the wrong length.');
    }
    const {latentDim} = this.identityMeta;
    const input = new Float32Array(this.identityDecoder.inputDim);
    input.set(this._sampleLatent(latentDim, sigma));
    normalizeInto(input, latentDim, genderWeights);
    normalizeInto(input, latentDim + genderWeights.length, ethnicityWeights);
    return this.identityDecoder.forward(input);
  }

  sampleExpression(classWeights, sigma = 1) {
    validateSigma(sigma);
    const {latentDim} = this.expressionMeta;
    const entries =
      typeof classWeights === 'number'
        ? [[classWeights, 1]]
        : Object.entries(classWeights).map(([index, weight]) => [Number(index), weight]);
    if (
      entries.length === 0 ||
      entries.some(
        ([index, weight]) =>
          !Number.isInteger(index) ||
          index < 0 ||
          index >= this.expressionClasses.length ||
          !Number.isFinite(weight) ||
          weight < 0
      )
    ) {
      throw new RangeError('Expression class weights have an invalid label or value.');
    }
    let total = entries.reduce((sum, [, weight]) => sum + weight, 0);
    if (!(total > 0)) total = 1;
    const input = new Float32Array(this.expressionDecoder.inputDim);
    for (const [classIndex, weight] of entries) {
      const normalizedWeight = weight / total;
      const latent = this._sampleLatent(latentDim, sigma);
      for (let index = 0; index < latentDim; index += 1) {
        input[index] += latent[index] * normalizedWeight;
      }
      input[latentDim + classIndex] += normalizedWeight;
    }
    return this.expressionDecoder.forward(input);
  }

  randomIdentity(sigma = 1) {
    return this.sampleIdentity(
      this.genders.map(() => this._rng()),
      this.ethnicities.map(() => this._rng()),
      sigma
    );
  }

  randomExpression(sigma = 1, maxClasses = 3) {
    validateSigma(sigma);
    const upper = Math.max(1, Math.min(Math.floor(maxClasses), this.expressionClasses.length));
    const lower = Math.min(2, upper);
    const count = lower + Math.floor(this._rng() * (upper - lower + 1));
    const selected = new Set();
    while (selected.size < count) {
      selected.add(Math.floor(this._rng() * this.expressionClasses.length));
    }
    const weights = {};
    for (const classIndex of selected) weights[classIndex] = this._rng();
    return this.sampleExpression(weights, sigma);
  }
}
