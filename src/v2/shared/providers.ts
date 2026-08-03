import type {
  CapabilityKey,
  DeviceCapabilityProfile,
  FramePacket,
  MetricEvidence,
  ObservationEnvelope,
  RuntimeEnvironment,
} from "./contracts";

export type ProviderKind = "capture" | "inference" | "metric-evidence";

export interface ProviderDescriptor {
  readonly id: string;
  readonly version: string;
  readonly kind: ProviderKind;
  readonly environments: readonly RuntimeEnvironment[];
  readonly requires: readonly CapabilityKey[];
}

export interface CaptureProvider<TPixels = unknown> {
  readonly descriptor: ProviderDescriptor;
  probe(profile: DeviceCapabilityProfile): Promise<boolean>;
  start(onFrame: (frame: FramePacket<TPixels>) => void): Promise<void>;
  stop(): Promise<void>;
}

export interface InferenceProvider<TObservation = unknown> {
  readonly descriptor: ProviderDescriptor;
  load(): Promise<void>;
  infer(frame: FramePacket): Promise<ObservationEnvelope<TObservation>>;
  dispose(): Promise<void>;
}

export interface MetricEvidenceProvider<TInput = unknown> {
  readonly descriptor: ProviderDescriptor;
  evaluate(input: TInput): Promise<MetricEvidence>;
}

export interface ProviderCatalog {
  readonly capture: readonly ProviderDescriptor[];
  readonly inference: readonly ProviderDescriptor[];
  readonly metricEvidence: readonly ProviderDescriptor[];
}

export type ValidationLevel = "oracle" | "prototype" | "release";

export interface ValidatedProviderPath {
  readonly id: string;
  readonly validationId: string;
  readonly level: ValidationLevel;
  readonly priority: number;
  readonly environments: readonly RuntimeEnvironment[];
  readonly captureProviderId: string;
  readonly inferenceProviderId: string;
  readonly metricEvidenceProviderId: string;
  readonly requires: readonly CapabilityKey[];
  readonly accuracyClaim: string | null;
}

export interface SelectedProviderPath {
  readonly path: ValidatedProviderPath;
  readonly capture: ProviderDescriptor;
  readonly inference: ProviderDescriptor;
  readonly metricEvidence: ProviderDescriptor;
}

export type ProviderSelection =
  | { readonly ok: true; readonly selected: SelectedProviderPath }
  | {
      readonly ok: false;
      readonly reason: "no-validated-provider-combination";
      readonly checkedPathIds: readonly string[];
    };

const LEVEL_RANK: Readonly<Record<ValidationLevel, number>> = {
  oracle: 0,
  prototype: 1,
  release: 2,
};

function findDescriptor(
  descriptors: readonly ProviderDescriptor[],
  id: string,
  kind: ProviderKind,
): ProviderDescriptor | undefined {
  return descriptors.find((descriptor) => descriptor.id === id && descriptor.kind === kind);
}

function supportsProfile(
  descriptor: ProviderDescriptor,
  profile: DeviceCapabilityProfile,
): boolean {
  return (
    descriptor.environments.includes(profile.environment) &&
    descriptor.requires.every((key) => profile.capabilities[key])
  );
}

/**
 * Select by truthful capability evidence and approved provider combinations.
 * Device names and user-agent strings are intentionally absent from this API.
 */
export function selectProviderPath(options: {
  readonly profile: DeviceCapabilityProfile;
  readonly catalog: ProviderCatalog;
  readonly paths: readonly ValidatedProviderPath[];
  readonly minimumValidationLevel: ValidationLevel;
}): ProviderSelection {
  const orderedPaths = [...options.paths].sort((left, right) => right.priority - left.priority);
  const checkedPathIds: string[] = [];

  for (const path of orderedPaths) {
    checkedPathIds.push(path.id);
    if (LEVEL_RANK[path.level] < LEVEL_RANK[options.minimumValidationLevel]) continue;
    if (!path.environments.includes(options.profile.environment)) continue;
    if (!path.requires.every((key) => options.profile.capabilities[key])) continue;

    const capture = findDescriptor(options.catalog.capture, path.captureProviderId, "capture");
    const inference = findDescriptor(options.catalog.inference, path.inferenceProviderId, "inference");
    const metricEvidence = findDescriptor(
      options.catalog.metricEvidence,
      path.metricEvidenceProviderId,
      "metric-evidence",
    );

    if (!capture || !inference || !metricEvidence) continue;
    if (!supportsProfile(capture, options.profile)) continue;
    if (!supportsProfile(inference, options.profile)) continue;
    if (!supportsProfile(metricEvidence, options.profile)) continue;

    return { ok: true, selected: { path, capture, inference, metricEvidence } };
  }

  return { ok: false, reason: "no-validated-provider-combination", checkedPathIds };
}
