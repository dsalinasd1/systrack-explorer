# SysTrack Explorer

**Beta 0.1.0-beta.4** · A portable SysTrack knowledge, capability graph, and discovery toolkit for Codex, Claude Code, and other tool-capable orchestrators.

Your chosen orchestrator supplies the reasoning. Explorer supplies SysTrack architecture, API evidence, credential guidance, a searchable reference graph, and deterministic local tools. It connects directly to the configured SysTrack tenant. It has no model dependency or hosted gateway requirement.

The beta supports reference lookup, synthetic discovery, tenant identity checks, bounded discovery reads, and selected direct reads. It catalogs remote-action capabilities and their workflow; **the beta CLI does not execute automations or configuration changes**. The shipped reference is broader than its executable adapter coverage.

## Start with a new Codex account

In a Codex Cloud task, send:

> Set up SysTrack Explorer from https://github.com/dsalinasd1/systrack-explorer and open its connection form.

Codex downloads the toolkit, prepares the runtime, and opens **Connect SysTrack**. Enter your SysTrack URL, tenant UUID, and API key in the form. It verifies the tenant and runs discovery, then Codex uses the graph to answer your questions. There is no GitHub account, manual cloning, terminal, or environment-variable setup for the user. See [PHONE-START.md](PHONE-START.md).

The form sends the key directly to the running tool and keeps it in memory for that session. Reconnect if the session stops or restarts. Subsequent CLI reads use a private session token, so the orchestrator does not need to handle the SysTrack key. Keep session files and form links private.

Phone use requires a cloud execution environment and its authenticated HTTPS preview. Codex facilitates preview setup when needed; the package cannot grant missing host capabilities. Full fresh-account phone and live-tenant verification still needs to be performed in the target environment. All cloud commands use the included `cloud.mjs` launcher.

## Try the beta locally

Requirements: Node.js 22 or later, a terminal, and an orchestrator that can read local files and execute tools. No runtime package installation is required.

Extract a [release ZIP](https://github.com/dsalinasd1/systrack-explorer/releases), or clone the public repository:

```text
git clone https://github.com/dsalinasd1/systrack-explorer.git
cd systrack-explorer
node skills/systrack-explorer/scripts/explorer.mjs doctor
node skills/systrack-explorer/scripts/explorer.mjs discover --demo
```

The demo uses synthetic data and makes no SysTrack requests. Its results are labeled synthetic and saved separately from live profiles. It exercises the discovery output format, not a live connection.

To use the folder immediately, open it in Codex or Claude Code and ask:

> Read START-HERE.md and use SysTrack Explorer to explain its capabilities and run the offline discovery demo.

## Install the shared skill

The installer copies the complete skill, including its graph and tools. Choose the host and installation scope:

```text
node scripts/install.mjs --host codex --scope user
node scripts/install.mjs --host claude --scope user
```

For a project installation, use `--scope project --target PATH`. The installer preserves an existing installation unless `--replace` is supplied. Replacing the installed skill does not replace tenant state. Start a new host session if the skill is not immediately visible.

The release also includes portable, Codex-compatible, and Claude-compatible plugin manifests. Native plugin installation depends on the host's supported local-plugin or marketplace flow. The standalone skill installer is the beta's direct installation path. Plain-file users can start at [START-HERE.md](START-HERE.md).

## Connect a tenant

The default is [the guided connection form](skills/systrack-explorer/references/setup.md). The following instructions are an alternative for users who prefer host-managed credentials or manual profile setup.

Have the intended SysTrack API origin, expected tenant UUID, and a suitable API key. Begin with a SysTrack Read-Only key. Ask the assistant to explain [credential requirements](skills/systrack-explorer/references/authentication.md) before configuring access.

The live beta adapter requires API-key authentication and the observed `/api/access` identity response. Integrated Windows authentication and other on-premises authentication methods are not implemented in this release; on-premises architecture remains covered in the reference material.

Supply the key to the tool process through a host secret facility or environment variable named `SYSTRACK_API_KEY`. **Do not paste keys into a chat, source file, profile, or command-line argument.** The following command stores only the environment-variable name:

For Codex Cloud, use an HTTP/network secret and the [cloud connection procedure](skills/systrack-explorer/references/cloud.md). The commands below describe local setup.

```text
node skills/systrack-explorer/scripts/explorer.mjs init --profile my-tenant --base-url https://your-systrack-origin.example --tenant-id YOUR-TENANT-UUID --key-env SYSTRACK_API_KEY
node skills/systrack-explorer/scripts/explorer.mjs discover --profile my-tenant --plan
node skills/systrack-explorer/scripts/explorer.mjs discover --profile my-tenant
```

Replace the example origin and tenant UUID with the actual values. `init` records configuration; successful initialization alone does not establish a working connection. Discovery checks returned tenant identity before continuing. The supplied key must be available in the environment of the process that actually runs discovery.

Discovery uses a small reviewed set of GET operations and bounded samples. It does not scan every device, execute every cataloged endpoint, retrieve a complete physical database schema, or infer that a failed request means a feature is absent. See [discovery behavior](skills/systrack-explorer/references/discovery.md).

## What discovery saves

The default private state directory is `~/.systrack-explorer`; `--state-dir PATH` selects another directory. Keep it outside shared source and release folders.

```text
profiles/my-tenant.json
environments/my-tenant/
  identity.json
  capability-graph.json
  data-catalog.json
  action-catalog.json
  discovery-evidence.json
  READINESS.md
```

These files describe the configured tenant and observations made during discovery. They can contain private tenant metadata. The reference graph remains in the installed package. Package updates preserve the private state; a later discovery refreshes its observations.

## Explore capabilities

```text
node skills/systrack-explorer/scripts/explorer.mjs catalog search automation
node skills/systrack-explorer/scripts/explorer.mjs catalog search inventory
node skills/systrack-explorer/scripts/explorer.mjs catalog show CAPABILITY-ID
node skills/systrack-explorer/scripts/explorer.mjs graph neighbors NODE-ID
node skills/systrack-explorer/scripts/explorer.mjs graph neighbors environment:my-tenant --profile my-tenant
```

Use IDs returned by search. The graph relates known capabilities to API operations, authentication requirements, data locality, and source evidence. Read [graph semantics](skills/systrack-explorer/references/graph.md) before treating a relationship as an executable contract.

Selected reviewed operations are available through:

```text
node skills/systrack-explorer/scripts/explorer.mjs read --profile my-tenant --operation CAPABILITY-ID
```

Where supported, `--params FILE` and `--query FILE` take JSON objects. Use a catalog entry and the CLI's reviewed operation rules to determine accepted fields. An entry's presence in the catalog does not make it callable. The beta rejects unsupported operations.

Useful starting questions include:

- “What can this tenant answer with the credentials I supplied?”
- “Which measurements are held on endpoints and which are available centrally?”
- “Find the API and prerequisites for investigating application faults.”
- “Show available automation definitions and explain the execution workflow.”

## Evidence and beta scope

The reference catalog derives from retained research captured on **November 22, 2026**. It includes documented API contracts and separately labeled observations where available. It is a map of known evidence, not proof of universal integration support or current availability in every tenant.

The package does not ship the gateway's tenant snapshots, customer telemetry, saved credentials, or deployment runtime. Tenant-specific knowledge is discovered in the user's environment. Current beta validation uses synthetic data and automated tests; live tenant coverage must be established by running discovery with the intended profile.

Read [architecture](skills/systrack-explorer/references/architecture.md), [investigation guidance](skills/systrack-explorer/references/investigation.md), and [remote-action guidance](skills/systrack-explorer/references/remote-actions.md) for operational meaning and known limits.

## Development

```text
node --test
```

Keep changes to the reference catalog evidence-backed and versioned. Preserve documented, observed, implemented, and runtime-verified status separately. Do not commit private state or credentials. See [CHANGELOG.md](CHANGELOG.md) for release scope.

To validate manifests and create the portable ZIP with SHA-256 checksums:

```text
node scripts/validate.mjs
node scripts/package.mjs
```
