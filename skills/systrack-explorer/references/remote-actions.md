# Remote-action capabilities

SysTrack supports automation and other remote operations through distinct interfaces. Explorer catalogs known capabilities and can discover selected action-definition metadata. **Version 0.1.0-beta.1 has no CLI mutation executor.** Finding a definition or a run endpoint does not mean Explorer executed it.

## Plan the complete lifecycle

1. Resolve the tenant and exact device or cohort identity.
2. Retrieve the current action definition and version, supported OS, inputs, execution context, and effects.
3. Establish the applicable credential, permission, entitlement, user/task authorization, and connectivity requirements.
4. Bind the intended target set and parameter values to the specific action version.
5. Dispatch through an implemented, verified execution interface within the authorized task scope.
6. Preserve the returned job/batch identity and track each target's state to a terminal result.
7. Verify the intended outcome through independent measurements; retain execution evidence and failures.

For the beta, steps involving dispatch and polling execution require a separately implemented integration. Explain this boundary and present the exact capability and prerequisites for review. Do not manufacture an action ID, assume it is a GUID, or reinterpret a private/internal endpoint as supported.

## Important distinctions

| Operation or signal | What it establishes |
|---|---|
| Listing actions | Definitions visible to the caller |
| Accepted or queued | The provider received a request |
| Script exit success | The script reported success |
| Independent measurement | Whether the intended condition changed |
| Read configuration | A request for configuration uptake |
| Process views / condense | Distinct collection-processing/upload stages |

Execution mode can affect end-user interaction. SysTrack documents silent, prompt, and notify modes, with OS and Self-Help prerequisites. Preserve those settings instead of treating them as interchangeable. [Tools in Resolve](https://documentation.lakesidesoftware.com/docs/actions-tools)

For asynchronous operations, an unknown start or timeout needs reconciliation through provider status/history before retrying; a retry may duplicate a consequential action. Identify rollback or recovery options where the provider contract supports them. Do not claim a universal rollback mechanism.

Native SysTrack automation, collection extensions, surveys/engagements, configuration commands, optional remote-support software, and gateway/broker operations are different capability families. They have different identities, credentials, effects, and deployment requirements. Explorer's reference graph should preserve those distinctions.

Sources: [Programmatic access](https://documentation.lakesidesoftware.com/docs/systrack-api-1), [Automation tools and history](https://documentation.lakesidesoftware.com/docs/actions-tools), [Command dashboard](https://documentation.lakesidesoftware.com/documentation/docs/operations-command-dashboard).
