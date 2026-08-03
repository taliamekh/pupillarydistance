# Planned ML source package

Future local Python modules will cover:

- environment/doctor checks;
- owned synthetic coin and occlusion generation;
- dataset schema and split validation;
- model definition and local GPU training;
- oracle-label and physical-truth evaluation;
- ONNX export and parity checks;
- model-card generation.

The package must remain reproducible without Roboflow or cloud compute. No
training module may be imported by the production TypeScript application.
