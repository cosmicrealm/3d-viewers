import assert from 'node:assert/strict';
import test from 'node:test';

import {
  GNM_DEMO_DURATION_SECONDS,
  GNM_DEMO_PHASES,
  sampleGNMDemo,
} from '../viewers/gnm-head/public/demo-timeline.js';


const FEATURE_PHASES = ['eyes', 'lower-face', 'teeth', 'tongue'];
const CONTINUOUS_FIELDS = [
  'eyes',
  'lowerFace',
  'teeth',
  'tongue',
  'leftWink',
  'rightWink',
  'eyeYaw',
  'teethIdentityA',
  'teethIdentityB',
];


test('GNM demo declares one finite looping timeline with every requested feature phase', () => {
  assert.equal(GNM_DEMO_DURATION_SECONDS, 16);
  assert.deepEqual(
    GNM_DEMO_PHASES.filter((phase) => FEATURE_PHASES.includes(phase.id)).map((phase) => phase.id),
    FEATURE_PHASES
  );
  assert.equal(GNM_DEMO_PHASES[0].start, 0);
  assert.equal(GNM_DEMO_PHASES.at(-1).end, GNM_DEMO_DURATION_SECONDS);

  for (const phase of GNM_DEMO_PHASES) {
    assert.ok(Number.isFinite(phase.start));
    assert.ok(Number.isFinite(phase.end));
    assert.ok(phase.end > phase.start);
    assert.ok(['anatomy', 'regions'].includes(phase.mode));
  }
});


test('each feature phase peaks on its intended continuous control', () => {
  const fieldByPhase = new Map([
    ['eyes', 'eyes'],
    ['lower-face', 'lowerFace'],
    ['teeth', 'teeth'],
    ['tongue', 'tongue'],
  ]);

  for (const phaseId of FEATURE_PHASES) {
    const phase = GNM_DEMO_PHASES.find((candidate) => candidate.id === phaseId);
    const sample = sampleGNMDemo((phase.start + phase.end) * 0.5);
    assert.equal(sample.phaseId, phaseId);
    assert.equal(sample.mode, phase.mode);
    assert.ok(sample[fieldByPhase.get(phaseId)] > 0.99, `${phaseId} did not reach its peak`);
  }
});


test('timeline values are finite, bounded, continuous at boundaries, and exactly loop', () => {
  for (let frame = 0; frame <= GNM_DEMO_DURATION_SECONDS * 60; frame += 1) {
    const sample = sampleGNMDemo(frame / 60);
    for (const field of CONTINUOUS_FIELDS) {
      assert.ok(Number.isFinite(sample[field]), `${field} is not finite`);
      assert.ok(Math.abs(sample[field]) <= 1.000001, `${field} escaped its normalized range`);
    }
    assert.ok(sample.progress >= 0 && sample.progress < 1);
    assert.ok(sample.phaseProgress >= 0 && sample.phaseProgress <= 1);
  }

  const epsilon = 1e-5;
  for (const phase of GNM_DEMO_PHASES.slice(1)) {
    const before = sampleGNMDemo(phase.start - epsilon);
    const after = sampleGNMDemo(phase.start + epsilon);
    for (const field of CONTINUOUS_FIELDS) {
      assert.ok(Math.abs(before[field] - after[field]) < 1e-3, `${field} jumps at ${phase.start}s`);
    }
  }

  const start = sampleGNMDemo(0);
  const loop = sampleGNMDemo(GNM_DEMO_DURATION_SECONDS);
  for (const field of CONTINUOUS_FIELDS) assert.equal(loop[field], start[field]);
  assert.equal(loop.phaseId, start.phaseId);
  assert.equal(loop.mode, start.mode);
});
