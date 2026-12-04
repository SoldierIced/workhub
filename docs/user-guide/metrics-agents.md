# Let an agent set up metrics

An agent running in a Workhub session can fill the profile's [metrics file](metrics.md) for you: it
finds a flow's reports, logs and campaigns with its own tools (a Mixpanel, Elasticsearch or MoEngage
MCP server) and writes the metrics, log sources and a **view** of that flow through Workhub, so the
flow's numbers show together in **Health → Metrics**.

Ask it in plain words, for example:

> Connect the checkout flow of Mixpanel with the same flow in the Elastic logs and MoEngage.

> Add the "Checkout Completed" report to Workhub and make a view of checkout.

## What you need

- The **Health** screen on for the profile (**Settings → Profiles → (profile) → Screens**; its **Metrics file** page shows what the agent saved).
- A connection per source: Mixpanel and MoEngage on their pages of **Settings → Profiles → (profile) →
  Screens → Health** (also under **Settings → Connections → Metric sources**), Elasticsearch on the
  **Elastic (ELK)** page (a Health connection). The agent sees each connection's id, provider
  and label only, never its settings or key, and can only name connections that exist.
- The `workhub-metrics` skill (**Settings → Agents → Workhub tools → Install**; turning Health on
  offers it) and, for discovery, the agent's own MCP servers for the sources. Without a MoEngage
  tool the agent asks you for the campaign ids.

## What the agent does

1. Reads the file and the connections (`metrics_get`, or `GET /v1/metrics`).
2. Looks up one flow, with few calls: the flow's Mixpanel dashboard and its saved reports, one
   Elasticsearch index with its fields, the flow's MoEngage campaigns.
3. Writes a few metrics (about ten per view at most), the log sources that explain them, where a
   person is looked up, and one view of the flow (`metrics_save`, or `POST /v1/metrics`). Items are
   added or replaced by id; the rest of the file stays as it is.
4. Optionally draws a [flow map](flow-maps.md) of the flow with those metrics on its parts.

Workhub checks the whole file before it is stored, as an import from Settings does, and refuses it
with the fields to fix. The file holds names only (events, reports, indices, fields, campaign ids):
no keys, no customer data, no values read from logs.

## Undo

The change applies at once and shows in **Changes by agents** (Home, or the sidebar) as *Metrics
file*, with each metric, log source or view the agent added, changed or removed. **Revert** puts
those items back as they were; it is refused when you changed one of them since. Your own later
items stay. A file the agent created is removed, unless you added to it.

## Cost

Each metric is about one request to its source per refresh, inside each connection's hourly budget
(see [How often the sources are asked](metrics.md#how-often-the-sources-are-asked)). The agent is
told to keep views small and to look up one flow at a time.
