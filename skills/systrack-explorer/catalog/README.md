# SysTrack Explorer reference catalog

Version 0.1.0-beta.1. Source snapshot: 2026-11-22.

This catalog contains 200 captured official endpoint articles and 396 additional observed capabilities. It records 131 request fields and 8252 response fields. The graph has 10111 nodes and 14094 relationships.

- `capabilities.json`: operation contracts, credential alternatives, evidence and unknowns.
- `graph.json`: capability, API, credential, source, schema, workflow and verification relationships.
- `credentials.json`: credential purpose, with no secret values.
- `workflows.json`: observed workflow references; unmapped routes remain explicit.
- `coverage.json`: counts and limitations.

## Evidence rules

Documented, internal-only, observed-private, implemented and available-now are separate facts. All catalog records have `executable: false`: importing metadata does not enable an operation. The runtime owns a separate allowlist. A private route matching an official path keeps both evidence sources without adopting native UI credentials.

Parameter and field types are captured rendered descriptors, not complete JSON Schema. Field locators are documentation element IDs unless a specific adapter contract says otherwise; they are not automatically JSON pointers. Central/cloud locality means the central store, which may be an on-premises master. Unknown locality remains unknown. No joins are inferred from matching field names.

## Rebuild

Maintainers with the retained research export can run:

```text
node scripts/build-catalog.mjs --source <sre-capability-catalog-directory>
```

The script uses only approved metadata fields. It does not execute vendor code, query a tenant, or require the gateway to run. Private observation provenance retains source filenames and offsets while omitting environment URLs and capture data. End users use the bundled catalog; the source research directory is not required.
