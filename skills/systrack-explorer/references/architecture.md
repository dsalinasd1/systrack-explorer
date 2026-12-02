# SysTrack architecture and data meaning

Reference basis: retained vendor-documentation research captured November 22, 2026. Confirm deployment and agent versions for a specific environment.

## Endpoint and central data

SysTrack agents collect telemetry on monitored endpoints. Current product documentation identifies SQLite endpoint databases. A subset of endpoint data is condensed and transmitted to the master or cloud tenant. Detailed individual application execution measurements can remain local while central datasets contain application usage and other summaries. [Product architecture](https://documentation.lakesidesoftware.com/docs/product-architecture), [Cloud data collection](https://documentation.lakesidesoftware.com/docs/faq-data-collection-through-systrack-cloud)

The endpoint and cloud datasets can therefore differ in detail, time resolution, freshness, and availability. The beta's API catalog records locality only where evidence supports it. A central response is not evidence that all detailed endpoint measurements have been uploaded.

Do not assume an endpoint database path, physical schema, retention period, or SQL dialect from a historical example. OS, agent version, enabled collections, and configured views matter. Use supported metadata and query interfaces; preserve physical-schema gaps when they are not exposed.

## Distinguish three meanings of view

| Term | Meaning |
|---|---|
| SQL view | A database object backed by a query; object type and definition need schema evidence |
| Configured endpoint view | A configured query whose selected endpoint results can feed central datasets |
| Dashboard | Query blocks, selectors, visualizations, and their bindings |

A `VU`, `RPT_`, or `LLM_` name is a discovery lead, not proof of physical object type or a valid access method. Two columns named `WGUID` do not prove a safe join; confirm their identity scope and row grain.

Dashboard labels can hide aggregations, embedded snapshots, or historical Notes. Inspect the saved query, inputs, filters, denominator, and returned grain before interpreting a displayed count as devices or users.

## Collection and freshness

Monitoring roles and configurations determine collection behavior. They are distinct from user access roles. Collection extensions can add measurements; configured views and condensation can make selected results available centrally. [Collection extensions](https://documentation.lakesidesoftware.com/documentation/docs/collection-extensions-overview), [Configured views](https://documentation.lakesidesoftware.com/docs/configure-views)

These stages require separate evidence:

```text
configuration assigned
→ agent received configuration
→ collection ran
→ view processed
→ data condensed and uploaded
→ expected central rows arrived
```

A command accepted or queued does not establish that the final dataset is ready. Record event time, collection time, upload time, and query observation time separately where available.

## Availability and scope

Inventory membership, an online indicator, command reachability, and a usable historical cache are different observations. Offline devices may have historical data; a timeout leaves current state unknown. Preserve observation time and the actual returned record time.

Cloud/on-premises deployments, tenant databases, endpoint databases, CommunityData reporting, and optional external providers are separate scopes. Explorer does not assume the gateway's historical Demo or CommunityData schemas apply to a newly connected tenant.
