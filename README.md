# 3D Viewers

Lightweight browser-based viewers for studying 3D vision and digital-human models.

Chinese documentation: [README.zh-CN.md](README.zh-CN.md)

## Purpose

This repository is a study-oriented browser visualization collection. The goal is to make 3D models easier to inspect before using them in fitting, training, rendering, or avatar pipelines. It focuses on model structure, controllable parameters, topology, joints, bindings, and motion rather than production-quality rendering.

Use each viewer in two passes:

1. Global pass: identify the whole object, its coordinate frame, topology, skeleton or binding structure, and the main data files that define it.
2. Local pass: isolate one group of controls at a time, such as shape PCA, expression PCA, joints, fingers, Gaussian opacity, or face bindings.
3. Motion pass: animate pose or timestep controls to understand which parameters change geometry directly and which are only approximate browser previews.
4. Engineering pass: connect what is visible in the browser back to the exported JSON fields and the original model files under `models/`.

## Repository Layout

```text
viewers/
  gnm-head/
  flame/
  parametric-models/
  gaussian-avatars/
```

## Environment

Use Python 3.12.

```bash
cd 3d-viewers
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
```

The browser UI is a static web app. It loads Three.js from a CDN, so the first page load needs network access to the Three.js package.

## GNM Head

### Preview

![GNM Head browser demo](assets/animations/gnm-browser-demo.gif)

The 16-second preview follows the same continuous-control approach as the
FLAME demo. It eases from neutral through eye-region deformation and eye-joint
gaze, localized lower-face motion, mouth opening with teeth identity changes,
and tongue extension, then returns smoothly to neutral without random jumps.

GNM Head is the currently released model in Google's GNM ecosystem. This
module runs its complete v3.0 geometry path in a static browser viewer: 17,821
vertices, 17,662 canonical quads, 253 identity components, 383 expression
components, four-joint LBS, internal eyes/teeth/gums/tongue geometry, 20 face
regions, 68 landmarks, and the released semantic samplers.

### Files

```text
viewers/gnm-head/
  export_gnm_web.py
  data/head_sparse_68.txt
  public/
    assets/gnm_head_web.bin
    assets/gnm_samplers_web.bin
    demo-timeline.js
    index.html
    main.js
    model.js
    semantic-sampler.js
    styles.css
```

### Run

```bash
python -m http.server 8769 -d viewers/gnm-head/public
```

Open `http://127.0.0.1:8769`. Capture URLs:

```text
http://127.0.0.1:8769/?mode=anatomy
http://127.0.0.1:8769/?demo=1
```

`?demo=1` is a deterministic 16-second feature loop. Anatomy materials keep
the eyes, teeth/gums, and tongue readable, while the lower-face phase briefly
switches to `Face Regions` to show where that expression basis acts.

### Controls

- `Sample`: gender × ethnicity identity conditioning, variation, random
  mixing, 20 expression classes, and neutral resets. The page explicitly notes
  the representation limits of the released demographic labels.
- `Identity`: all 253 `head / eyes / teeth` components, expanded on demand.
- `Expression`: all 383 `left eye / right eye / lower face / tongue / pupils`
  components, expanded on demand.
- `Pose`: axis-angle controls for neck, head, and both eyes, plus translation.
- `Inspect`: `Solid / Quad Wire / Anatomy / Face Regions / Skeleton /
  Landmarks`, with six independently visible anatomical components.
- `Demo`: eased eye, lower-face, teeth, and tongue parameter curves with a
  small coordinated eye pose and camera yaw; the loop resets exactly to neutral.

### Model and browser assets

The original model stays local and ignored at `models/GNM/gnm_head.npz`. The
pinned source file was reused from the existing remote OralGS checkout rather
than downloaded again. `gnm_head_web.bin` is a deterministic int8-per-component
export and `gnm_samplers_web.bin` is the pinned XR Blocks asset. Both browser
binaries are tracked; exact commits, hashes, Apache-2.0 attribution, equations,
export commands, validation, and the GNM/FLAME comparison are documented in
[docs/gnm-head-browser.md](docs/gnm-head-browser.md).

### Learning order

1. Read the complete surface in `Solid`, then switch to `Quad Wire` to inspect
   the real canonical quad edges without triangulation diagonals.
2. Use `Anatomy` and the component toggles to isolate skin, both eyes, dental
   geometry, and tongue.
3. Use `Face Regions` before changing the localized expression groups.
4. Compare identity groups in the order head → eyes → teeth, then expression
   groups in the order eye regions → lower face → tongue → pupils.
5. Inspect the four-joint hierarchy in `Skeleton`; GNM v3.0 has no jaw joint.
6. Finish with `Landmarks` and semantic sampling to inspect combined identity,
   expression, and pose behavior.

## FLAME

### Preview

![FLAME Browser demo](assets/animations/flame-browser-demo.gif)

### Files

```text
viewers/flame/
  export_flame_data.py
  public/
    index.html
    main.js
    styles.css
```

### Controls

- `Pose`: `head x/y/z`, `neck x/y/z`, `jaw x/y/z`, `eye L x/y/z`, `eye R x/y/z`, `trans x/y/z`
- `Shape PCA`: 300 identity/shape principal components by default
- `Expression PCA`: 100 expression principal components by default
- `Solid / Wire / Regions`: shaded mesh, topology wireframe, and semantic FLAME regions

### Model Files

Download the FLAME model from the official release site. Login, registration, or approval may be required by the model provider.

Put the files here:

```text
models/FLAME2023/flame2023.pkl
models/FLAME2023/FLAME_masks.pkl
```

If your model files use different names or paths, pass them explicitly with `--model` and `--masks`.

### Export Browser Data

```bash
source .venv/bin/activate
python viewers/flame/export_flame_data.py
```

By default, the script reads:

```text
models/FLAME2023/flame2023.pkl
models/FLAME2023/FLAME_masks.pkl
```

and writes:

```text
viewers/flame/public/flame_data.json
```

Custom paths:

```bash
python viewers/flame/export_flame_data.py \
  --model /path/to/flame2023.pkl \
  --masks /path/to/FLAME_masks.pkl \
  --out viewers/flame/public/flame_data.json
```

### Run

```bash
source .venv/bin/activate
python -m http.server 8765 -d viewers/flame/public
```

Open:

```text
http://127.0.0.1:8765
```

Capture URLs:

```text
http://127.0.0.1:8765/?mode=regions
http://127.0.0.1:8765/?demo=1
```

`?mode=regions` gives a stable semantic-region view for screenshots. `?demo=1` cycles through `Solid`, `Wire`, and `Regions` while animating a few shape, expression, and pose controls.

### Learning Order

1. Start with `Solid` to build a global mental model: FLAME is a head-and-neck mesh with a fixed topology.
2. Switch to `Wire` to see that all edits keep the same triangle connectivity; parameters move vertices but do not create new topology.
3. Switch to `Regions` to identify semantic areas such as face, lips, eye region, ears, neck, scalp, and boundaries.
4. Open `Shape PCA` and adjust only the first 10 sliders to separate identity-level shape changes from motion.
5. Open `Expression PCA` and adjust the first 10 to 20 sliders to inspect local deformation around the mouth, eyes, cheeks, and nasolabial area.
6. Return to `Pose` and isolate `jaw`, `eye L/R`, and `neck`; these are articulated controls, while expression PCA is a learned deformation space.

## Parametric Body, Foot, And Hand Models

This viewer covers SMPL-X-style whole-body models, SUPR whole-body models with articulated toes, and MANO-style hand models. It is intended for understanding parametric mesh models as controllable assets: a template mesh, shape space, pose joints, skinning weights, and optional expression controls.

### Preview

![SMPL-X browser demo](assets/animations/smplx-browser-demo.gif)

![SUPR browser demo](assets/animations/supr-browser-demo.gif)

![MANO browser demo](assets/animations/mano-browser-demo.gif)

### Files

```text
viewers/parametric-models/
  export_parametric_model_data.py
  public/
    index.html
    main.js
    styles.css
    smplx_data.json
    supr_data.json
    mano_data.json
```

The JSON files are browser payloads exported from local model files. Official model files stay under `models/` and are ignored by git.

### Model Files

Download official model files locally as needed. Login, registration, or approval may be required by the model providers.

Recommended local placement:

```text
models/SMPLX/
models/SUPR/
models/MANO/
```

For SUPR, the official download may contain both `models` and `juliamodels` packages. The local `models/SUPR/supr_neutral.npy` file is a Python dict-style model used by the official PyTorch loader. The local `models/SUPR/SUPR_neutral.npz` style file is an NPZ archive intended for Julia-style loading. This repository uses the `.npy` model by default because it keeps the full local basis layout available to the Python exporter.

### Run Demo

```bash
python -m http.server 8768 -d viewers/parametric-models/public
```

Open:

```text
http://127.0.0.1:8768/?data=smplx_data.json
http://127.0.0.1:8768/?data=supr_data.json
http://127.0.0.1:8768/?data=mano_data.json
```

### Export Real Local Payloads

```bash
source .venv/bin/activate
python viewers/parametric-models/export_parametric_model_data.py \
  --kind smplx \
  --model models/SMPLX/SMPLX_NEUTRAL.npz \
  --out viewers/parametric-models/public/smplx_local.json

python viewers/parametric-models/export_parametric_model_data.py \
  --kind mano \
  --model models/MANO/MANO_RIGHT.pkl \
  --out viewers/parametric-models/public/mano_local.json

python viewers/parametric-models/export_parametric_model_data.py \
  --kind supr \
  --model models/SUPR/supr_neutral.npy \
  --out viewers/parametric-models/public/supr_local.json
```

Then open `?data=smplx_local.json`, `?data=supr_local.json`, or `?data=mano_local.json`. Local official exports are ignored by git.

### Controls

- `Solid / Wire / Regions / Joints`: shaded mesh, topology, semantic regions, and skeleton.
- `Pose`: grouped body, finger, or toe articulation sliders.
- `Shape PCA`: identity-level shape variation.
- `Expression PCA`: only shown when the loaded asset has expression dimensions, such as SMPL-X-style payloads.

### Learning Order

1. Start with `Study`: read the mesh and skeleton together. The important first idea is that SMPL-X, SUPR, and MANO are fixed-topology meshes driven by low-dimensional parameters.
2. Switch to `Mesh` and `Wire`: inspect the surface first, then the triangle topology. The mesh does not become more detailed when it moves; the same vertices are deformed.
3. Switch to `Joints`: connect each pose slider to a real joint center and bone chain. For SMPL-X, compare torso, limbs, head, face extras, and hands. For SUPR, additionally inspect the 20 toe articulation joints. For MANO, compare wrist, thumb, index, middle, ring, and pinky chains.
4. Adjust `Pose` one subgroup at a time. Use large but isolated values to learn articulation: shoulder versus elbow, wrist versus fingers, jaw versus head, finger base versus fingertip.
5. Adjust `Shape PCA` after resetting pose. Shape changes identity, proportions, and hand/body thickness; it should be read separately from pose.
6. For SMPL-X and SUPR, adjust `Expression PCA` separately from `jaw` and `head`. Expressions deform the face surface, while jaw/head are articulated pose controls.
7. Use `Regions` as a semantic map. It is not the model's full training logic, but it helps locate which body or hand area a parameter is affecting.

See [docs/parametric-models-browser.md](docs/parametric-models-browser.md) for exact export notes.

## GaussianAvatars

### Preview

![GaussianAvatars browser demo](assets/animations/gaussian-browser-demo.gif)

This browser demo is a simplified learning viewer. It is useful for inspecting FLAME binding, Gaussian attributes, and motion playback, but it is not expected to match the official CUDA/OpenGL GaussianAvatars renderer or GPU rasterization quality. Treat it as a structural and conceptual viewer for understanding the avatar representation, not as a final visual-quality benchmark.

### Files

```text
viewers/gaussian-avatars/
  export_gaussian_avatar_data.py
  public/
    index.html
    main.js
    styles.css
```

### Input And Output

Input:

```text
point_cloud.ply
flame_param.npz
models/FLAME2023/flame2023.pkl
```

The PLY contains the optimized 3D Gaussians: local face-bound position, SH color coefficients, opacity, scale, rotation, and FLAME face binding. The NPZ contains the FLAME motion sequence: expression, head rotation, neck, jaw, eyes, translation, and offsets. The FLAME model is used to reconstruct the face centers, orientations, and scales needed to place the bound Gaussians into avatar space.

Exported browser payload:

```text
viewers/gaussian-avatars/public/gaussian_avatar_data.json
```

The payload keeps the information needed for inspection: FLAME-transformed point positions, preview RGB colors, opacity, scale, binding ids, per-face binding counts, the FLAME surface mesh, precomputed FLAME mesh motion sampled from the official `flame_param.npz` timestep sequence, and motion-summary curves. The browser uses a simple WebGL point-cloud preview over the animated FLAME mesh. It intentionally does not try to reproduce the CUDA Gaussian rasterizer, dynamic covariance projection, or view-dependent SH appearance.

### Export Browser Data

```bash
source .venv/bin/activate
python viewers/gaussian-avatars/export_gaussian_avatar_data.py
```

The default input paths target the demo assets in the local GaussianAvatars checkout:

```text
third_party/GaussianAvatars/media/306/point_cloud.ply
third_party/GaussianAvatars/media/306/flame_param.npz
```

Custom paths:

```bash
python viewers/gaussian-avatars/export_gaussian_avatar_data.py \
  --point-path /path/to/point_cloud.ply \
  --flame-param /path/to/flame_param.npz \
  --flame-model models/FLAME2023/flame2023.pkl \
  --out viewers/gaussian-avatars/public/gaussian_avatar_data.json
```

For debugging only, `--raw-local` skips the FLAME face-binding transform and shows the raw local PLY coordinates. Bound GaussianAvatar models will look like a compact local cloud in that mode.

### Run

```bash
python -m http.server 8767 -d viewers/gaussian-avatars/public
```

Open:

```text
http://127.0.0.1:8767
```

The viewer loads `gaussian_avatar_data.json` once and renders a lightweight WebGL point cloud plus optional FLAME mesh and wireframe. `timestep` and `Play` advance the same FLAME parameter sequence used by the official local viewer. The mesh is animated from precomputed FLAME vertices, and the Gaussian point layer is repositioned from local face-bound coordinates so RGB, Binding, Opacity, and Scale views stay aligned with the moving FLAME base.

### Controls

- `RGB`: preview color exported from the GaussianAvatar PLY.
- `Binding`: color each Gaussian by the FLAME face it is bound to.
- `Opacity`: heatmap by activated opacity.
- `Scale`: heatmap by average Gaussian scale.
- `Appearance / Structure / Motion`: switch between a basic appearance view, a binding/topology view, and a motion-preview view.
- `splats / FLAME mesh / wire`: independently show the Gaussian point layer, the FLAME surface, and triangle topology.
- `splat size`: screen-space point size for the browser preview.
- `mesh opacity`: opacity of the FLAME surface fill below the points.
- `Reset view`: restore the default `Appearance` view.
- `timestep`: inspect a frame in the exported FLAME parameter sequence.
- `Play`: advance the motion preview continuously.
- `metric`: switch the motion curve between expression, jaw, eyes, neck, head rotation, and translation.

### Learning Order

1. Start with `Appearance` + `RGB`: build a global view of the avatar as an optimized Gaussian cloud placed around a FLAME-driven head.
2. Turn `FLAME mesh` and `wire` on and off. The mesh is the controllable base surface; the Gaussians are the appearance layer around it.
3. Switch to `Binding`: understand that each Gaussian is attached to a FLAME face, so motion comes from the driven FLAME surface rather than from independent free-floating points.
4. Switch to `Opacity`: identify which Gaussians are likely to dominate visibility. High-opacity points usually contribute more to the final appearance.
5. Switch to `Scale`: inspect where larger Gaussians are concentrated. This is a structure view, not a photorealistic splat renderer.
6. Click `Play` or drag `timestep`: connect `flame_param.npz` to the visible motion preview. The animated mesh shows how expression, jaw, eyes, neck, head rotation, and translation drive the FLAME base; the Gaussian points show the learned appearance layer around that base.
7. Compare browser output with official GPU rendering cautiously. This viewer is only a lightweight browser study tool.
