# GNM Feature Demo Design

## Goal

Replace the current GNM preview loop with a deterministic, FLAME-style continuous demo that makes the released model's eye, lower-face, teeth, and tongue controls easy to see, then use that loop for the README animation.

## Interaction and timeline

`?demo=1` remains the only automatic-demo entry point. It starts from neutral and repeats a fixed sequence:

1. coordinated eye motion and left/right winks;
2. lower-face deformation;
3. mouth opening while the teeth basis changes;
4. tongue extension and recovery;
5. a smooth return to neutral.

Every segment uses eased interpolation rather than discrete sampler jumps. The camera keeps a small, slow yaw so depth and internal geometry remain readable. Anatomy mode is the primary view because it distinguishes skin, eyes, teeth/gums, and tongue; a short face-regions segment supplies localization context.

## Architecture

- `demo-timeline.js` owns deterministic targets, easing, phase selection, and the pure timeline result.
- `main.js` evaluates the timeline each animation frame, writes a small fixed
  set of localized expression, teeth identity, and eye-joint values, and
  updates geometry without invoking the random semantic sampler.
- The normal interactive viewer remains unchanged when `?demo=1` is absent.
- `window.__gnmViewerDebug` exposes the current demo phase in addition to the existing model contract, allowing browser acceptance checks.

## Media and documentation

Record one 960 x 540 loop from `?demo=1`, encode it as `assets/animations/gnm-browser-demo.gif`, and keep the established README embedding pattern used by FLAME. Update English and Chinese README text plus both GNM browser notes to describe the four emphasized feature regions and the deterministic capture URL.

## Verification

- Unit-test timeline continuity, finite values, phase coverage, and exact loop reset.
- Run the existing Python and Node GNM suites.
- In the browser, verify the animation loads, each named phase appears, geometry moves continuously, the final state returns to neutral, and the console has no errors.
- Inspect the rendered GIF dimensions, frame count, duration, and representative frames before review.

## Scope

No new controls, renderer dependencies, WebXR, narration, or identity presets are added. The work does not create a commit; commit preparation happens only after implementation and review.
