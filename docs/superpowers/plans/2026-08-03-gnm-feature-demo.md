# GNM Feature Demo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and record a deterministic GNM Head animation that continuously demonstrates eye, lower-face, teeth, and tongue deformation.

**Architecture:** A dependency-free pure timeline module produces eased per-frame weights and small pose/identity controls. The existing Three.js viewer applies those values to fixed semantic sampler targets only under `?demo=1`, while normal interaction keeps its current behavior.

**Tech Stack:** JavaScript ES modules, Three.js 0.164.1, Node test runner, Python unittest, in-app Chromium, ffmpeg.

---

### Task 1: Specify the continuous timeline

**Files:**
- Create: `viewers/gnm-head/public/demo-timeline.js`
- Create: `tests/gnm_demo_timeline.test.mjs`

- [x] **Step 1: Write failing timeline tests**

Test the exported duration, all four named feature phases, finite bounded weights, continuity immediately across phase boundaries, and equality between time zero and one full cycle.

- [x] **Step 2: Run the focused test and confirm it fails**

Run: `node --test tests/gnm_demo_timeline.test.mjs`

Expected: FAIL because `demo-timeline.js` does not exist.

- [x] **Step 3: Implement the minimal pure timeline**

Export `GNM_DEMO_DURATION_SECONDS`, `GNM_DEMO_PHASES`, and `sampleGNMDemo(seconds)`. Use smoothstep/smootherstep envelopes for `eyes`, `lowerFace`, `teeth`, and `tongue`; include eye joint rotation, a small teeth-identity coefficient pair, view mode, and a human-readable phase label in the returned state.

- [x] **Step 4: Run the focused test and confirm it passes**

Run: `node --test tests/gnm_demo_timeline.test.mjs`

Expected: PASS with zero failures.

### Task 2: Integrate the timeline into the browser viewer

**Files:**
- Modify: `viewers/gnm-head/public/main.js`
- Modify: `viewers/gnm-head/public/index.html`
- Modify: `tests/test_gnm_viewer_contract.py`

- [x] **Step 1: Extend the viewer contract test**

Require the new timeline import, named demo phases, demo debug fields, and a cache-busted script URL.

- [x] **Step 2: Run the contract test and confirm it fails**

Run: `python -m unittest discover -s tests -p 'test_gnm_viewer_contract.py' -v`

Expected: FAIL on missing timeline integration.

- [x] **Step 3: Replace the interval-based demo**

On every demo frame, map eased weights to a small fixed set of early
`left_eye_region`, `right_eye_region`, `lower_face_region`, `tongue`, `pupils`,
and teeth identity components. Apply eye-joint rotations, switch inspection
mode only at phase boundaries, update the HUD/status text, and publish the
active phase and normalized progress through `window.__gnmViewerDebug`.

- [x] **Step 4: Run focused Node and Python tests**

Run: `node --test tests/gnm_demo_timeline.test.mjs tests/gnm_model.test.mjs tests/gnm_real_asset.test.mjs`

Run: `python -m unittest discover -s tests -p 'test_gnm_viewer_contract.py' -v`

Expected: all tests PASS.

### Task 3: Record and document the feature animation

**Files:**
- Modify: `assets/animations/gnm-browser-demo.gif`
- Modify: `README.md`
- Modify: `README.zh-CN.md`
- Modify: `viewers/gnm-head/README.md`
- Modify: `docs/gnm-head-browser.md`
- Modify: `docs/gnm-head-browser.zh-CN.md`

- [x] **Step 1: Capture the deterministic browser loop**

Start `python -m http.server 8769 -d viewers/gnm-head/public`, load `http://127.0.0.1:8769/?demo=1` at 960 x 540, wait for the loading overlay to disappear, and capture one complete cycle at a stable frame rate.

- [x] **Step 2: Encode and inspect the README GIF**

Encode with ffmpeg using a generated palette and replace `assets/animations/gnm-browser-demo.gif`. Verify it is 960 x 540, loops, covers a complete timeline cycle, and stays within a practical repository size.

- [x] **Step 3: Update documentation**

Describe the eye, lower-face, teeth, and tongue phases, explain that interpolation is deterministic and continuous, keep `?demo=1` as the capture entry point, and retain the existing GNM-versus-FLAME learning context in both languages.

### Task 4: Browser acceptance and review preparation

**Files:**
- Review all changed GNM viewer, test, media, and documentation files.

- [x] **Step 1: Run the complete relevant test suite**

Run: `python -m unittest discover -s tests -p 'test_gnm*.py' -v`

Run: `node --test tests/gnm*.test.mjs`

Expected: zero failures.

- [x] **Step 2: Perform rendered browser QA**

Verify desktop 1280 x 720 and mobile 390 x 844, inspect console errors, observe all four phase labels and visible deformation, and confirm normal non-demo controls still respond.

- [x] **Step 3: Review the diff**

Run formatting/whitespace checks, inspect tracked media and provenance, confirm no source NPZ is staged, and classify findings by severity. Fix Critical and Important findings, rerun affected checks, and leave the working tree ready for the user's final commit decision without creating a commit.
