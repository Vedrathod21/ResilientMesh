# 🧑‍🔬 Frequently Asked Questions (FAQ)

---

## General Questions

### What is ResilientMesh?
ResilientMesh (by Cloud Dynasty) is an offline-first peer-to-peer mesh communication application. This React + TypeScript + Vite edition ports the core ResilientMesh Phases 1–6 protocol—local discovery, persistent peer trust, multi-hop store-and-forward messaging, emergency SOS broadcasts, GPS location sharing, and Meshtastic/LoRa bridge simulation—to the web.

### Why was this project created?
ResilientMesh was created to explore and build resilient communication infrastructure that continues functioning when cellular towers, Wi-Fi routers, and central servers are unavailable during emergencies, field operations, or network blackouts.

### Who can use this project?
Developers, emergency communication researchers, students, open-source contributors, and hobbyists experimenting with mesh protocols, Meshtastic/LoRa hardware bridging, and offline-first web applications.

---

## Installation Questions

### How do I install this project?
1. Clone the repository:
   ```bash
   git clone https://github.com/Vedrathod21/ResilientMesh.git
   cd ResilientMesh
   ```
2. Install npm packages:
   ```bash
   npm install
   ```
3. Start the Vite development server:
   ```bash
   npm run dev
   ```
4. Open `http://localhost:3000` in your browser.

### What are the requirements?
- **Node.js**: v18+ (Node.js 22 recommended)
- **Package Manager**: `npm`
- **Browser**: Any modern Chromium, Firefox, or Safari browser supporting `BroadcastChannel`, `localStorage`, and the `Geolocation API` (HTTPS is required in production for GPS location access).

---

## Technical Questions

### Which technologies are used?
- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide React
- **Build Tooling**: Vite 6, ESLint, `tsc`
- **Browser APIs**: `BroadcastChannel` (cross-tab P2P mesh), `localStorage` (trusted peer persistence), `navigator.geolocation` (GPS fixes), and `TextEncoder`/`TextDecoder` (binary pipe-delimited message framing)

### Can I modify the source code?
Yes. ResilientMesh is licensed under the Apache-2.0 License. You can freely fork, modify, extend, and redistribute the codebase in accordance with the license terms.

### Does it support APIs?
ResilientMesh runs client-side without requiring an external backend API. It uses standard browser APIs (`BroadcastChannel`, `Geolocation API`, `localStorage`) and includes clean TypeScript interfaces (`MeshTransport`, `MeshtasticBridge`, `CryptoEngine`) designed for integrating external hardware bridges (Web Bluetooth / Web Serial) or cryptographic libraries.

---

## Contribution Questions

### How can I contribute?
1. Fork the repository on GitHub.
2. Create a feature or fix branch (`git checkout -b feature/my-improvement`).
3. Make and test your changes (`npm run lint` and `npm run build`).
4. Open a Pull Request describing your changes.

See [CONTRIBUTING.md](CONTRIBUTING.md) for full guidelines.

### How can I report bugs?
Use the [Bug Report Template](.github/ISSUE_TEMPLATE/bug_report.md) under GitHub Issues and include steps to reproduce, expected vs. actual behavior, environment details, and any console logs or screenshots.

---

## Support

- **GitHub Issues**: Report bugs or request features via the repository Issues tab.
- **Documentation**: Review `docs/` for protocol notes (`CRYPTO_DESIGN.md`, `MESHTASTIC_INTEGRATION.md`, `IOS_FEASIBILITY.md`, `FIELD_TRIAL_CHECKLIST.md`).
- **Author Contact**: Reach out via the details in [AUTHOR/ABOUT.md](AUTHOR/ABOUT.md).
