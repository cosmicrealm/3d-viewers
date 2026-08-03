# GNM Head Browser

An interactive Three.js atlas for the complete Google GNM Head v3.0 parameter surface.
It runs the model in the browser without the GNM Python package or XR Blocks runtime.

![GNM Head browser](../../assets/screenshots/gnm-browser.png)

## Run

```bash
python -m http.server 8769 -d viewers/gnm-head/public
```

Open `http://127.0.0.1:8769`. Stable capture URLs:

- `http://127.0.0.1:8769/?mode=anatomy`
- `http://127.0.0.1:8769/?demo=1`

The demo URL runs a deterministic 16-second FLAME-style loop: eyes and gaze,
localized lower face, mouth opening plus teeth identity, tongue extension, and
a smooth neutral reset. `Anatomy` keeps internal components visible, with one
short `Face Regions` segment for lower-face localization.

## Export

The original GNM NPZ is local-only at `models/GNM/gnm_head.npz`. Export the
tracked browser container with:

```bash
python viewers/gnm-head/export_gnm_web.py \
  --model models/GNM/gnm_head.npz \
  --landmarks viewers/gnm-head/data/head_sparse_68.txt \
  --out viewers/gnm-head/public/assets/gnm_head_web.bin \
  --source-commit 050df97c77e6d8d7e9a9bd65ebfc34aec22382ab
```

The exporter verifies the official source size and SHA256, the complete schema,
parameter and component names, the all-zero v3.0 pose correctives, landmark
topology, quantization error, and deterministic output.

## Layout

```text
viewers/gnm-head/
  data/head_sparse_68.txt
  export_gnm_web.py
  THIRD_PARTY_NOTICES.md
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

The tracked browser assets are derived from Apache-2.0 GNM and XR Blocks
sources. The original NPZ remains ignored by Git. Exact provenance and hashes
are recorded in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

For the model equations, asset recovery procedure, control reference, GNM vs.
FLAME comparison, and validation evidence, see
[the detailed browser note](../../docs/gnm-head-browser.md).
