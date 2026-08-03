# Reviewed browser model artifacts

This directory is reserved for promoted, browser-ready models. It intentionally
contains no model yet.

Every added model requires:

- a model card and licence/provenance record;
- a stable versioned filename;
- dataset and training-config identifiers;
- Python-to-ONNX parity evidence;
- browser performance results;
- oracle-label and physical validation evidence;
- a documented removal/rollback path that never invokes legacy calibration.

Training checkpoints and unreviewed candidate files stay under ignored
`ml/runs/`, never here.
