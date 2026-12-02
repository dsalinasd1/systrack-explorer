# Connection and credentials

Use the exact SysTrack API origin and expected tenant UUID provided for the intended environment. The default [guided connection form](setup.md) sends the API key directly to the running server and keeps it in that session's memory. A private session token lets the CLI perform reviewed reads without receiving the SysTrack key. Reconnect after the session stops or expires. Do not publish session files or form links.

As an alternative, Explorer can resolve a credential reference from the tool process environment. For Codex Cloud's host-managed secret option, follow [cloud startup](cloud.md#host-managed-secrets-alternative). A browser sign-in, gateway account, or unrelated API key is not interchangeable with the intended SysTrack credential. The manual setup below uses a key made available directly to the tool process.

## Beta connection

The executable beta uses a SysTrack API key for reviewed GET operations. Prefer a SysTrack Read-Only key for discovery. A Read/Write key may be accepted by the upstream read contract, but the beta does not turn it into mutation capability.

For manual setup, configure the key through the host's secret facility or environment injection, then supply its variable name to `init --key-env`. Never paste a real key in chat or save it in JSON files, command-line arguments, examples, source control, or release archives. Make sure the variable is available to the process running Explorer; a variable set in another terminal may not be inherited by the orchestrator.

`init` stores the profile. Discovery performs an authenticated identity read and compares the returned identity with the expected tenant. A mismatch stops the discovery. Do not change the expected tenant merely to make a mismatch pass; resolve the intended origin, tenant, and credential.

The profile file contains:

```json
{
  "schemaVersion": 1,
  "name": "my-tenant",
  "baseUrl": "https://your-systrack-origin.example",
  "tenantId": "11111111-1111-4111-8111-111111111111",
  "credential": {
    "kind": "systrack-api-key",
    "env": "SYSTRACK_API_KEY"
  }
}
```

The UUID above is synthetic. Profiles created by the CLI also record their creation time.

## Credential families in the reference catalog

The retained November 22, 2026 API research distinguishes these families. Consult the exact capability entry for accepted alternatives and support restrictions.

| Credential family | Why it exists | Beta execution |
|---|---|---|
| SysTrack Read-Only | Read permitted SysTrack data and metadata | Reviewed reads |
| SysTrack Read/Write | Read data and perform permitted mutations | Reviewed reads only |
| Audit | Read audit and permission records | Catalog guidance |
| Data Egress | Retrieve configured export results | Catalog guidance |
| Ingest | Manage imported metadata/schema and process input | Catalog guidance |
| Geolocation Read/Write | Read/manage the geolocation API surface | Catalog guidance |
| SysTrack AI Partner | Access eligible SysTrack AI programmatic features | Catalog guidance; no AI calls |
| Power BI | Connect the dedicated reporting integration | Guidance; no connector runtime |

Having a key does not establish licensing, permission for a particular operation, endpoint reachability, or an implemented Explorer adapter. A successful read does not validate write permission. An API article marked internal remains internal even when its authentication mechanism is documented.

Use the tenant's normal API-key administration process to create or replace credentials. Treat 401, 403, tenant mismatch, missing environment variable, and network failure as different conditions. The beta does not rotate keys or alter tenant access.

Sources: [Programmatic access](https://documentation.lakesidesoftware.com/docs/systrack-api-1), [API reference](https://documentation.lakesidesoftware.com/apidocs), [API-key introduction](https://documentation.lakesidesoftware.com/docs/112-release-notes).
