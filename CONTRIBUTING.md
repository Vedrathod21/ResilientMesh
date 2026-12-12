# Contributing Guidelines

Thank you for your interest in contributing to **ResilientMesh**!

## How to Contribute

1. Fork the repository.
2. Clone your fork:
   ```bash
   git clone https://github.com/<your-username>/ResilientMesh.git
   ```
3. Create a new branch:
   ```bash
   git checkout -b feature/your-feature-name
   ```
4. Make your changes.
5. Test your changes:
   ```bash
   npm run lint
   npm run build
   ```
6. Commit your changes with clear commit messages.
7. Open a Pull Request describing what problem you solved and how you tested it.

## Code Guidelines

- Write clean and readable TypeScript and React code.
- Follow existing coding conventions and modular folder structure (`src/models`, `src/network`, `src/hardware`, `src/data`, `src/crypto`, `src/components`).
- Preserve offline-first behavior and never assume continuous internet connectivity.
- Distinguish clearly between simulated/prototype behavior and hardware-verified behavior.
- Add comments where protocol invariants (TTL, hop budgets, wire serialization) matter.
- Update documentation (`README.md`, `FAQ.md`, or `docs/`) when behavior changes.
- Test before submitting changes.

## Reporting Issues

Use GitHub Issues with the [Bug Report Template](.github/ISSUE_TEMPLATE/bug_report.md) to report bugs or suggest features.

Thank you for helping improve this project!
