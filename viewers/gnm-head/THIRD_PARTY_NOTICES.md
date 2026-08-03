# Third-party notices

This module is distributed under the repository's Apache License 2.0.

## Google GNM

- Source: <https://github.com/google/GNM>
- Pinned source commit: `050df97c77e6d8d7e9a9bd65ebfc34aec22382ab`
- License: Apache License 2.0
- Original model: `gnm/shape/data/versions/v3_0/gnm_head.npz`
- Original model SHA256: `37fd7fc3e61cf4d50d513dd13cb963898c604065b6055a1adc0b354fd71030df`

`data/head_sparse_68.txt` and the tracked `gnm_head_web.bin` are derived from
this pinned GNM release. Google GNM is copyright Google LLC.

## XR Blocks GNM web implementation and assets

- Runtime source: <https://github.com/google/xrblocks/tree/main/demos/gnm>
- Asset source: <https://github.com/xrblocks/assets-gnm>
- Pinned asset commit: `8480138a42ae746a2f7c9808a51ef23af7648653`
- License: Apache License 2.0
- `gnm_samplers_web.bin` SHA256: `827fc7850022cbc62d4401c6f6782b876c4dfa48f2a6f446d9644b0ba2b8122b`

The GNMW container layout, per-component int8 quantization, dependency-free
model evaluation, and semantic decoder logic were adapted from XR Blocks. The
XR Blocks runtime itself is not bundled or required.
