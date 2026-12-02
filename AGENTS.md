# SysTrack Explorer

This repository is a portable SysTrack skill and discovery toolkit. Start with `START-HERE.md`, then `skills/systrack-explorer/SKILL.md` for SysTrack work.

Use Node.js 22 or newer. The runtime uses built-in modules. Keep the skill's references, catalog, and scripts self-contained so copying its directory remains sufficient for installation.

Preserve source evidence and explicit unknowns. Cataloged, supported, implemented, runtime-verified, and currently authorized are separate facts. Keep tenant discovery state and credential values out of source and release archives. The current CLI performs reviewed reads; do not turn catalog metadata into a generic executor.

Run `node --test` for changes to runtime, catalog, installation, or packaging. Use synthetic fixtures for routine validation. Live tenant checks require a configured profile and the user's task scope; never infer credentials from unrelated local files.
