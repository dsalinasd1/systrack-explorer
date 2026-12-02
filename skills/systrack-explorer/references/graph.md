# Reference graph and tenant observations

Explorer has two knowledge layers:

1. The **reference graph** in the installed package describes known SysTrack capabilities and evidence.
2. The **environment graph** in private state records observations for a particular tenant and discovery run.

Use both. The reference describes possible access paths; the environment observations establish which were actually checked, when, and with what result.

## Look up a capability

Search `catalog search TERM`, inspect the returned entry with `catalog show ID`, and use `graph neighbors ID` for related nodes. IDs are stable reference identifiers. Do not invent an ID or reconstruct a route from a title.

`catalog/capabilities.json` contains the capability records, `catalog/graph.json` contains nodes and typed edges, and `catalog/coverage.json` records release coverage and limitations. A relationship may identify an API operation, credential, data location, capability family, or evidence source. Read its type and attached evidence before drawing a conclusion.

## Status dimensions

The full reference catalog is distributed, including all 14 vendor-designated internal-only entries. Those entries are available for inspection and planning. `observed-private` describes an API observed in native application implementation without a verified supported integration contract; it is not a classification of customer data or a confidentiality claim. `internalOnly` preserves the vendor documentation's designation. Neither label hides catalog entries.

| Dimension | Meaning |
|---|---|
| Documented | An identified source describes the operation |
| Observed-private | Retained client or request evidence reveals a possible surface |
| Internal only | The reference limits intended integration use |
| Implemented | Explorer contains an adapter for the operation |
| Runtime verified | A specified request/result was checked in a particular environment |
| Authorized now | The current user/task and credential scope permit the intended action |

These dimensions are not a single maturity ladder. A documented internal operation may remain unsuitable for external execution. An implemented adapter may fail for a particular tenant. Historical success is not current authorization.

Known capabilities remain in the graph when their availability or contract is incomplete. Keep unknown credential requirements, data locality, parameter constraints, and AI dependencies explicit. Do not fill gaps from similar-looking names.

## Data relationships

Declared foreign keys, observed SQL joins, dashboard bindings, and shared column names are different evidence types. Matching labels do not prove a join, and definition wiring does not validate returned data. Record grain, units, identity scope, event window, freshness, and coverage with tenant-derived relationships.

The beta ships reusable capability metadata. It does not install the prior research's Demo tenant schema or CommunityData snapshot as the connected customer's schema. Broader tenant metadata is a discovery task, with explicit limits when the supported interfaces do not expose it.

## Maintaining the graph

Retain the source URL or evidence reference, capture date, relevant version, and support label. New releases update reference knowledge; customer observations remain private and separately refreshable. Graph changes should pass integrity checks for unique IDs and valid edge endpoints. Keep AI-requiring capabilities identified so a direct SysTrack workflow does not unexpectedly invoke a separate AI service.
