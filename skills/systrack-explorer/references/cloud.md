# Codex Cloud startup

Use this guide when Explorer runs in Codex Cloud, including tasks started or continued from a phone. The orchestrator executes the commands. The user only supplies configuration through the host UI and asks questions.

The package does not provision a cloud environment. Confirm that the task is actually running in Codex Cloud before describing it as cloud-ready. A local test or synthetic fixture establishes only that test's result.

## Prepare the toolkit

1. Open or clone `dsalinasd1/systrack-explorer` using the cloud task's authorized GitHub connection.
2. Read this skill's `SKILL.md` and the relevant reference files.
3. Use a current Node.js 24 runtime; the cloud launcher checks its proxy support. Install or select it in environment setup if necessary.
4. Run the checks below from the repository root, or use absolute paths to the installed skill:

```text
node skills/systrack-explorer/scripts/cloud.mjs doctor
node skills/systrack-explorer/scripts/cloud.mjs discover --demo
```

The demo makes no network requests and contains no live tenant data. No background service is required. The repository entry points are sufficient for a task to read the shared skill; an additional local-machine plugin installation is not required.

## Request configuration

The cloud launcher reads:

| Setting | Host configuration |
|---|---|
| `SYSTRACK_BASE_URL` | Normal environment variable containing the exact HTTPS API origin |
| `SYSTRACK_TENANT_ID` | Normal environment variable containing the expected tenant UUID |
| `SYSTRACK_API_KEY` | HTTP/network secret limited to the exact API hostname on port 443 |

Do not ask the user to paste the key into chat. Direct them to **Manage** beside **HTTP secrets** in environment configuration, or to **Add personal secrets** when prompted. Personal values can be managed in **Settings → Codex Cloud → Personal vault**. Only requested values are supplied to a task.

The raw HTTP secret is substituted by the proxy for an allowed destination; the tool receives a placeholder. Keep `SYSTRACK_API_KEY` unique to that secret entry. Do not create a conflicting direct variable with the same name. The base URL and tenant ID can be supplied as ordinary configuration because the program must read them directly.

Use the configured proxy for all live cloud requests. **Run live operations through `cloud.mjs`**; do not bypass the launcher, disable TLS verification, or forward the secret to another origin to repair a failed connection. Confirm that the exact API host is permitted by the environment's network settings. The beta's API-key adapter still requires the observed `/api/access` identity contract.

## Connect and use the graph

```text
node skills/systrack-explorer/scripts/cloud.mjs connect --plan
node skills/systrack-explorer/scripts/cloud.mjs connect
node skills/systrack-explorer/scripts/cloud.mjs graph neighbors environment:cloud --profile cloud
```

`connect --plan` requires the configured base URL and tenant UUID but does not need a key or make network requests. `connect` initializes or reuses the private `cloud` profile and runs discovery. A changed origin or tenant must not silently reuse another connection's identity.

The cloud launcher also accepts the existing CLI commands. For an implemented read, use its returned capability ID and any required parameter file:

```text
node skills/systrack-explorer/scripts/cloud.mjs read --profile cloud --operation CAPABILITY-ID
```

Read `~/.systrack-explorer/environments/cloud/READINESS.md` after discovery. Report the actual mode, tenant, observation time, available reads, and gaps. Profile setup, a plan, and the demo are not successful live discovery.

## Reuse and publication

An existing cloud task keeps its own files. A new task starts from the published environment's prepared filesystem and has separate working state. Reconnect and discover in each new task. Do not imply that private discovery updates are shared automatically across chats.

For reusable setup, configure the repository, current Node.js 24, normal variables, HTTP-secret requirements, and allowed host; verify the toolkit with synthetic data; then publish the environment. Keep real tenant profiles and discovery output outside the published snapshot and repository. Record cloud startup instructions in the environment's **Start skill** when that setting is available.

Publish or republish through the host UI and verify **Environment published** before reporting that another task can select the setup. After publication, test connection and discovery in a new task with the user's supplied secret.

Official guidance: [Cloud environments](https://learn.chatgpt.com/docs/environments/cloud-environments), especially **Start a task**, **Create and publish**, **Environment variables and network secrets**, and **Reuse saved state**.
