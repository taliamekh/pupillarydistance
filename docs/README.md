# Documentation map

Start with the status column; it prevents historical plans from being mistaken
for current implementation.

| Document | Status | Purpose |
|---|---|---|
| [`CURRENT_PLAN.md`](CURRENT_PLAN.md) | **Canonical now** | Short statement of the clean v2 rebuild, boundaries, and next steps. |
| [`PHASE_0_REPORT.md`](PHASE_0_REPORT.md) | **Completed phase evidence** | What the v2 safety foundation built, tested, and deliberately excluded. |
| [`PHASE_1_TOOLING_REPORT.md`](PHASE_1_TOOLING_REPORT.md) | **Current checkpoint** | What the local oracle tools do and why Phase 1 still needs real evidence. |
| [`PHASE_1_CAPTURE_GUIDE.md`](PHASE_1_CAPTURE_GUIDE.md) | **Owner action guide** | Plain-language recording, annotation, privacy, and report instructions. |
| [`REBUILD_PLAN.md`](REBUILD_PLAN.md) | **Approved build in progress** | Complete redesign, model choices, data route, phases, owner needs, and risks. |
| [`REBUILD_TESTING.md`](REBUILD_TESTING.md) | **Current release contract** | Oracle, data, model, replay, browser, privacy, and physical promotion gates. |
| [`RESEARCH_NOTES.md`](RESEARCH_NOTES.md) | **Current evidence** | Primary/official research and the design consequences drawn from it. |
| [`ML_CALIBRATION_PLAN.md`](ML_CALIBRATION_PLAN.md) | **Superseded** | Earlier hybrid plan retained to show why “ML plus old detector” was abandoned. |
| [`ML_TESTING.md`](ML_TESTING.md) | **Superseded** | Earlier baseline-comparison contract; never use for v2 promotion. |
| [`CALIBRATION_DECISIONS.md`](CALIBRATION_DECISIONS.md) | **Durable decision history** | Methods tried, failures, reasons, regression requirements, and the ML pivot. |
| [`DEBUGLOG.md`](DEBUGLOG.md) | **Field evidence log** | What happened in real tests, what changed, and what did or did not help. |
| [`TESTING.md`](TESTING.md) | **Legacy developer tests** | Historical runbook retained for detector regression evidence; the legacy UI is no longer the production entry point. |
| [`../VALIDATION.md`](../VALIDATION.md) | **Physical validation** | Repeatability, ground truth, error budget, and accuracy evidence. |
| [`SPEC.md`](SPEC.md) | **Historical specification** | Original product/build plan; use for geometry only when it does not conflict with current documents. |

Repository-wide operating instructions live in [`../AGENTS.md`](../AGENTS.md).

## Updating the map

When direction changes:

1. update `CURRENT_PLAN.md` first;
2. record the evidence and decision in `CALIBRATION_DECISIONS.md` or
   `DEBUGLOG.md`;
3. update the detailed implementation/test/research plan;
4. mark superseded material historical instead of deleting why it failed;
5. update `AGENTS.md` if the operating rules or precedence changed.
