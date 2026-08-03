const TAU = Math.PI * 2;

export const GNM_DEMO_DURATION_SECONDS = 16;

export const GNM_DEMO_PARAMETER_INDICES = Object.freeze({
  leftEyePrimary: 0,
  leftEyeSecondary: 1,
  rightEyePrimary: 100,
  rightEyeSecondary: 101,
  lowerFacePrimary: 200,
  lowerFaceSecondary: 201,
  lowerFaceTertiary: 202,
  tongueMean: 350,
  tonguePrimary: 351,
  pupils: 382,
  teethIdentityPrimary: 173,
  teethIdentitySecondary: 174,
  leftEyeJoint: 2,
  rightEyeJoint: 3,
});

export const GNM_DEMO_PHASES = Object.freeze([
  Object.freeze({id: 'neutral', label: 'Neutral anatomy', start: 0, end: 1, mode: 'anatomy'}),
  Object.freeze({id: 'eyes', label: 'Eyes · gaze and winks', start: 1, end: 4.5, mode: 'anatomy'}),
  Object.freeze({
    id: 'lower-face',
    label: 'Lower face · localized expression',
    start: 4.5,
    end: 8,
    mode: 'regions',
  }),
  Object.freeze({
    id: 'teeth',
    label: 'Mouth and teeth · internal anatomy',
    start: 8,
    end: 11.5,
    mode: 'anatomy',
  }),
  Object.freeze({
    id: 'tongue',
    label: 'Tongue · extension and recovery',
    start: 11.5,
    end: 15,
    mode: 'anatomy',
  }),
  Object.freeze({id: 'reset', label: 'Return to neutral', start: 15, end: 16, mode: 'anatomy'}),
]);


function clamp01(value) {
  return Math.min(Math.max(value, 0), 1);
}


function pulse01(value) {
  const unit = clamp01(value);
  const sine = Math.sin(Math.PI * unit);
  return sine * sine;
}


function findPhase(time) {
  return GNM_DEMO_PHASES.find((phase) => time >= phase.start && time < phase.end)
    ?? GNM_DEMO_PHASES[0];
}


export function sampleGNMDemo(seconds) {
  const finiteSeconds = Number.isFinite(seconds) ? seconds : 0;
  const time = ((finiteSeconds % GNM_DEMO_DURATION_SECONDS) + GNM_DEMO_DURATION_SECONDS)
    % GNM_DEMO_DURATION_SECONDS;
  const phase = findPhase(time);
  const phaseProgress = (time - phase.start) / (phase.end - phase.start);
  const envelope = pulse01(phaseProgress);
  const isEyes = phase.id === 'eyes';
  const isLowerFace = phase.id === 'lower-face';
  const isTeeth = phase.id === 'teeth';
  const isTongue = phase.id === 'tongue';

  return Object.freeze({
    time,
    progress: time / GNM_DEMO_DURATION_SECONDS,
    phaseId: phase.id,
    phaseLabel: phase.label,
    phaseProgress,
    mode: phase.mode,
    eyes: isEyes ? envelope : 0,
    lowerFace: isLowerFace ? envelope : 0,
    teeth: isTeeth ? envelope : 0,
    tongue: isTongue ? envelope : 0,
    leftWink: isEyes ? pulse01(phaseProgress * 2) : 0,
    rightWink: isEyes ? pulse01((phaseProgress - 0.5) * 2) : 0,
    eyeYaw: isEyes ? envelope * Math.sin(TAU * phaseProgress) : 0,
    teethIdentityA: isTeeth ? 0.72 * envelope : 0,
    teethIdentityB: isTeeth ? -0.46 * envelope : 0,
  });
}


export function mapGNMDemoControls(sample) {
  const indices = GNM_DEMO_PARAMETER_INDICES;
  return Object.freeze({
    expression: Object.freeze([
      Object.freeze([indices.leftEyePrimary, 2.15 * sample.leftWink]),
      Object.freeze([indices.leftEyeSecondary, -0.72 * sample.eyes]),
      Object.freeze([indices.rightEyePrimary, 2.15 * sample.rightWink]),
      Object.freeze([indices.rightEyeSecondary, -0.72 * sample.eyes]),
      Object.freeze([
        indices.lowerFacePrimary,
        2.05 * sample.lowerFace - 2.40 * sample.teeth - 2.20 * sample.tongue,
      ]),
      Object.freeze([
        indices.lowerFaceSecondary,
        -1.20 * sample.lowerFace + 1.40 * sample.teeth + 1.20 * sample.tongue,
      ]),
      Object.freeze([indices.lowerFaceTertiary, 0.88 * sample.lowerFace]),
      Object.freeze([indices.tongueMean, 0.95 * sample.tongue]),
      Object.freeze([indices.tonguePrimary, 3.00 * sample.tongue]),
      Object.freeze([indices.pupils, 0.72 * sample.eyes]),
    ]),
    identity: Object.freeze([
      Object.freeze([indices.teethIdentityPrimary, 2 * sample.teethIdentityA]),
      Object.freeze([indices.teethIdentitySecondary, 2 * sample.teethIdentityB]),
    ]),
    leftEyeJoint: indices.leftEyeJoint,
    rightEyeJoint: indices.rightEyeJoint,
    eyeYawRadians: sample.eyeYaw * 0.18,
  });
}
