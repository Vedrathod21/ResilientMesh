# ResilientMesh — Open Source Release Notes (Phase 6)

## Suggested license
**Apache License 2.0** for ResilientMesh application code (permissive, patent clause, commercial-friendly).

When integrating Meshtastic protobufs or GPL components, isolate those modules and document combined obligations. Prefer Apache-2.0 / MIT dependencies where possible.

## Repository layout (recommended)
```
README.md
LICENSE
CONTRIBUTING.md
SECURITY.md
docs/
  CRYPTO_DESIGN.md
  IOS_FEASIBILITY.md
  FIELD_TRIAL_CHECKLIST.md
  MESHTASTIC_INTEGRATION.md
  OPEN_SOURCE_RELEASE.md
app/   # Android
```

## CONTRIBUTING (summary)
- Research before large features
- Prefer modular transports (`MeshTransport`)
- No fabricated test results
- Document assumptions and unverified radio claims
- Run unit tests for model/crypto changes

## SECURITY.md (summary)
- Report vulnerabilities privately before public issue
- Transport encryption ≠ E2E content encryption (see CRYPTO_DESIGN.md)
- Trust dialog is a security boundary — do not auto-trust unknown devices in production builds

## Versioning
- `0.x` = research MVP (current)
- `1.0.0` = first field-trial tagged release after checklist pass + E2E milestone decision
