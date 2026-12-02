# Guided connection form

Use this workflow when the user asks to set up Explorer. The user supplies one instruction, then fills in a form. The orchestrator obtains the package, prepares Node, starts the form, verifies the result, and continues with the tenant graph.

## Prepare and open

1. Locate this installed skill or download the public package from `https://github.com/dsalinasd1/systrack-explorer`. Read `SKILL.md`. Use current Node.js 24 for cloud proxy support; no runtime dependencies need installing.
2. For a phone or web user, use a Codex Cloud workspace. Inspect the selected host's environment status and its configured HTTP previews. Prefer a free preview port 3000. Use the exact authenticated HTTPS preview URL returned by the host; do not invent one or present cloud localhost as a phone link.
3. Start the server through the cloud launcher, substituting the verified preview origin and port:

   ```text
   node <skill-directory>/scripts/cloud.mjs setup --host 0.0.0.0 --port PORT --public-url HTTPS_PREVIEW_ORIGIN
   ```

   For a user on the same computer, `node <skill-directory>/scripts/cloud.mjs setup` binds to loopback and returns a local form link. This local link does not work from a separate phone.
4. Keep the process running using the host's persistent process/session facility. Do not start it as an unawaited promise that the host will discard. Read its JSON startup result and open or link its exact `url`, including the setup fragment, in a top-level browser page. The credential form deliberately blocks iframe embedding. Treat that link as private to this task. It authorizes setup and is not a public sharing link.
5. The user enters the SysTrack HTTPS API origin, expected tenant UUID, and API key in the form and selects **Connect and discover**. The browser submits directly to the tool. Do not ask for the key in chat, read it from the page, or echo it in a command. The form performs tenant verification and bounded discovery.

If no authenticated HTTPS preview is configured, use the host's supported preview setup workflow. In Codex Cloud, this may require **Edit Environment → HTTP Previews**, adding the selected port, and **Apply to this chat**. `request_changes` does not add preview ports. Explain this specific host requirement when it applies and resume after it is available. Repository instructions cannot grant cloud execution or create a preview on an unsupported host.

## Continue after the form

After opening or linking the form, wait for its result without seeing the key. Keep this command in a host session that can yield output, so the user can fill in the form and the orchestrator resumes automatically:

```text
node <skill-directory>/scripts/cloud.mjs setup wait
```

The wait ends with the discovery result when the form connects, or with a safe error that can be resolved. Its default timeout is 15 minutes; a timeout leaves the form running and can be resumed with another wait. `setup status` provides an immediate check. Do not require the user to send an additional chat message just to trigger the status check.

Continue when `state: connected`; otherwise report the actual error or missing input. Read the returned discovery result and the profile's `READINESS.md`. A successful connection can still have permission-blocked or unverified capabilities; report those limits. Then answer the user's SysTrack questions.

On a network failure, use the validated `baseUrl` in setup status to check the host's outbound policy and proxy configuration. If the intended SysTrack hostname is missing, use the host's supported configuration request to add that exact destination, preserving existing grants and completing any required host review. Test after the change, then have the user retry the form; failed setup clears the key. Do not ask the user to repeat configuration that status already supplies, request unrestricted internet access, disable TLS, or guess a different tenant origin.

The standard commands use the active form session automatically:

```text
node <skill-directory>/scripts/cloud.mjs discover --profile cloud
node <skill-directory>/scripts/cloud.mjs read --profile cloud --operation CAPABILITY_ID
node <skill-directory>/scripts/cloud.mjs graph neighbors environment:cloud --profile cloud
```

Use `--profile NAME` when starting setup for another profile, and pass the same name to subsequent commands. If using `--state-dir`, pass the same private directory throughout. Session access remains limited to the existing reviewed read operations; catalog metadata never becomes a generic executor.

## Credential lifetime

The SysTrack API key stays in the server's memory for the running session. It is not saved in a profile, environment file, repository, or discovery output. Reconnect through the form after the server stops, expires, or the workspace restarts.

The private state directory contains a short-lived session access token so CLI commands can use the server without handling the SysTrack key. This token is itself sensitive. Keep all session files and form links outside source, release archives, published environment snapshots, and shared output. Do not inspect or print session descriptor contents. The default location is `~/.systrack-explorer`.

This form is a session connection method, not the host's permanent secret vault. Users who specifically prefer host-managed HTTP secrets can use [the alternate cloud configuration](cloud.md#host-managed-secrets-alternative).

## Offline form test

```text
node <skill-directory>/scripts/cloud.mjs setup --demo
```

The demo is visibly synthetic, accepts no real credentials, and makes no SysTrack requests. Its profile is `demo`; use `setup status --profile demo` to inspect it. Test form rendering and submission with this mode before any live check. A local synthetic form test does not establish live tenant access or a phone's cloud preview.

Source for cloud preview behavior: [Codex Cloud environments](https://learn.chatgpt.com/docs/environments/cloud-environments).
