# Research notes for the v2 redesign

**Status:** evidence behind `REBUILD_PLAN.md`

**Reviewed:** 2026-08-03

This is a decision record, not a claim that a paper automatically solves this
project. Each method still has to pass the project's own footage and physical
validation.

## Findings and consequences

| Evidence | What it means for PD Measure |
|---|---|
| Google's web Face Landmarker returns 478 landmarks and video calls can block the UI thread. It applies smoothing when configured for one face. | Keep it as a one-face ROI/coarse-pose candidate, run it in a worker, and independently validate final eye centres. |
| EllSeg trains a network to represent the complete pupil/iris ellipse and reported better centre detection under eyelid occlusion than visible-part segmentation. | Replace full-visible-circle iris fitting with a dedicated amodal iris model plus visible evidence. |
| CondSeg separates the full ellipse from the eye-opening/visible region. | Predict full iris shape and eyelid openness separately so narrow eyes and blinks have explicit states. |
| FairFace provides more than 100,000 diverse full-face images and identifies its dataset licence as CC BY 4.0, but its labels are demographic attributes rather than iris or PD truth. | Evaluate face/ROI robustness and subgroup failure rates; do not train the app to classify user demographics or score iris accuracy from these labels. |
| LaPa provides more than 22,000 varied faces with face parsing and 106 landmarks, but its publication does not by itself establish every reuse/redistribution right needed by this project. | Treat it as a candidate face-context source only after a dataset-specific licence audit; general eye landmarks are not full iris labels. |
| TEyeD and OpenEDS contain extensive pupil/iris/eyelid information from head-mounted eye cameras, often infrared or controlled illumination. | Use permitted data for anatomy pretraining and method comparison, but keep ordinary RGB phone/webcam evaluation separate because the capture domain differs. |
| Microsoft's FaceSynthetics demonstrates useful diverse synthetic faces with dense labels, but the published dataset is limited to non-commercial research. | Synthetic full-face data is valuable evidence, but this particular dataset cannot be a dependency if the project is to remain reusable without a non-commercial restriction. |
| Occluded-circle research explicitly models missing circle pixels rather than treating every missing edge as noise. | Build a new occlusion-aware verifier; do not restore unconstrained partial ellipse fitting or largest-edge selection. |
| A physical circle projects as a conic/ellipse, and monocular pose from a circle depends on calibrated perspective geometry. | Treat tilt, camera intrinsics, and coin/eye depth as real error sources; an attractive outline alone is insufficient. |
| In the pinhole camera model, image scale depends on depth (`x/z`, `y/z`). | A coin held even a few millimetres away from the eye plane can consume the entire accuracy budget. Run the oracle depth/re-grip experiment first. |
| The One Euro filter adapts smoothing to motion to reduce stationary jitter without as much movement lag. | Use adaptive smoothing for display only; never use filtered coordinates as measurement truth. |
| ONNX Runtime Web supports local inference with WebAssembly and optional WebGPU. WebAssembly supports the broadest operator set; workers keep the interface responsive. | Export small static-shape models, define WASM as correctness baseline, and treat WebGPU as optional acceleration. |
| PyTorch's current exporter can verify ONNX export. Current Windows installation guidance documents Python 3.9–3.12 support. | Use a pinned Python 3.12 environment, export with verification, and do not depend on the installed Python 3.14. |
| CVAT Community is free, self-hosted, MIT-licensed, and supports image/video annotation; CVAT supports ellipse annotation. | Prefer local CVAT for private eye/face data and exact ellipses/masks. Convert and validate exports in project-owned tooling. |
| Roboflow Public makes datasets/models public, supports occluded keypoint states, and permits dataset export, but downloaded datasets are compressed and manual model-weight download is a paid feature. | Roboflow is optional for sanitized public coin annotation only. It is not the canonical original-resolution store, trainer, or deployment route. |
| Roboflow Universe requires users to follow the licence listed for each downloaded dataset. | Audit each source before use and do not republish a face dataset into a public workspace unless its licence explicitly permits that action. |
| The W3C browser depth-stream extension is a discontinued draft. | Do not design the web product as if Chrome/Safari can access TrueDepth or generic depth frames. |
| ARKit exposes left and right eye transforms relative to the face anchor. | A native iOS proof of concept is technically meaningful, but its PD accuracy still needs physical validation. |
| ARCore Augmented Faces documents a metric centre pose and 468-point mesh, but only forehead/nose region poses rather than explicit eyeball transforms. | Treat Android metric PD as research, not parity with ARKit or a promised calibration-free path. |
| The Royal Canadian Mint lists the toonie as 28 mm, loonie as 26.5 mm, and Canadian quarter as 23.88 mm. The U.S. Mint lists the U.S. quarter as 24.26 mm and nickel as 21.21 mm. | Phase 1 accepts only these five source-verified references and records the source beside every dimension. The toonie is recommended for its larger pixel diameter. |
| CVAT documents manual ellipse annotation and Datumaro polygon/point import and export. | The project stores its own exact ellipse parameters and converts them to documented 48-point polygons plus visible-rim points for CVAT/Datumaro interchange. It does not guess an undocumented ellipse serialization. |

## Primary and official sources

- [Google Face Landmarker for Web](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker/web_js)
- [Real-time Facial Surface Geometry from Monocular Video on Mobile GPUs](https://arxiv.org/abs/1907.06724)
- [Attention Mesh: High-fidelity Face Mesh Prediction in Real-time](https://arxiv.org/abs/2006.10962)
- [EllSeg: An Ellipse Segmentation Framework for Robust Gaze Tracking](https://arxiv.org/abs/2007.09600)
- [CondSeg: Ellipse Estimation of Pupil and Iris via Conditioned Segmentation](https://arxiv.org/abs/2408.17231)
- [RITnet: Real-time Semantic Segmentation of the Eye](https://arxiv.org/abs/1910.00694)
- [FairFace dataset and CC BY 4.0 licence statement](https://github.com/joojs/fairface)
- [LaPa face parsing and 106-landmark dataset paper](https://doi.org/10.1609/aaai.v34i07.6832)
- [TEyeD eye dataset paper](https://arxiv.org/abs/2102.02115)
- [OpenEDS eye dataset paper](https://arxiv.org/abs/1905.03702)
- [Microsoft FaceSynthetics project and non-commercial dataset terms](https://microsoft.github.io/FaceSynthetics/)
- [Real-time accurate circle fitting with occlusions](https://doi.org/10.1016/j.patcog.2007.08.011)
- [Occlusion-resistant circle detection using inscribed triangles](https://doi.org/10.1016/j.patcog.2020.107538)
- [OpenCV camera calibration and pinhole model](https://docs.opencv.org/4.13.0/d9/d0c/group__calib3d.html)
- [Another way of looking at monocular circle pose estimation](https://doi.org/10.1109/ICIP.2008.4711891)
- [One Euro Filter paper](https://doi.org/10.1145/2207676.2208639)
- [ONNX Runtime Web overview](https://onnxruntime.ai/docs/tutorials/web/)
- [ONNX Runtime Web environment and worker options](https://onnxruntime.ai/docs/tutorials/web/env-flags-and-session-options.html)
- [PyTorch ONNX exporter](https://docs.pytorch.org/docs/stable/onnx.html)
- [PyTorch Windows installation requirements](https://docs.pytorch.org/get-started/locally/)
- [CVAT Community repository and licence](https://github.com/cvat-ai/cvat)
- [CVAT ellipse annotation](https://docs.cvat.ai/docs/annotation/manual-annotation/shapes/annotation-with-ellipses/)
- [Roboflow Public plan](https://docs.roboflow.com/billing/plans)
- [Roboflow keypoint visibility and occlusion](https://docs.roboflow.com/annotate/annotate-keypoints)
- [Roboflow dataset download and compression note](https://docs.roboflow.com/datasets/download-a-dataset)
- [Roboflow Universe dataset licence requirement](https://docs.roboflow.com/universe/download-a-universe-dataset)
- [Roboflow model-weight download limitation](https://docs.roboflow.com/deploy/download-roboflow-model-weights)
- [W3C discontinued Media Capture Depth Stream Extensions](https://www.w3.org/TR/mediacapture-depth/)
- [Apple ARKit face tracking configuration](https://developer.apple.com/documentation/arkit/arfacetrackingconfiguration/)
- [Apple ARKit left eye transform](https://developer.apple.com/documentation/arkit/arfaceanchor/lefteyetransform)
- [Google ARCore Augmented Faces](https://developers.google.com/ar/develop/augmented-faces)
- [Google ARCore AugmentedFace API](https://developers.google.com/ar/reference/java/com/google/ar/core/AugmentedFace)
- [Royal Canadian Mint: 2-dollar coin](https://www.mint.ca/en/discover/canadian-circulation/2-dollars)
- [Royal Canadian Mint: 1-dollar coin](https://www.mint.ca/en-us/discover/canadian-circulation/1-dollar)
- [Royal Canadian Mint: 25-cent coin](https://www.mint.ca/en/discover/canadian-circulation/25-cents)
- [U.S. Mint: quarter](https://www.usmint.gov/learn/coins-and-medals/circulating-coins/quarter)
- [U.S. Mint: nickel](https://www.usmint.gov/learn/coins-and-medals/circulating-coins/nickel)
- [CVAT Datumaro format](https://docs.cvat.ai/docs/dataset_management/formats/format-datumaro/)

## Approaches deliberately not selected as the v2 design

- **YOLO-style box detection alone:** a box can locate a coin but is not a
  subpixel outer-diameter measurement.
- **One-frame direct PD regression:** difficult to audit, easy to learn dataset
  bias, and has no independent physical scale check.
- **Treating full-face landmarks as iris/PD truth:** useful for crop placement,
  but most face datasets do not label the complete iris or physical PD.
- **Old detector plus ML proposal:** preserves the failed measurement and state
  assumptions that triggered the rebuild.
- **Cloud inference:** unnecessary cost/privacy dependency when the intended
  models are small and ONNX can run locally.
- **Generic Segment Anything in production:** too large and unconstrained for a
  small real-time browser measurement. Annotation assistance may be evaluated
  locally, but it is not the runtime architecture.
- **Web access to phone depth:** no supported cross-browser depth-stream basis.
- **Smoothing as a fix for accuracy:** makes an outline calmer but cannot remove
  scale bias, wrong edges, or depth mismatch.

## Open research questions resolved by experiments

1. Whether coin-to-iris scale is physically repeatable enough across natural
   grips and camera distances.
2. Whether separate eye and coin models can meet the error budget at acceptable
   WASM speed on older phones.
3. Whether an occlusion-aware dense ellipse target outperforms ordered rim
   keypoints for the project's real coins.
4. Whether pretrained encoders improve held-out people/devices enough to justify
   their provenance and model-size cost.
5. Whether native Android face geometry is stable enough for metric PD without
   a reference.
