# Start with SysTrack Explorer

Use [the SysTrack Explorer skill](skills/systrack-explorer/SKILL.md) as the operating guide. Read only the references relevant to the current task; use graph and catalog lookup to find detailed capabilities.

1. Run `node skills/systrack-explorer/scripts/explorer.mjs doctor` to inspect runtime readiness.
2. Run `node skills/systrack-explorer/scripts/explorer.mjs discover --demo` to see synthetic discovery output without credentials.
3. For live work, identify the intended tenant, API origin, and credential reference. Follow [authentication](skills/systrack-explorer/references/authentication.md).
4. Initialize a profile, inspect `discover --plan`, and run discovery when connection work is requested.
5. Read that profile's `READINESS.md` and use the reference graph plus its tenant observations to plan the user's task.

The host orchestrator supplies reasoning and tool execution. Explorer makes no AI calls. It requires no gateway. The beta provides discovery and reviewed read operations; remote actions are described and cataloged but are not executed by its CLI.

Install instructions and command examples are in [README.md](README.md).
