# Start SysTrack Explorer from a fresh Codex account

Codex runs Explorer in a cloud task; you use the conversation on your phone. The [public package](https://github.com/dsalinasd1/systrack-explorer) requires no GitHub account, repository invitation, previous chat history, or installed SysTrack skill. You supply your own SysTrack connection.

Your account needs cloud execution capabilities. Fresh-account phone onboarding has not yet been validated end to end. An ordinary chat attachment does not install the tools or grant execution.

## 1. Let Codex prepare the package

Open **Codex** on mobile and select **Default environment**, if available, or a published environment you can use. Send this prompt:

> Set up SysTrack Explorer from https://github.com/dsalinasd1/systrack-explorer for this fresh account. Download and extract a versioned release ZIP and verify its supplied checksum, or check out the public repository without GitHub sign-in. Read START-HERE.md and skills/systrack-explorer/SKILL.md. Follow the cloud guide, prepare Node.js 24, and run the offline demo. Help me configure my own SysTrack connection through secure settings, inspect the connection plan, and run discovery when configured. Never request an API key in chat. Report actual readiness and missing host capabilities.

Codex performs the download and commands. You do not need to clone anything yourself, use a phone terminal, or use a PC. If no cloud environment is available, resolve that account requirement first; an Enterprise workspace may require administrator access. The package does not create a cloud environment. [Codex Cloud guidance](https://learn.chatgpt.com/docs/environments/cloud-environments).

## 2. Configure your own SysTrack connection

Once the task can run the toolkit, open its environment configuration. Choose **Manage** beside **Environment variables** or **HTTP secrets** and supply:

| Key | Type | Value |
|---|---|---|
| `SYSTRACK_BASE_URL` | Environment variable | Your HTTPS API origin, without an application path |
| `SYSTRACK_TENANT_ID` | Environment variable | Your expected tenant UUID |
| `SYSTRACK_API_KEY` | HTTP/network secret | Your SysTrack Read-Only API key |

Limit the secret's **Allowed domains** to the exact SysTrack API hostname, using HTTPS on port 443. Do not create a direct variable with the same key name. If prompted for a personal value, use **Add personal secrets → Save and start**. Personal values are also managed in **Settings → Codex Cloud → Personal vault**.

Enter the key only in secure settings. The proxy substitutes it for the allowed destination; the toolkit receives a placeholder. Check the environment's network policy too. The API must be reachable from this cloud environment. [Configuration and network secrets](https://learn.chatgpt.com/docs/environments/cloud-environments).

Codex inspects `connect --plan`, then runs `connect` through the cloud launcher. Explorer verifies the returned tenant identity before continuing discovery. The offline demo and a saved profile do not prove a live connection.

## 3. Ask questions

After Codex reports the discovery result, try:

> What can my tenant answer with this access? Explain which data is on endpoints, which is available centrally, and what remains unverified.

Continue the same cloud task to reuse its files and observations. Settings belong to the chosen environment; new tasks have separate working files. Use the startup prompt again if the package is absent, then connect and discover afresh.

Keep private profiles and results in `~/.systrack-explorer`, outside shared source. If you later publish a reusable environment, include the toolkit and runtime, and exclude private tenant profiles and discovery results from its filesystem snapshot. Confirm publication before treating it as reusable. [Task state and publication](https://learn.chatgpt.com/docs/environments/cloud-environments).

The beta supports reviewed reads and discovery. Remote actions are cataloged for planning; its CLI does not execute them. The [cloud guide](skills/systrack-explorer/references/cloud.md) contains the commands and readiness checks.
