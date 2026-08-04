# Phase 1 oracle tooling checkpoint

**Status:** tooling complete; Phase 1 evidence pending

**Updated:** 2026-08-03

## Outcome

The project can now privately record, manually mark, validate, replay, and
evaluate the first oracle study. This is a tooling checkpoint, not completion
of Phase 1 and not proof that PD measurement is accurate.

The normal v2 shell links to two local browser tools:

- `#oracle-capture` records separate eight-second grips with an obvious
  top-right countdown and exports a versioned session manifest.
- `#oracle-annotate` replays a local clip and records complete coin and iris
  ellipses, visible coin-rim evidence, occlusion, blink, eyelid, reflection,
  tilt, and image-quality labels.

The command-line evaluator checks that the study contains three grips, five
independent usable frames per grip, camera distance, coin depth placement,
trusted distance-PD ground truth, and independent review evidence. Blink frames
are retained for audit but excluded from PD calculations.

## Why this route was chosen

Manual labels remove automatic detector quality from the first experiment. If
careful labels still cannot produce repeatable physical measurements, an AI
model cannot repair missing scale, perspective, depth placement, or ground
truth. This prevents spending time training a model around a broken protocol.

The geometry applies eye-plane depth correction, near-to-distance convergence
correction, separate-grip repeatability, and sensitivity tests for a 5 mm coin
depth mistake and a 20 mm camera-distance mistake. It reports failures instead
of widening acceptance margins.

Supported coin dimensions come from the Royal Canadian Mint and U.S. Mint and
are stored with source URLs and review dates in code. Only five explicitly
verified Canadian/U.S. references are accepted.

## Privacy and data boundaries

- Camera recording begins only after explicit face-video consent.
- Video and frame images stay local and are never automatically uploaded.
- Device IDs, names, and contact details are not recorded.
- Generated participant IDs are pseudonymous.
- Local media, annotations, and reports remain ignored by Git.
- CVAT/Datumaro conversion uses polygons and points so the stored format is
  documented and auditable.

## Verification completed

- Synthetic oracle data exercises three grips, 15 primary frames, and three
  second reviews end to end.
- Focused v2 tests cover contracts, geometry, evaluator gates, conversions,
  supported references, legacy isolation, providers, state, and coordinates.
- Chrome inspection confirmed the consent failure message, capture form,
  annotation form, narrow-screen layout, and an empty browser error log.
- No camera permission was accepted during automated UI inspection, so no user
  face was recorded without an intentional human action.

## Remaining Phase 1 gate

Run the real capture in [`PHASE_1_CAPTURE_GUIDE.md`](PHASE_1_CAPTURE_GUIDE.md).
The project must remain in Phase 1 until a real report is reviewed. Model
training does not begin merely because the synthetic example passes.
