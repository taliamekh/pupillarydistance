# Phase 0 completion report: v2 safety foundation

**Status:** complete

**Completed:** 2026-08-03

**Next phase:** Phase 1 — capture, replay, manual annotation, and oracle
feasibility

## Plain-language outcome

The old calibration looked like a working product even though real camera
testing showed that its measurements were not trustworthy. Phase 0 removes
that risk. The normal website now opens an honest v2 status screen and cannot
reach the old coin or iris detectors.

This phase built the frame and safety rules that later computer-vision models
will have to follow. Think of it as installing labelled, tested electrical
sockets before choosing appliances. A browser camera, a recorded test video,
an iPhone bridge, and a future Android bridge can have different internals, but
they must supply the same truthful information to the measurement system.

Phase 0 does **not** calculate PD, start the camera, train a model, or prove
accuracy. Showing a number now would repeat the central mistake this rebuild is
intended to correct.

## What was built

### 1. A separate production entry point

`src/main.ts` imports only the v2 shell. The legacy orchestrator, coin detector,
iris fitter, and result screen remain in the repository for historical tests,
but the normal website cannot call them.

The v2 shell states clearly that measurement is paused until the manual oracle
study proves the physical filming method. It checks only whether basic browser
features exist and explicitly says that feature detection is not accuracy.

### 2. Shared device and frame contracts

`src/v2/shared/contracts.ts` defines one versioned `FramePacket` for:

- original camera dimensions and pixels;
- strictly identified and timestamped frames;
- actual camera track settings;
- crop, rotation, and display-mirroring evidence;
- observed device capabilities;
- provider, model, runtime, and uncertainty provenance.

These contracts make later device support additive. A new sensor adapter must
translate its data into the shared format instead of adding phone-specific
conditions to the PD mathematics.

### 3. Central camera/display coordinate transforms

`src/v2/shared/coordinates.ts` provides one reversible mapping between original
camera pixels and the cropped, rotated, resized, or mirrored display. The
turquoise overlay can therefore be mirrored for the user while measurement
evidence remains in untouched camera coordinates.

This prevents a common class of bugs where the outline looks correct but the
software measures a different location.

### 4. Capability-based provider selection

The provider policy selects combinations from observed features such as RGB
camera access, WebAssembly, WebGPU, workers, or a future native bridge. It has
no device-name or user-agent input.

WebGPU can be preferred for speed only when its complete provider combination
has the required validation. Prototype evidence cannot be presented as release
validation, and the presence of a sensor never creates an accuracy claim.

### 5. Explicit workflow and reason codes

The v2 state machine defines legal steps such as capability checking, awaiting
the oracle decision, alignment, evidence collection, calculation, completion,
failure, and cancellation. Every transition carries a machine-readable reason
with a user-facing explanation. Impossible jumps throw an error instead of
silently advancing.

The Phase 0 website intentionally stops at `awaiting-oracle`.

### 6. Safe worker timing boundary

Future model inference will run away from the visible interface so it does not
freeze the screen. The worker protocol records frame ID, timestamp, request,
and camera generation. If an older frame finishes after a newer one—or after
the camera restarts—its answer is rejected.

This prevents a late coin or eye outline from being attached to the wrong
camera image.

## Automated evidence

Phase 0 adds 20 focused tests covering:

- browser capability truth without device-name detection;
- no invented ARKit, ARCore, or depth support in a phone browser;
- camera/display transform round trips under crop, rotation, mirroring, and
  resizing;
- rejection of invalid crops;
- capability-based WASM and WebGPU provider selection;
- refusal to treat prototype paths as release paths;
- rejection of stale, duplicate, and pre-restart worker results;
- legal workflow transitions and rejected impossible transitions;
- an import boundary that keeps all v2 relative imports inside `src/v2/`;
- a production entry point that imports only the v2 shell;
- removal of legacy model origins and unvalidated accuracy claims from the
  production page;
- absence of user-agent and device-name branching in v2 production code.

Chrome was also checked directly at normal and very narrow widths. The page
reached `awaiting-oracle`, produced no console errors, and had no horizontal
overflow after the responsive-width correction.

## Phase exit decision

The Phase 0 exit condition is satisfied:

- the new production shell runs;
- it cannot import the old calibration or iris detectors;
- the old methods remain available only as source history and developer test
  evidence;
- the normal UI cannot present a failed legacy calibration as trustworthy;
- future devices have explicit provider and evidence contracts;
- the full repository verification passes.

## What moves next

Phase 1 will build local capture/replay and annotation conversion tools. The
first real recordings will be labelled by hand so the oracle calculation can
answer a crucial question: **if detection were perfect, could this filming
protocol measure PD accurately enough?**

No eye or coin model will be trained until that report passes, or until the
capture protocol and accuracy claim are deliberately revised.
