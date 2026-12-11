# Security Policy

## Supported versions
MVP `0.x` is research software. Treat it as experimental.

## Reporting
Please report security issues privately to the maintainers before opening a public GitHub issue.

## Known limitations (by design of current MVP)
- Application payloads are not yet end-to-end encrypted across multi-hop (see `docs/CRYPTO_DESIGN.md`).
- Nearby transport encryption protects direct links only.
- Trust is name-based persistence; cryptographic identity binding is planned with E2E.
- Simulated Meshtastic mode is not a security boundary.
