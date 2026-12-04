---
name: workhub-metrics
description: Connect one business flow's numbers in Workhub from inside a Workhub session: find the flow's Mixpanel reports, Elasticsearch logs and MoEngage campaigns with your MCP tools, then write metrics, log sources, people sources and a view into the profile's metrics file (it shows in Health → Metrics; the user sees it under Settings → Profiles → (profile) → Screens → Health → Metrics file), so the flow shows on one screen. Trigger: "connect the <flow> of Mixpanel with Elastic and MoEngage", "add a metric to Workhub", "make a view of <flow>", "watch the numbers of <flow>", "conectá el flujo de <flow>", "armá una vista de <flow>", "agregá métricas".
---

# Workhub metrics file

Each profile has one **metrics file** (format `workhub.metrics`, full reference in
`docs/user-guide/metrics.md` of the Workhub repository). It lists `metrics` (one daily number each),
`logs` (Elasticsearch log sources that explain a day), `users` (where one person is looked up) and
`views` (one per business flow: its metrics and logs on one screen). Workhub reads the numbers
itself, on a budget; you only write **what** to read.

## When to use

- The user names a flow and wants its Mixpanel, Elastic and MoEngage numbers together in Workhub.
- The user asks to add, change or remove a metric, a log source or a view.

## Tools

With the `workhub` MCP tools, use `metrics_get` and `metrics_save`. Without them, the same calls go
to the control endpoint (see [Endpoint fallback](#endpoint-fallback)). Outside a Workhub session
(no `WORKHUB_SESSION`), say so and stop.

- `metrics_get` → `{ profileId, document | null, connections: [{ id, provider, label, signsIn }], limits, budget: { <connectionId>: { perHour } }, enabled }`.
  `enabled: false`: the Health screen is off; tell the user to turn it on (Settings → Profiles → Screens).
  The file is the one of the session's profile: `document: null` in a profile the user does not
  watch means the session runs in the wrong profile; say so instead of starting a new file.
  `signsIn: true`: the connection reads as the user's own account, which changes what works
  (see [Connections that sign in](#connections-that-sign-in)).
- `metrics_save` → body `{ metrics?, logs?, users?, views?, remove?: { metrics?, logs?, users?, views? } }`.
  Each item is added, or **replaces whole** the stored one with the same `id` (`users`: same
  `type` and `connection`; remove them as `"type|connection"`). The file is validated as a whole,
  and every connection an item names must exist with the right provider. Answer
  `{ ok, added, replaced, removed, metrics }`, or `ok: false` with `error` and `errors` naming the
  fields: fix those and send again. It applies at once; the user can revert it in **Changes by agents**.

## Steps

1. **`metrics_get`.** Note the connection ids per provider (`mixpanel`, `moengage`, `elastic-apm`),
   the ids already in the file (never duplicate one; reuse it in the view) and the budget.
   No connection for a source: tell the user to add it in Settings → Profiles → (profile) → Screens → Health, on the page of that source (Elastic (ELK), Mixpanel or MoEngage), or in Settings → Connections; skip that source.
2. **Discover, with as few MCP calls as possible**, one flow at a time:
   - **Mixpanel**: `Search-Entities` with the flow's name (dashboards, insights, funnels) → the
     best dashboard → `Get-Dashboard` with `include_layout` to get its report ids → one
     `mixpanel.report` metric per report that matters (`bookmarkId`; `series`, `segment`,
     `as: "rate"` for a percentage). Custom or merged events only work through a report. Use
     `mixpanel.event` (`event`, `count`) for a plain event and `mixpanel.funnel` (`funnelId`) for a
     saved funnel only when no report covers it.
     Look at a report's answer before using it (`Get-Report` with `skip_results: false`, once per
     report you keep): a table with a `date` column is a number per day and fits a
     `mixpanel.report` (a funnel saved as a trend gives its conversion per day: `as: "rate"`); a
     table with `step` and `count` columns is a funnel by steps, which is not a metric: put its id
     in the view's `peopleFunnel.savedReports` (a board with several funnels: list them all, each
     with a `label`). Report ids are written as text (`"5550123"`), in `bookmarkId`, `savedReport`
     and `savedReports` alike: a JSON number is refused. `series` is the exact name of the table in that
     answer, letter included (`"B. Card Error [Total Events]"`); it breaks when the report's owner
     reorders it, so for a plain event prefer `mixpanel.event`.
   - **Elasticsearch**: `list_indices` (pattern of the flow's services) → `get_mappings` of one
     index → **one** `search` with `size` 1–3 to see real field names. Then a log source
     (`index`, `query`, `timeField`, `levelField`, `groupField`, `userField`) and one
     `elastic.count` metric for the errors of the flow's services
     (`"query": "service.name:(shop-api OR shop-worker) AND log.level:error"`, `direction: "upIsBad"`).
     `list_indices` refused: one `search` with `size: 0`, a range of an hour and a `terms`
     aggregation on `data_stream.dataset` or `service.name` names what is there.
     A service whose lines are raw text (a container log holding JSON as text, no `log.level`):
     count with phrases on the text field (`message:"level ERROR" AND message:"payment gateway"`),
     one metric per failure the user names (a provider that fails, a step that times out), and check
     the phrases with **one** `filters` aggregation over a day before saving. Such a log source has
     no `groupField` unless a keyword field fits (the container, the pod).
   - **MoEngage**: the campaign ids of the flow (one `moengage.campaign` metric per campaign and
     stat: `campaignId`, `stat` as MoEngage names it). No MoEngage tool: ask the user for the ids;
     do not guess. A campaign's `sent` metric usually goes in the view's `markers`, not in its cells.
     A chart of a MoEngage analytics dashboard is a `moengage.chart` metric (`dashboardId`,
     `chartId`, `series`: a funnel's step number or a behavior chart's letter, `over` for a
     conversion rate between two steps) when the chart is by day; look at its rows once with
     `get_chart_data` to see its steps and that `granularity` is a day (`2026/10/14`), not a week
     (`2026-10-04`), an hour or `entire`.
   - **People**: `users` with `{ "type": "mixpanel.user", "connection": <mixpanel id> }`. When the
     logs know a person by another id than Mixpanel's distinct id, set `idFrom` (a Mixpanel profile
     property) on the log source (it needs `userField`) or on a `moengage.user` source.
3. **One view per flow**: `{ "id", "label", "description"?, "group"?, "link"?, "metrics": [ids in reading order], "logs"?: [ids], "flowMap"?, "funnel"?, "markers"?, "summary"? }`.
   Always set `group` (≤60, a domain such as "Payments" or "Onboarding"): the user will have many views and
   Health → Metrics lists them under their group, reusing the groups already in the file.
   Make it readable for product and marketing people: give each metric a plain `description` (≤200)
   and, when the user knows it, a `goal` (`{ "min"?, "max"? }`, rates in points). `funnel.steps`
   (2–8 metric ids of any source, with `label`s) lines the flow up; `funnel.reasons`
   (`{ step ≥2, metric: an elastic.count or mixpanel.event id, by: one of its breakdowns, labels?, pass? }`)
   names the split that explains a drop (`pass`: the raw value that is not a loss, such as an approved check); `markers` (≤5 ids, typically a campaign's `sent` metric)
   marks the days a campaign went out. `peopleFunnel` (`{ connection: a Mixpanel one, steps?: [{ event, label? }] (2–8), windowDays?: 1–90 (7), savedReport?: a saved funnel report's id, or savedReports?: [{ id, label? }] (≤12) for several }`)
   adds the funnel of the same people over a range, as Mixpanel draws it; a `funnel` with two or more `mixpanel.event` steps of one connection gets it with no block.
   It only works on a connection that signs in with the user's Mixpanel account, and is read when the user opens its tab. `summary` (≤500) is the sentence the view's summary card says, in the user's language,
   with placeholders: `{day}`, `{<metricId>}`, `{<metricId>:delta}` ("22 % less"), `{<metricId>:typical}`, `{<metricId>:per100}`
   ("24 out of 100", rates only), `{<metricId>:goal}` ("within/below/above the goal"), `{reason}` and `{reason:share}` (needs `funnel.reasons`);
   unknown ids or modifiers are refused. Example: `"{day}, {orders} orders, {orders:delta} than a typical day; top reason: {reason}."`
   Without it the card shows short insight rows. On a log source, `story` (`"Asked {request.amount} → {result.reason}"`),
   `valueLabels` and `fieldLabels` turn log lines into sentences; `messageField` may be a list.
4. **`metrics_save`** with the new items and the view in one call. Tell the user what was added,
   that the first read imports past days within the hourly budget, and where it shows (Health → Metrics).
5. Optional: with the workhub-flow-map skill, draw the flow and put `{ "type": "metric", "id": "<id>" }`
   on its parts; set the view's `flowMap` to that map's id.

## Connections that sign in

A connection with `signsIn: true` reads through the vendor's hosted MCP server as the user. It
needs no key, and it does not do everything a key does:

| | With `signsIn: true` | With a key or service account |
|---|---|---|
| `mixpanel.event`, `mixpanel.report` | Yes; events are read up to 20 per request | Yes |
| `mixpanel.funnel` | No: use a `mixpanel.report` of the funnel saved as a trend, or `peopleFunnel` | Yes |
| Splits (`breakdowns`, `funnel.reasons` on a Mixpanel metric) | A `mixpanel.event` by its event properties (one request per property when the user opens a day); not a report | Yes |
| `peopleFunnel` | Yes | No |
| `moengage.campaign` | One-time campaigns only: the total goes on the day it was sent | Any campaign, per day |
| `moengage.chart` (a dashboard chart by day) | Yes | No |
| MoEngage `stat` | `sent`, `attempted`, `failed`, `click`, `impression`, `open`, `delivery_rate`, `ctr` (`count: "unique"` reads `unique_<stat>`); a statistic the channel lacks reads 0 (`delivered` on a push) | The names of MoEngage's campaign report |
| `moengage.user` (People) | No | Yes, with a Data API key |

`elastic.count` and log sources do not depend on it.

## Example

```json
{
  "metrics": [
    { "id": "checkout.completed", "label": "Checkouts", "connection": "analytics",
      "query": { "type": "mixpanel.report", "bookmarkId": "5550123", "series": "Checkout Completed" } },
    { "id": "checkout.errors", "label": "Checkout errors", "connection": "elastic", "direction": "upIsBad",
      "query": { "type": "elastic.count", "index": "logs-shop-*", "query": "service.name:shop-api AND log.level:error" },
      "logs": ["shop-api"] },
    { "id": "checkout.push.sent", "label": "Order push sent", "connection": "engage",
      "query": { "type": "moengage.campaign", "campaignId": "cmp-123", "stat": "sent" } }
  ],
  "logs": [
    { "id": "shop-api", "label": "shop-api logs", "connection": "elastic", "index": "logs-shop-*",
      "query": "service.name:shop-api", "levelField": "log.level", "groupField": "error.type", "userField": "user.id" }
  ],
  "users": [{ "type": "mixpanel.user", "connection": "analytics" }],
  "views": [
    { "id": "checkout", "label": "Checkout", "group": "Payments", "description": "From the cart to the order push.",
      "metrics": ["checkout.completed", "checkout.errors"], "logs": ["shop-api"], "markers": ["checkout.push.sent"] }
  ]
}
```

Ids use letters, digits, `-`, `_`, `.`. A `ratio` (`numerator`, `denominator`: two metric ids, no
`connection`) gives a percentage between two metrics; `"over100": true` when it can pass 100.

## Request discipline

Sources allow few queries; the user pays for every one.

- One dashboard or flow at a time. Never loop over every report, event, index or campaign.
- Each metric costs about one vendor request per refresh against its connection's hourly budget
  (`budget` in `metrics_get`; Mixpanel about 50–60 an hour per connection). A Mixpanel connection
  that signs in reads up to 20 `mixpanel.event` metrics in one request, and every series of one
  saved report (`mixpanel.report` with the same `bookmarkId`) in one: prefer those to many separate
  reports. Prefer few metrics: at most 10 per view, only the ones the user would act on.
- Workhub keeps the days it read and asks again only for days still open: do not query the sources
  to "check" a metric after saving; the Metrics tab shows its state.

## Never

- Secrets, tokens, API keys or connection settings in the file or in your answer.
- Customer data: no person ids, emails, names, values from log lines or profiles. Only names of
  events, reports, indices, fields, and campaign ids.
- Changing or removing items the user did not ask about.

## Endpoint fallback

The session has `WORKHUB_SESSION`, `WORKHUB_SESSION_TOKEN` (send it as `X-Workhub-Token`, never
print it) and either `WORKHUB_SOCKET` (macOS, Linux) or `WORKHUB_URL` and `WORKHUB_TOKEN` (Windows).

```sh
W() {
  local t=(-H "X-Workhub-Token: $WORKHUB_SESSION_TOKEN")
  if [ -n "$WORKHUB_URL" ]; then
    local a=() x; for x in "$@"; do a+=("${x/http:\/\/workhub/$WORKHUB_URL}"); done
    curl -s -H "Authorization: Bearer $WORKHUB_TOKEN" "${t[@]}" "${a[@]}"
  else curl -s --unix-socket "$WORKHUB_SOCKET" "${t[@]}" "$@"; fi
}
W "http://workhub/v1/metrics?session=$WORKHUB_SESSION"
W -X POST http://workhub/v1/metrics -H 'content-type: application/json' --data-binary @change.json
```

`401`: no or wrong session token. `403`: a read-only (reviewer) session. `413`: the request is over
256 KB; send fewer items at a time.
