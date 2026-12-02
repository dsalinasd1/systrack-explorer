# Start with SysTrack Explorer

When a user asks to set up this package, launch its connection form. Assume a fresh account with no installed skill, previous conversation, saved tenant profile, or GitHub connection.

1. Obtain this public package if it is not already present, then read [the shared skill](skills/systrack-explorer/SKILL.md).
2. Follow [guided setup](skills/systrack-explorer/references/setup.md). Prepare Node.js 24, find the host's authenticated HTTPS preview for phone use, start the included form server, and open the returned link. Perform these steps yourself; do not hand the user shell commands or environment-variable instructions.
3. The user enters their URL, tenant UUID, and API key in the form. The tool verifies identity and runs discovery. The key stays in the running tool's memory and is not supplied in chat.
4. After opening the form, run `setup wait` so the task resumes automatically when the user connects. Read the profile's `READINESS.md` and answer questions from the reference graph plus observed tenant evidence. Report permission gaps and unknowns accurately.

If cloud execution or an authenticated preview is unavailable, identify the specific host requirement and facilitate its supported setup. Do not invent a preview URL, present cloud localhost as a phone link, or claim that a package download establishes a live connection.

The user-facing one-line prompt is in [PHONE-START.md](PHONE-START.md). The host supplies all reasoning; Explorer makes no AI calls and requires no hosted gateway. Its server executes only the same reviewed reads as the CLI.

For reference-only questions or a configured connection, use the relevant skill workflow directly. Manual profile setup and host-managed secrets remain available for users who ask for them; see [README.md](README.md).
