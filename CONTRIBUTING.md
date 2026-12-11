# Contributing to ResilientMesh

Thank you for helping build communication that works when the internet does not.

## Principles
1. Research before implementation.
2. Prefer open-source, offline-first designs.
3. Never assume internet connectivity.
4. Distinguish proposed, implemented, and field-verified behaviour.
5. Do not claim radio range, battery life, or security properties without measurement.

## Development
- Android Studio, minSdk 26, Kotlin
- Unit tests for model/serialization changes (`Message*Test`, `HardwareBridgeTest`)
- Physical devices required for Nearby / GPS / BLE radio validation

## Pull requests
- Describe the problem and the threat/use context
- Note any new permissions or hardware assumptions
- Update docs in `docs/` when behaviour changes
