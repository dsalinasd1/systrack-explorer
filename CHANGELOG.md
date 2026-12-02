# Changelog

## 0.1.0-beta.4 — 2026-12-02

- Guided connection form for a one-line Codex setup instruction: enter the SysTrack URL, tenant UUID, and API key, then verify identity and run discovery.
- The orchestrator can wait for form completion and resume automatically with the discovery result, without asking the user to trigger another chat turn.
- API keys stay in the running server's memory. A private session token lets existing CLI reads and discovery use that connection; no key is saved to a profile or source file.
- Phone onboarding uses the host's authenticated HTTPS preview. Local setup uses loopback. The form includes progress, actionable failures, retry, and a synthetic demo.
- Session expiry, origin and token checks, bounded requests, and the existing reviewed operation allowlist protect the setup and read flow. Session files are excluded from release archives.
- The host still supplies cloud execution and preview access. A new user's live phone connection must be verified in that environment.

## 0.1.0-beta.3 — 2026-12-02

- Public distribution and onboarding for a fresh Codex account, using one repository link without requiring the recipient to connect GitHub.
- The full 596-capability catalog remains available, including 14 vendor-designated internal-only entries. Source labels describe integration evidence, not confidentiality or permission to execute.
- Each user supplies their own tenant configuration through host settings; credentials and discovered tenant state remain outside the package.

## 0.1.0-beta.2 — 2026-12-02

- Phone-first Codex Cloud setup guide and a reusable startup prompt; the host runs the tools while the phone supplies the interface.
- One `connect` command reads saved host settings, initializes a private profile, verifies tenant identity, and refreshes discovery. Existing profiles cannot silently switch tenants.
- Self-contained cloud launcher enables Node's inherited network proxy support for host-managed HTTP secrets, preserving proxy exclusions and certificate trust settings.
- Synthetic validation of connection setup and proxy routing. A real cloud environment still requires host setup and a live tenant check; this release does not provision one.

## 0.1.0-beta.1 — 2026-12-02

Initial SysTrack Explorer beta:

- Portable skill and Codex/Claude entry points for SysTrack questions and discovery.
- Evidence-backed reference capability catalog and graph, with source dates and explicit coverage limits.
- Local Node.js tools for catalog lookup, profile setup, tenant identity verification, bounded discovery, and selected reads.
- Synthetic offline discovery for installation and workflow testing.
- Private tenant profiles, discovered metadata, evidence, and readiness reporting kept outside the release.
- Architecture, authentication, investigation, and remote-action workflow references.

Beta limits: no automation/configuration mutation executor, no independent AI, no complete physical schema discovery, and no claim that all cataloged capabilities are supported or available in a connected tenant. Synthetic validation does not establish live tenant coverage.
