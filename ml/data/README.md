# Private local data

Everything else in this directory is ignored by Git.

Planned local-only layout:

```text
data/
├── incoming/       original supplied bundles, keyed by random session ID
├── private/        reviewed local-only crops and labels
├── sources/        full-face, eye, coin-hand, synthetic, and real-video sources
├── public-export/  sanitized public/Roboflow exports for local training
├── manifests/      immutable source, licence, identity, and split manifests
└── consent/        local consent records, never mixed with model labels
```

Do not put names in filenames. Do not copy this directory to `public/`. Review
and sanitize every sample before an intentional public upload.

Every source manifest records whether training, redistribution, modification,
commercial use, and derived artifacts are permitted. Keep identities and
capture sessions inside one split. Pseudo-labels must be marked as pseudo-labels
and cannot be treated as iris, PD, or physical ground truth.
