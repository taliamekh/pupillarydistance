# Local ML development workspace

This directory is isolated from the production Vite application. It will hold
the free, local-first tooling for data preparation, training, evaluation, and
ONNX export described in
[`../docs/REBUILD_PLAN.md`](../docs/REBUILD_PLAN.md).

## Current status

Planning scaffold only. There is no trainer or model artifact yet. Do not add
package scripts that imply otherwise.

## Intended layout

```text
ml/
├── configs/       committed versioned training/evaluation settings
├── data/          ignored raw media, labels, exports, and split manifests
├── runs/          ignored checkpoints, metrics, plots, and candidate models
├── src/           future Python collection/training/evaluation package
├── tests/         data, model, export, and parity tests
└── README.md
```

Only reviewed browser-ready models are promoted to `public/models/`. A promoted
model must have a committed model card, dataset/version provenance, licence,
test results, known limitations, and rollback path.

## Boundaries

- Never import Python training packages into `src/` or the Vite bundle.
- Never commit raw videos, full faces, participant records, Roboflow exports,
  training checkpoints, or unreviewed model files.
- Never upload from a script without an explicit operator command.
- Never require Roboflow, a paid API, or cloud compute to reproduce training.
- Never use a candidate model to produce final measurements before the oracle,
  held-out, browser, privacy, and physical promotion gates pass.
- Never use a person's name as a data identifier.

## Roboflow's optional role

The free Public plan may be used to annotate and version only material approved
for public release. Export each dataset version so local training remains
independent. Final model training and ONNX export happen on the local GPU.

See [`../docs/REBUILD_TESTING.md`](../docs/REBUILD_TESTING.md) for the planned command
interface and procedure for supplied data.
