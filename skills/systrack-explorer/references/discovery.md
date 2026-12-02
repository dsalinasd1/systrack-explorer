# Discovery procedure

Discovery combines the installed reference graph with observations from one configured tenant. It does not prove the full reference surface exists or is callable in that tenant.

## First connection

1. Inspect `doctor` output for the local runtime.
2. Initialize the named profile with its HTTPS origin, expected tenant UUID, and environment-variable reference.
3. Use `discover --profile NAME --plan` to inspect the planned work.
4. Run `discover --profile NAME`. The live path verifies tenant identity before other requests and uses reviewed GET operations with time and response bounds.
5. Read `environments/NAME/READINESS.md`, then inspect the supporting evidence for the question being asked.

The beta performs selected metadata reads and bounded samples. It does not enumerate every device, exhaust every paginated collection, discover every physical table, execute writes, or call an AI/NLQ service. Metadata coverage and runtime capability coverage are reported separately.

## Output

The default state directory is `~/.systrack-explorer`; supply `--state-dir PATH` consistently to use another location.

| File under `environments/NAME/` | Purpose |
|---|---|
| `identity.json` | Expected and observed connection identity |
| `capability-graph.json` | Reference capabilities with this run's environment observations |
| `data-catalog.json` | Discovered dataset/metadata observations and their scope |
| `action-catalog.json` | Discovered action-definition metadata |
| `discovery-evidence.json` | Requests, outcomes, timestamps, and limits supporting the run |
| `READINESS.md` | Human-readable connection, capability, and coverage report |

Keep these files private. They can contain tenant identifiers, system metadata, and action names. Credential values are not part of the saved state. Do not publish a discovered graph as a universal product schema.

## Interpret outcomes

- **Accessible:** a particular request returned usable evidence at the recorded time. It does not prove all targets or parameters work.
- **Permission blocked:** the request was rejected with a permission-related result; keep that evidence distinct from product absence.
- **Unavailable or unknown:** preserve the actual response, timeout, unsupported adapter, or unverified prerequisite. Do not infer a cause without evidence.
- **Empty:** the returned sample has no records; its filters, time range, pagination, and coverage still matter.
- **Not probed:** a known catalog capability was not exercised by this run.

An HTTP success is not by itself proof of a usable dataset. Validate the returned shape, scope, tenant/device identity, timestamps, and unit/grain before using it in an answer. A failed or capped read leaves a coverage gap.

## Refresh

Use the graph as a planning aid across sessions. Refresh discovery after credential, tenant, or version changes, and recheck relevant observations when freshness matters. New evidence should retain its source and time; it must not silently promote a historical or observed-private capability to supported or executable.

The offline `discover --demo` path writes synthetic observations under a separate demo environment. It makes no SysTrack requests and must never be cited as a live tenant result.
