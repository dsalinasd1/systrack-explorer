# Connect SysTrack from your phone

In a Codex Cloud task, send this one line:

> Set up SysTrack Explorer from https://github.com/dsalinasd1/systrack-explorer and open its connection form.

Codex downloads the toolkit, prepares its runtime, and opens **Connect SysTrack**. Enter your SysTrack URL, tenant UUID, and Read-Only API key in the form, then select **Connect and discover**. Codex checks the result and uses the discovered graph to answer your questions. You do not need a GitHub account, a terminal, or environment-variable setup.

The form submits the key directly to the running tool. It stays in that session's memory; reconnect through the form if the session stops or restarts. Keep the form link private. Your tenant profiles and discovery results stay outside the public package.

Your Codex account needs cloud execution and an authenticated HTTPS preview for the form. On mobile, select **Default environment** when available. If the host has no preview configured, Codex will identify that requirement and guide its setup. The repository cannot grant host capabilities. A complete fresh-account phone connection still requires validation in that user's environment.

Once the form reports success, return to Codex and ask, for example:

> What can my tenant answer with this access, and where does the underlying data live?

The beta performs reviewed reads and discovery. Remote actions remain available as cataloged capabilities for planning.

Orchestrators: follow [the guided setup workflow](skills/systrack-explorer/references/setup.md), then [the shared skill](skills/systrack-explorer/SKILL.md). Do the setup work for the user; collect credentials only through the form or the host's protected secret controls.
