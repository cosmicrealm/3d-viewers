# GNM Head Browser Viewer

## Scope

[Google GNM](https://github.com/google/GNM) is an open ecosystem that currently
starts with **GNM Head**. This viewer therefore implements the released head
model, not an inferred or incomplete full-body GNM. The model boundary follows
the [official shape documentation](https://github.com/google/GNM/blob/main/gnm/shape/README.md)
and the [technical report](https://arxiv.org/abs/2607.23687).

The browser keeps the repository's static Three.js architecture while executing
the complete GNM Head v3.0 geometry path:

- 17,821 vertices, 17,662 quads, and 35,324 rendered triangles;
- 253 identity components: head 170, eyes 3, teeth 80;
- 383 expression components: left eye 100, right eye 100, lower face 150,
  tongue 32, pupils 1;
- four joints: neck, head, left eye, and right eye;
- skin, both eyes, upper/lower teeth and gums, and tongue components;
- 20 official facial regions and 68 barycentric landmarks.

This is a geometry and model-structure viewer. It intentionally does not include
WebXR, textures, fitting, training, OBJ export, or preset persistence.

## Forward model

Let `β ∈ R^253` be identity coefficients and `ψ ∈ R^383` expression
coefficients. The bind-pose vertices are

```text
V_bind(β, ψ) = V_template + Σ_i β_i S_i + Σ_k ψ_k E_k.
```

GNM also makes joint positions identity-dependent:

```text
J_bind(β) = J_template + Σ_i β_i J_i.
```

Each joint receives an axis-angle rotation converted with Rodrigues' formula.
World rotations and joint centers are accumulated along the
`neck → head → left/right eye` hierarchy. A vertex is finally skinned as

```text
v_world = Σ_j w_j [R_world,j v_bind + J_world,j − R_world,j J_bind,j].
```

GNM v3.0 ships a pose-corrective regressor whose values are all zero. The
exporter verifies that condition and fails closed if it changes; the browser is
therefore not dropping a non-zero deformation term.

## Browser quantization

The two large vertex bases are quantized row by row. For basis component `B_i`:

```text
s_i = max(abs(B_i)) / 127
q_i = round(B_i / s_i)
B_i ≈ s_i q_i,  q_i ∈ int8.
```

Template vertices, identity-dependent joint bases, skinning weights, landmark
weights, and transforms stay in float32. The pinned export reports a maximum
sampled vertex error of `0.253145 mm` and mean error of `0.028881 mm`, below
the `0.30 mm` / `0.05 mm` contracts.

## Assets and provenance

| Asset | Policy | Bytes | SHA256 |
| --- | --- | ---: | --- |
| `models/GNM/gnm_head.npz` | local-only, ignored | 53,305,389 | `37fd7fc3e61cf4d50d513dd13cb963898c604065b6055a1adc0b354fd71030df` |
| `public/assets/gnm_head_web.bin` | tracked deterministic export | 34,938,752 | `653c8490a8e89141323a3044d8d8353b9510dd72008c5d9eeadf8cd595d044f0` |
| `public/assets/gnm_samplers_web.bin` | tracked pinned XR asset | 2,731,824 | `827fc7850022cbc62d4401c6f6782b876c4dfa48f2a6f446d9644b0ba2b8122b` |

The GNM source commit is
`050df97c77e6d8d7e9a9bd65ebfc34aec22382ab`. The semantic sampler is pinned
to [`xrblocks/assets-gnm`](https://github.com/xrblocks/assets-gnm) commit
`8480138a42ae746a2f7c9808a51ef23af7648653`. Both upstreams use Apache 2.0;
see the module's `THIRD_PARTY_NOTICES.md`.

The original model was reused from the existing OralGS checkout, not downloaded
again:

```text
/vepfs-d-data/q-xbyd/cv/users/zhangjinyang/code/local/OralGS/
  data/raw/source_archives/gnm_head-050df97.npz
```

Before copying from that machine, verify both values:

```bash
ssh huoshan_32 \
  "stat -c '%s' /vepfs-d-data/q-xbyd/cv/users/zhangjinyang/code/local/OralGS/data/raw/source_archives/gnm_head-050df97.npz"

ssh huoshan_32 \
  "sha256sum /vepfs-d-data/q-xbyd/cv/users/zhangjinyang/code/local/OralGS/data/raw/source_archives/gnm_head-050df97.npz"
```

Only if both values match, copy it to the ignored local model directory.

## Export

```bash
python viewers/gnm-head/export_gnm_web.py \
  --model models/GNM/gnm_head.npz \
  --landmarks viewers/gnm-head/data/head_sparse_68.txt \
  --out viewers/gnm-head/public/assets/gnm_head_web.bin \
  --source-commit 050df97c77e6d8d7e9a9bd65ebfc34aec22382ab
```

The CLI verifies source hash and size, version/variant schema, topology, name
groups, component list, all-zero pose correctives, landmark bounds,
quantization error, and deterministic byte layout. A GNMW file begins with its
magic/version, followed by a sorted JSON header and aligned typed-array
sections. The header records source provenance, dimensions, names, bounding
box, and quantization measurements.

## Run and capture

```bash
python -m http.server 8769 -d viewers/gnm-head/public
```

- Main viewer: `http://127.0.0.1:8769/`
- Stable anatomy capture: `http://127.0.0.1:8769/?mode=anatomy`
- Continuous feature demo: `http://127.0.0.1:8769/?demo=1`

The page exposes read-only `window.__gnmViewerDebug` with load state, vertex,
triangle, quad, joint, and landmark counts, current mode, source commit, and
current mesh bounds. During `?demo=1` it also reports `demo`, `demoPhase`, and
normalized `demoProgress` for browser acceptance checks.

### Continuous feature loop

The 16-second loop mirrors the FLAME viewer's direct parameter animation but
uses GNM's localized groups and internal anatomy:

1. `eyes`: the first two left/right eye-region components blend with both eye
   joint yaw controls and the pupil component;
2. `lower-face`: the leading lower-face components ease through a localized
   deformation while `Face Regions` makes their scope explicit;
3. `teeth`: a mouth-opening lower-face combination exposes both tooth rows as
   two teeth identity components change continuously;
4. `tongue`: the mouth stays open while `tongue_mean` and `tongue_000` move the
   tongue forward, followed by an exact neutral reset.

`demo-timeline.js` contains the dependency-free phase and parameter mapping.
Its sine-squared envelopes are zero at every phase boundary, so geometry does
not jump when the inspection material changes. The loop is deterministic and
contains no sampler calls.

## Controls

- `Sample`: conditional identity sampling by released gender × ethnicity
  labels, variation, random mixing, 20 expression classes, and neutral resets.
- `Identity`: real `head / eyes / teeth` components. Ten sliders per group are
  created initially; the remaining dimensions expand on demand.
- `Expression`: real `left_eye_region / right_eye_region / lower_face_region /
  tongue / pupils` components with the same lazy expansion.
- `Pose`: axis-angle controls for all four joints and XYZ translation.
- `Inspect`: `Solid / Quad Wire / Anatomy / Face Regions / Skeleton /
  Landmarks`, plus independent component visibility.
- `Demo`: deterministic continuous eye, lower-face, teeth, and tongue curves,
  with a small camera yaw to expose depth.

The identity sampler reproduces the labels of the released model: two binary
gender labels and four broad ethnicity groups. They are conditioning variables
of that training distribution, not an exhaustive or normative representation
of human identity; the viewer states this limitation in the UI.

`Quad Wire` is built from the actual quad array. It deliberately does not draw
the diagonals introduced by the derived triangle render topology.

## GNM versus FLAME in this repository

| Property | GNM Head v3.0 | FLAME viewer |
| --- | --- | --- |
| Geometry | complete head plus eyes, teeth/gums, tongue | outer head/neck surface |
| Vertices | 17,821 | 5,023 in FLAME 2023 |
| Canonical topology | 17,662 quads; 35,324 derived triangles | triangle mesh |
| Identity / expression | 253 / 383 | exported 300 / 100 |
| Joints | neck, head, left eye, right eye | neck, head, jaw, both eyes |
| Jaw motion | learned lower-face expression space; no jaw joint | explicit jaw joint |
| Semantic sampler | released identity/expression decoders | none in this repository |
| Landmarks | official 68-point barycentric definition | not exposed by the current viewer |
| Browser payload | tracked int8 GNMW | local generated JSON |
| Model license | Apache 2.0 | FLAME provider terms |

GNM is the stronger module for studying dense internal facial anatomy and the
released semantic parameter distribution. FLAME remains useful for learning a
smaller, widely used face model with an explicit jaw joint and for connecting
to existing avatar pipelines.

## Recommended learning order

1. Start in `Solid` and identify the head/neck extent and fixed topology.
2. Switch to `Quad Wire`; confirm that deformations move vertices without
   changing canonical quad connectivity.
3. Use `Anatomy`, lower skin opacity, and toggle eyes, dental components, and
   tongue independently.
4. Use `Face Regions` to relate localized expression bases to the 20 released
   regions.
5. Change one early identity group at a time: head, then eyes, then teeth.
6. Change one expression group at a time and compare lower-face motion with
   tongue and pupil controls.
7. Inspect `Skeleton`, rotate head and eyes independently, and note the absence
   of a jaw joint.
8. Finish with `Landmarks` and semantic sampling to see that the anchors and
   internal anatomy remain attached under combined identity, expression, and
   pose changes.

## Verification

```bash
python tests/test_gnm_web_export.py
python tests/test_gnm_viewer_contract.py
node --test tests/gnm_demo_timeline.test.mjs tests/gnm_model.test.mjs tests/gnm_real_asset.test.mjs
```

The real-asset test compares neutral, identity-only, expression-only, and
combined pose cases against reference points generated by the pinned official
`gnm.shape.gnm_pytorch` CPU implementation. Browser QA additionally covers all
six modes, component toggles, semantic sampling, pose/reset, demo mode, the
mobile breakpoint, loading state, and console errors.
