# Use SysTrack Explorer from your phone

Run Explorer inside a **Codex Cloud task**. Codex runs the tools; you use the conversation on your phone. You do not need a PC, a phone terminal, or a local download.

This repository contains the toolkit and setup instructions. It does **not** automatically create or publish a Codex Cloud environment. Uploading the ZIP to an ordinary chat does not establish an execution environment or a SysTrack connection.

## Start now

1. Open **Codex** on mobile.
2. Select **Default environment**, if available, or a published environment you can use.
3. Send this message:

> Clone my private GitHub repository `dsalinasd1/systrack-explorer`, read `PHONE-START.md`, and follow its cloud startup instructions. Prepare SysTrack Explorer and run its offline demo. Then help me add my SysTrack connection settings through the environment's secure settings. Do not ask me to paste an API key into chat.

Connect GitHub if prompted and grant access to this repository. The cloud task needs its own GitHub access; a local computer's connection is not automatically transferred.

If an appropriate environment is not available, use the reusable setup below. Enterprise workspaces may require access to a published environment from an administrator.

## Add the connection once

In the environment configuration, choose **Manage** beside **Environment variables** or **HTTP secrets** and supply:

| Key | Type | Value |
|---|---|---|
| `SYSTRACK_BASE_URL` | Environment variable | The intended HTTPS API origin, without an application path |
| `SYSTRACK_TENANT_ID` | Environment variable | The expected tenant UUID |
| `SYSTRACK_API_KEY` | HTTP/network secret | A SysTrack Read-Only API key |

For the HTTP secret, set **Allowed domains** to the exact SysTrack API hostname. Use HTTPS on port 443. Keep this key separate from any direct environment variable with the same name. If the environment requests a personal value, enter it in **Add personal secrets** and choose **Save and start**. Personal vault is also available under **Settings → Codex Cloud → Personal vault**.

Enter the key only in those secure settings. Do not send it as a chat message. The program receives a placeholder; the cloud proxy substitutes the credential for the allowed HTTPS destination. Normal environment variables do not automatically allow network destinations, so check the saved network policy too.

Then tell Codex:

> Connect to SysTrack with the cloud launcher, run discovery, and explain what this tenant can answer with my current access.

The API origin must be reachable from the cloud environment. Explorer verifies the returned tenant UUID before proceeding. A successful offline demo does not establish a live connection.

## Reuse from your phone

Continue the same cloud chat to reuse its files and discovered graph. A new task has separate working files; tell it to connect and discover again. Private connection profiles and results belong in the task's `~/.systrack-explorer` directory, outside the repository.

For a named environment you can select repeatedly, open ChatGPT on the web or the desktop app:

1. Choose **Work in → Cloud → Select environment → Create environment**. Alternatively, open **Settings → Codex Cloud → Environments → Create environment**.
2. Select `dsalinasd1/systrack-explorer`, then **Get started**.
3. Ask Codex to follow the cloud startup instructions below, use a current Node.js 24 runtime, and prepare the offline demo.
4. Configure the values and network access above. Keep **Who can use** set to **Only me** for your private setup.
5. Review the setup report and publish the prepared toolkit. Keep private tenant profiles and discovery results out of the published filesystem snapshot and source control.
6. After **Environment published** appears, start a new task in it. Connect and discover in that task, then continue from your phone.

You can use the web setup from a phone browser when it is not exposed in the mobile app. Saving configuration and publishing the environment are separate steps. Treat the environment as available only after publication is confirmed.

## Cloud startup instructions for the orchestrator

Read [the self-contained cloud guide](skills/systrack-explorer/references/cloud.md), then the [shared skill](skills/systrack-explorer/SKILL.md).

Use a current Node.js 24 runtime. Run `doctor` and the offline demo before live work. For live commands, use `scripts/cloud.mjs` inside the skill rather than invoking its local launcher directly. The cloud launcher enables supported environment-proxy handling needed for network-secret substitution.

Use `connect --plan` to inspect the configured origin and tenant without using a credential or making a request. `connect` creates or reuses the private `cloud` profile and performs discovery. Ask only for missing non-secret settings in conversation; direct the user to secure settings for the API key.

Confirm environment publication and live discovery separately. Keep the beta limits explicit: reviewed reads and discovery are available; remote actions are cataloged but not executed.

Source: [Codex Cloud environments](https://learn.chatgpt.com/docs/environments/cloud-environments), including mobile tasks, environment publication, personal values, networking, and task state.
