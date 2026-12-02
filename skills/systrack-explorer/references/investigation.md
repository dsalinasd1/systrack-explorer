# Answering questions with SysTrack evidence

Start with the user's question, intended tenant, device or cohort, and incident/reporting time window. Read the relevant profile's readiness report. Use catalog search to find existing data paths before proposing new collection.

## Choose evidence

1. Find the metric or dataset and its source locality.
2. Confirm what each row measures, its units, time resolution, filters, and identifiers.
3. Check whether central data or a reviewed endpoint read provides the necessary detail.
4. Use a bounded sample to validate the expected response before drawing conclusions.
5. Preserve unavailable targets, stale measurements, and incomplete pages in the reported coverage.

Use `read --profile NAME --operation ID` only for a reviewed runtime operation. Parameter and query files are JSON objects supplied with `--params FILE` and `--query FILE`; consult the operation definition for supported fields. The beta does not accept arbitrary SQL or turn a cataloged private route into a callable operation.

## Avoid false conclusions

- A requested timestamp can differ from the timestamp of a returned cached record. Use the actual record time.
- Duplicate process observations can inflate aggregates. Confirm process identity and row grain before summing.
- Application working sets can share memory pages; their sum does not prove private committed memory.
- Zero returned rows can reflect filters, missing collection, permission limits, pagination, or retention.
- An online inventory indicator does not establish present command reachability.
- A dashboard total can represent installs, samples, or per-tenant maxima rather than distinct devices.
- Correlated sensors or process growth identify a hypothesis; they do not by themselves establish root cause.

These are interpretation rules, not claims that a particular tenant has those issues.

## Report an answer

Lead with the supported finding. Include the minimum context needed to interpret it: tenant/profile, time window, actual observation time, source locality, sample/cohort coverage, and material gaps. Link the relevant reference entry or private evidence artifact when available. Separate observations from inference and from proposed next steps.

If a needed capability has no beta adapter, identify the exact catalog entry and missing execution support. Explain which additional evidence would resolve the question. Never substitute synthetic demo results for live data.
