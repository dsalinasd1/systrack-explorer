# Start with SysTrack Explorer

Start as a new user: do not assume previous conversations, an installed skill, an existing cloud environment, or any saved tenant connection. Obtain the package from [the public repository](https://github.com/dsalinasd1/systrack-explorer) or its releases. Reading or downloading it requires no GitHub account. Use the supplied files if the package is already present.

For phone use, follow [PHONE-START.md](PHONE-START.md). The orchestrator must actually have a cloud workspace, the package files, and command execution before running setup. An ordinary chat attachment alone does not establish these capabilities. Fresh-account phone onboarding has not yet been validated end to end.

In Codex Cloud, read [cloud startup](skills/systrack-explorer/references/cloud.md) and use the cloud launcher for live requests. The orchestrator performs the setup; the user enters their own connection settings through the host UI.

Use [the SysTrack Explorer skill](skills/systrack-explorer/SKILL.md) as the operating guide. Read only the references relevant to the current task; use graph and catalog lookup to find detailed capabilities.

1. Run `node skills/systrack-explorer/scripts/explorer.mjs doctor` to inspect runtime readiness.
2. Run `node skills/systrack-explorer/scripts/explorer.mjs discover --demo` to see synthetic discovery output without credentials.
3. For live work, identify the user's intended tenant, API origin, and credential reference. Follow [authentication](skills/systrack-explorer/references/authentication.md); request API-key entry only through secure settings.
4. Locally, initialize a profile and inspect `discover --plan`. In Codex Cloud, inspect `cloud.mjs connect --plan` after configuration. Run the requested discovery and verify the returned tenant identity.
5. Read that profile's `READINESS.md` and use the reference graph plus its tenant observations to plan the user's task.

The host orchestrator supplies reasoning and tool execution. Explorer makes no AI calls. It requires no gateway. The beta provides discovery and reviewed read operations; remote actions are described and cataloged but are not executed by its CLI.

Install instructions and command examples are in [README.md](README.md).
