/**
 * Browser forward model for GNM Head v3.0.
 *
 * Adapted from Google XR Blocks' Apache-2.0 GNMModel.js implementation:
 * https://github.com/google/xrblocks/blob/main/demos/gnm/GNMModel.js
 *
 * The linear bases are stored as int8 rows with one float32 scale per
 * component. The v3.0 open model's pose-correctives regressor is all zeros, so
 * the runtime path is bind shape -> identity-dependent joints -> FK -> LBS.
 */

const MAGIC = 0x474e4d57; // GNMW
const EPSILON = 1e-8;
const MAX_INCREMENTAL_UPDATES = 2000;

const DTYPE_CTORS = {
  float32: Float32Array,
  int8: Int8Array,
  uint8: Uint8Array,
  uint16: Uint16Array,
  int32: Int32Array,
};


export function parseContainer(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 12) throw new Error('Not a GNMW container.');
  const magic =
    (view.getUint8(0) << 24) |
    (view.getUint8(1) << 16) |
    (view.getUint8(2) << 8) |
    view.getUint8(3);
  if (magic !== MAGIC) throw new Error('Not a GNMW container.');
  const version = view.getUint32(4, true);
  if (version !== 1) throw new Error(`Unsupported GNMW version ${version}.`);
  const headerLength = view.getUint32(8, true);
  if (headerLength <= 0 || headerLength % 4 !== 0 || 12 + headerLength > buffer.byteLength) {
    throw new Error('Invalid GNMW header length.');
  }
  const headerText = new TextDecoder().decode(new Uint8Array(buffer, 12, headerLength));
  const header = JSON.parse(headerText);
  const base = 12 + headerLength;
  const sections = {};
  for (const section of header.sections || []) {
    const Ctor = DTYPE_CTORS[section.dtype];
    if (!Ctor) throw new Error(`Unsupported GNMW dtype ${section.dtype}.`);
    const byteOffset = base + section.offset;
    if (
      byteOffset % Ctor.BYTES_PER_ELEMENT !== 0 ||
      byteOffset + section.byteLength > buffer.byteLength ||
      section.byteLength % Ctor.BYTES_PER_ELEMENT !== 0
    ) {
      throw new Error(`Invalid GNMW section ${section.name}.`);
    }
    sections[section.name] = new Ctor(
      buffer,
      byteOffset,
      section.byteLength / Ctor.BYTES_PER_ELEMENT
    );
  }
  return {meta: header.meta, sections};
}


export async function fetchWithProgress(url, onProgress) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to fetch ${url}: ${response.status}`);
  const total = Number(response.headers.get('Content-Length')) || 0;
  if (!response.body || !total) {
    const buffer = await response.arrayBuffer();
    onProgress?.(1);
    return buffer;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress?.(Math.min(received / total, 1));
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  onProgress?.(1);
  return bytes.buffer;
}


export function axisAngleToMatrix(x, y, z, out, offset = 0) {
  const normSquared = x * x + y * y + z * z;
  const angle = Math.sqrt(Math.max(normSquared, EPSILON));
  const ax = x / angle;
  const ay = y / angle;
  const az = z / angle;
  const s = Math.sin(angle);
  const c = Math.cos(angle);
  const t = 1 - c;
  out[offset + 0] = c + t * ax * ax;
  out[offset + 1] = t * ax * ay - s * az;
  out[offset + 2] = t * ax * az + s * ay;
  out[offset + 3] = t * ax * ay + s * az;
  out[offset + 4] = c + t * ay * ay;
  out[offset + 5] = t * ay * az - s * ax;
  out[offset + 6] = t * ax * az - s * ay;
  out[offset + 7] = t * ay * az + s * ax;
  out[offset + 8] = c + t * az * az;
}


export class GNMHeadModel {
  constructor(meta, sections) {
    this.meta = meta;
    this.numVertices = meta.numVertices;
    this.numJoints = meta.numJoints;
    this.identityDim = meta.identityDim;
    this.expressionDim = meta.expressionDim;

    this.template = sections.template;
    this.triangles = sections.triangles;
    this.quads = sections.quads;
    this.templateJoints = sections.template_joints;
    this.jointParents = sections.joint_parents;
    this.skinningWeights = sections.skinning_weights;
    this.jointIdentityBasis = sections.joint_identity_basis;
    this.identityBasis = sections.identity_basis;
    this.identityScales = sections.identity_scales;
    this.expressionBasis = sections.expression_basis;
    this.expressionScales = sections.expression_scales;
    this.componentId = sections.component_id;
    this.materialId = sections.material_id;
    this.regionId = sections.region_id;
    this.landmarkIndices = sections.landmark_indices;
    this.landmarkWeights = sections.landmark_weights;

    this._validateSections();

    const vertexValues = this.numVertices * 3;
    this.identity = new Float32Array(this.identityDim);
    this.expression = new Float32Array(this.expressionDim);
    this.rotations = new Float32Array(this.numJoints * 3);
    this.translation = new Float32Array(3);
    this._identitySum = new Float32Array(vertexValues);
    this._expressionSum = new Float32Array(vertexValues);
    this._bind = new Float32Array(vertexValues);
    this._jointsBind = new Float32Array(this.numJoints * 3);
    this._rotationsWorld = new Float32Array(this.numJoints * 9);
    this._skinningTranslations = new Float32Array(this.numJoints * 3);
    this.jointsWorld = new Float32Array(this.numJoints * 3);
    this._incrementalUpdates = 0;
    this.dirty = true;
  }

  static async load(url, onProgress) {
    const buffer = await fetchWithProgress(url, onProgress);
    const {meta, sections} = parseContainer(buffer);
    return new GNMHeadModel(meta, sections);
  }

  _validateSections() {
    const expected = {
      template: this.numVertices * 3,
      triangles: this.meta.numTriangles * 3,
      quads: this.meta.numQuads * 4,
      templateJoints: this.numJoints * 3,
      jointParents: this.numJoints,
      skinningWeights: this.numJoints * this.numVertices,
      jointIdentityBasis: this.identityDim * this.numJoints * 3,
      identityBasis: this.identityDim * this.numVertices * 3,
      identityScales: this.identityDim,
      expressionBasis: this.expressionDim * this.numVertices * 3,
      expressionScales: this.expressionDim,
      componentId: this.numVertices,
      materialId: this.numVertices,
      regionId: this.numVertices,
    };
    for (const [name, length] of Object.entries(expected)) {
      if (!this[name] || this[name].length !== length) {
        throw new Error(`GNM section ${name} has invalid length.`);
      }
    }
    if (
      !this.landmarkIndices ||
      !this.landmarkWeights ||
      this.landmarkIndices.length !== this.landmarkWeights.length ||
      this.landmarkIndices.length % 3 !== 0
    ) {
      throw new Error('GNM landmark sections have invalid length.');
    }
    for (const index of this.triangles) {
      if (index >= this.numVertices) throw new Error('GNM triangle index is out of range.');
    }
    for (const index of this.quads) {
      if (index >= this.numVertices) throw new Error('GNM quad index is out of range.');
    }
    for (const index of this.landmarkIndices) {
      if (index >= this.numVertices) throw new Error('GNM landmark index is out of range.');
    }
    for (let joint = 0; joint < this.numJoints; joint += 1) {
      const parent = this.jointParents[joint];
      if ((joint === 0 && parent !== -1) || (joint > 0 && (parent < 0 || parent >= joint))) {
        throw new Error(`GNM joint parent ${parent} is invalid for joint ${joint}.`);
      }
    }
    if (
      !this.identityScales.every((value) => Number.isFinite(value) && value > 0) ||
      !this.expressionScales.every((value) => Number.isFinite(value) && value > 0)
    ) {
      throw new Error('GNM quantization scales must be finite and positive.');
    }
  }

  _addComponent(sum, basis, index, factor) {
    if (factor === 0) return;
    const offset = index * sum.length;
    for (let value = 0; value < sum.length; value += 1) {
      sum[value] += basis[offset + value] * factor;
    }
  }

  _accumulate(sum, basis, scales, coefficients) {
    sum.fill(0);
    for (let component = 0; component < coefficients.length; component += 1) {
      const coefficient = coefficients[component];
      if (coefficient !== 0) {
        this._addComponent(sum, basis, component, coefficient * scales[component]);
      }
    }
  }

  _maybeReaccumulate() {
    this._incrementalUpdates += 1;
    if (this._incrementalUpdates < MAX_INCREMENTAL_UPDATES) return;
    this._incrementalUpdates = 0;
    this._accumulate(this._identitySum, this.identityBasis, this.identityScales, this.identity);
    this._accumulate(
      this._expressionSum,
      this.expressionBasis,
      this.expressionScales,
      this.expression
    );
  }

  setIdentityParam(index, value) {
    if (index < 0 || index >= this.identityDim) throw new RangeError('identity index out of range');
    const delta = value - this.identity[index];
    if (delta === 0) return;
    this.identity[index] = value;
    this._addComponent(
      this._identitySum,
      this.identityBasis,
      index,
      delta * this.identityScales[index]
    );
    this._maybeReaccumulate();
    this.dirty = true;
  }

  setExpressionParam(index, value) {
    if (index < 0 || index >= this.expressionDim) throw new RangeError('expression index out of range');
    const delta = value - this.expression[index];
    if (delta === 0) return;
    this.expression[index] = value;
    this._addComponent(
      this._expressionSum,
      this.expressionBasis,
      index,
      delta * this.expressionScales[index]
    );
    this._maybeReaccumulate();
    this.dirty = true;
  }

  setIdentityVector(values) {
    if (values.length !== this.identityDim) throw new RangeError('identity vector length mismatch');
    this.identity.set(values);
    this._accumulate(this._identitySum, this.identityBasis, this.identityScales, this.identity);
    this.dirty = true;
  }

  setExpressionVector(values) {
    if (values.length !== this.expressionDim) throw new RangeError('expression vector length mismatch');
    this.expression.set(values);
    this._accumulate(
      this._expressionSum,
      this.expressionBasis,
      this.expressionScales,
      this.expression
    );
    this.dirty = true;
  }

  setJointRotation(jointIndex, x, y, z) {
    if (jointIndex < 0 || jointIndex >= this.numJoints) throw new RangeError('joint index out of range');
    const offset = jointIndex * 3;
    this.rotations[offset] = x;
    this.rotations[offset + 1] = y;
    this.rotations[offset + 2] = z;
    this.dirty = true;
  }

  setTranslation(x, y, z) {
    this.translation[0] = x;
    this.translation[1] = y;
    this.translation[2] = z;
    this.dirty = true;
  }

  resetIdentity() {
    this.setIdentityVector(new Float32Array(this.identityDim));
  }

  resetExpression() {
    this.setExpressionVector(new Float32Array(this.expressionDim));
  }

  resetPose() {
    this.rotations.fill(0);
    this.translation.fill(0);
    this.dirty = true;
  }

  resetAll() {
    this.identity.fill(0);
    this.expression.fill(0);
    this._identitySum.fill(0);
    this._expressionSum.fill(0);
    this.resetPose();
  }

  _computeJointsBind() {
    this._jointsBind.set(this.templateJoints);
    const stride = this.numJoints * 3;
    for (let component = 0; component < this.identityDim; component += 1) {
      const coefficient = this.identity[component];
      if (coefficient === 0) continue;
      const offset = component * stride;
      for (let value = 0; value < stride; value += 1) {
        this._jointsBind[value] += this.jointIdentityBasis[offset + value] * coefficient;
      }
    }
  }

  _computeJointTransforms() {
    const localRotation = new Float32Array(9);
    for (let joint = 0; joint < this.numJoints; joint += 1) {
      axisAngleToMatrix(
        this.rotations[joint * 3],
        this.rotations[joint * 3 + 1],
        this.rotations[joint * 3 + 2],
        localRotation
      );
      let localX;
      let localY;
      let localZ;
      if (joint === 0) {
        localX = this._jointsBind[0] + this.translation[0];
        localY = this._jointsBind[1] + this.translation[1];
        localZ = this._jointsBind[2] + this.translation[2];
        this._rotationsWorld.set(localRotation, 0);
        this.jointsWorld[0] = localX;
        this.jointsWorld[1] = localY;
        this.jointsWorld[2] = localZ;
      } else {
        const parent = this.jointParents[joint];
        localX = this._jointsBind[joint * 3] - this._jointsBind[parent * 3];
        localY = this._jointsBind[joint * 3 + 1] - this._jointsBind[parent * 3 + 1];
        localZ = this._jointsBind[joint * 3 + 2] - this._jointsBind[parent * 3 + 2];
        const parentOffset = parent * 9;
        const jointOffset = joint * 9;
        for (let row = 0; row < 3; row += 1) {
          for (let column = 0; column < 3; column += 1) {
            this._rotationsWorld[jointOffset + row * 3 + column] =
              this._rotationsWorld[parentOffset + row * 3] * localRotation[column] +
              this._rotationsWorld[parentOffset + row * 3 + 1] * localRotation[3 + column] +
              this._rotationsWorld[parentOffset + row * 3 + 2] * localRotation[6 + column];
          }
        }
        this.jointsWorld[joint * 3] =
          this._rotationsWorld[parentOffset] * localX +
          this._rotationsWorld[parentOffset + 1] * localY +
          this._rotationsWorld[parentOffset + 2] * localZ +
          this.jointsWorld[parent * 3];
        this.jointsWorld[joint * 3 + 1] =
          this._rotationsWorld[parentOffset + 3] * localX +
          this._rotationsWorld[parentOffset + 4] * localY +
          this._rotationsWorld[parentOffset + 5] * localZ +
          this.jointsWorld[parent * 3 + 1];
        this.jointsWorld[joint * 3 + 2] =
          this._rotationsWorld[parentOffset + 6] * localX +
          this._rotationsWorld[parentOffset + 7] * localY +
          this._rotationsWorld[parentOffset + 8] * localZ +
          this.jointsWorld[parent * 3 + 2];
      }
    }

    for (let joint = 0; joint < this.numJoints; joint += 1) {
      const rotationOffset = joint * 9;
      const bindX = this._jointsBind[joint * 3];
      const bindY = this._jointsBind[joint * 3 + 1];
      const bindZ = this._jointsBind[joint * 3 + 2];
      this._skinningTranslations[joint * 3] =
        this.jointsWorld[joint * 3] -
        (this._rotationsWorld[rotationOffset] * bindX +
          this._rotationsWorld[rotationOffset + 1] * bindY +
          this._rotationsWorld[rotationOffset + 2] * bindZ);
      this._skinningTranslations[joint * 3 + 1] =
        this.jointsWorld[joint * 3 + 1] -
        (this._rotationsWorld[rotationOffset + 3] * bindX +
          this._rotationsWorld[rotationOffset + 4] * bindY +
          this._rotationsWorld[rotationOffset + 5] * bindZ);
      this._skinningTranslations[joint * 3 + 2] =
        this.jointsWorld[joint * 3 + 2] -
        (this._rotationsWorld[rotationOffset + 6] * bindX +
          this._rotationsWorld[rotationOffset + 7] * bindY +
          this._rotationsWorld[rotationOffset + 8] * bindZ);
    }
  }

  computeVertices(out) {
    if (out.length !== this.numVertices * 3) throw new RangeError('output vertex length mismatch');
    for (let value = 0; value < out.length; value += 1) {
      this._bind[value] =
        this.template[value] + this._identitySum[value] + this._expressionSum[value];
    }
    this._computeJointsBind();
    this._computeJointTransforms();

    for (let vertex = 0; vertex < this.numVertices; vertex += 1) {
      const x = this._bind[vertex * 3];
      const y = this._bind[vertex * 3 + 1];
      const z = this._bind[vertex * 3 + 2];
      let outX = 0;
      let outY = 0;
      let outZ = 0;
      for (let joint = 0; joint < this.numJoints; joint += 1) {
        const weight = this.skinningWeights[joint * this.numVertices + vertex];
        if (weight === 0) continue;
        const rotationOffset = joint * 9;
        outX +=
          weight *
          (this._rotationsWorld[rotationOffset] * x +
            this._rotationsWorld[rotationOffset + 1] * y +
            this._rotationsWorld[rotationOffset + 2] * z +
            this._skinningTranslations[joint * 3]);
        outY +=
          weight *
          (this._rotationsWorld[rotationOffset + 3] * x +
            this._rotationsWorld[rotationOffset + 4] * y +
            this._rotationsWorld[rotationOffset + 5] * z +
            this._skinningTranslations[joint * 3 + 1]);
        outZ +=
          weight *
          (this._rotationsWorld[rotationOffset + 6] * x +
            this._rotationsWorld[rotationOffset + 7] * y +
            this._rotationsWorld[rotationOffset + 8] * z +
            this._skinningTranslations[joint * 3 + 2]);
      }
      out[vertex * 3] = outX;
      out[vertex * 3 + 1] = outY;
      out[vertex * 3 + 2] = outZ;
    }
    this.dirty = false;
    return out;
  }

  computeLandmarks(vertices, out) {
    const count = this.landmarkIndices.length / 3;
    if (out.length < count * 3) throw new RangeError('landmark output is too small');
    for (let landmark = 0; landmark < count; landmark += 1) {
      let x = 0;
      let y = 0;
      let z = 0;
      for (let corner = 0; corner < 3; corner += 1) {
        const entry = landmark * 3 + corner;
        const vertex = this.landmarkIndices[entry] * 3;
        const weight = this.landmarkWeights[entry];
        x += vertices[vertex] * weight;
        y += vertices[vertex + 1] * weight;
        z += vertices[vertex + 2] * weight;
      }
      out[landmark * 3] = x;
      out[landmark * 3 + 1] = y;
      out[landmark * 3 + 2] = z;
    }
    return count;
  }
}
