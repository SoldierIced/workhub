# Metric sources

Workhub can read **daily numbers** from tools outside your code: an event or a funnel in Mixpanel,
a statistic of a campaign in MoEngage, or a count of documents in Elasticsearch. It shows them in
[Health](health.md), scores them with the same alert rules as the rest of Health, and can put them
on a [flow map](flow-maps.md) next to the services that produce them.

Workhub knows nothing about your product. **Which** numbers to read is named in a file you write
and import per profile (the *metrics file*); the app only knows how to ask each source for "one
number per day". Event names, campaign ids and index names stay in your data folder.

| Step | Where |
|---|---|
| 1. Connect a source | **Settings → Profiles → (profile) → Screens → Health → Mixpanel** or **MoEngage** (the same forms are in **Settings → Connections → Metric sources**) |
| 2. Import a metrics file | **Settings → Profiles → (profile) → Screens → Health → Metrics file** |
| 3. Read the numbers | **Health → Metrics**, **Health → Alerts**, a flow map |

Metrics are read only for profiles with the **Health** screen on.

## 1. Connect a source

Let an agent set it up: [Let an agent set up metrics](metrics-agents.md).

Under a profile, **Health** opens into pages: **General**, **Elastic (ELK)**, **Mixpanel**, **MoEngage**
and **Metrics file**. A source's page lists, in this order, its connections (with **Connect Mixpanel** or
**Connect MoEngage**), the metrics of the profile's file that read from it (with each row's error, such
as the connection the metric names not existing), the file's log sources (Elastic) or people sources
(Mixpanel, MoEngage), and how to add more metrics. Ratios, which read no source, and the file's views are
on **Metrics file**. The same connections are listed, with the same forms, in **Settings → Connections →
Metric sources**, which also shows the ones no profile's file names yet. Each
connection has a name, an **Id** (the metrics file names the connection by it; left empty it is made
from the name, it cannot be the id of another connection, and it cannot be changed after the first
save) and:

| Source | Fields | Signs in with |
|---|---|---|
| **Mixpanel** | **Sign in with** (**Service account** or **Sign in with Mixpanel**), **Region** (United States, Europe or India), **Project id**; with a service account also **Service account user name** and **Service account secret** | A service account: HTTP Basic with its user name and secret. Create it in Mixpanel under Organization settings → Service accounts (Owner or Admin only), with read access to the project. No service account? [Sign in with Mixpanel](metrics-mixpanel-signin.md) reads as your own Mixpanel user (events, daily saved reports and a person's events per hour; no saved funnels, splits or profiles). |
| **MoEngage** | **Sign in with** (**Workspace id and key** or **Sign in with MoEngage**); with a key also **API host** of your data centre (`https://api-01.moengage.com` when you sign in at `dashboard-01.moengage.com`, and so on), **Workspace ID**, **Campaign report API key** | HTTP Basic: the workspace ID and the legacy key named *Campaign report/Business events/Custom templates/Catalog API/Inform Report* (auth type Basic Auth (Legacy)), from Settings → Account → API keys. The Data key and keys made with **+ Create new key** are refused (HTTP 401) by the campaign statistics API. No key? [Sign in with MoEngage](metrics-moengage-signin.md) reads as your own MoEngage user (a one-time campaign's total on the day it was sent; no daily numbers of periodic or triggered campaigns). |
| **Elasticsearch** | Nothing new: a metric names a **Health (Elasticsearch)** connection you already have | That connection's own key or user |

**Test** signs in with what the form holds and says whether the source accepted it. The secret goes
to Workhub's encrypted secret store, never to the settings file. Use a read-only account or key:
Workhub only reads.

**Refresh every** (15 minutes to 24 hours, 1 hour by default) is how often Workhub asks the source
again for the days that are still open. Elasticsearch counts are read every 30 minutes.

## 2. The metrics file

A JSON file, at most 200 metrics and 1 MB. **Import file…**, **Paste JSON** or drop a `.json` on
the box; **Export** saves the stored one; **Remove file** stops the reads (the numbers already
stored stay on disk and age out). A file with a mistake is not imported and the screen lists what
to fix. The section also shows a small example to copy; a longer one is in
[`docs/examples/metrics/shop.json`](../examples/metrics/shop.json).

```json
{
  "format": "workhub.metrics",
  "version": 1,
  "metrics": [
    {
      "id": "checkout.completed",
      "label": "Checkout completed",
      "connection": "analytics",
      "query": { "type": "mixpanel.event", "event": "Checkout Completed", "count": "total" }
    },
    {
      "id": "order.push.delivered",
      "label": "Order push delivered",
      "connection": "engage",
      "query": { "type": "moengage.campaign", "campaignId": "order-confirmed", "stat": "delivered" }
    },
    {
      "id": "order.push.reach",
      "label": "Order pushes per order",
      "query": { "type": "ratio", "numerator": "order.push.delivered", "denominator": "checkout.completed", "over100": true }
    }
  ]
}
```

Each metric has:

| Field | Meaning |
|---|---|
| `id` | Its name in the file, in alert rules and on flow maps. Unique in the file. |
| `label` | What the screens show. |
| `description` | Up to 200 characters: what the number means, in plain words, for people who did not set it up ("Orders people finished in the app"). Optional. |
| `goal` | Where the number should be: `{ "min": 400 }`, `{ "max": 5 }` or both (`min` not above `max`). A count in its own unit, a rate in percent points. It gives the metric its [traffic light](#traffic-lights). Optional. |
| `connection` | The **Id** of the connection it is read from. The Metrics section of the profile lists the ids you can write, the Health (Elasticsearch) connections included. A `ratio` has none. |
| `query` | What to read; see the table below. |
| `direction` | `downIsBad` (default: only drops alert, as for sign-ups) or `upIsBad` (only rises alert, as for refunds). |
| `expectDaily` | `true`: a day without data is itself an alert ("missing data"), raised a day after the number stops coming or after the reads of its source start to fail. Days the app was closed or asleep do not count. |
| `link` | A web address the screens open for this metric (a board, a report). |
| `lagDays` | 1 to 4. How many days must pass before a day is scored by the alert rules. Default 1 (yesterday is scored today); 3 for a funnel, because people finish a funnel days later. |
| `settleDays` | 1 to 45. For how many days after it ended a day is asked again, because sources keep correcting recent days. Default 3; 14 for a funnel. |
| `environments` | Health environment ids (at least one). On a flow map the metric only shows when the map is read for one of them. Every environment when left out. |
| `breakdowns` | Up to 5 ways to split a day when you [look into it](#look-into-a-day): Mixpanel properties for a `mixpanel.event` (`$os`, `$app_version_string`), Elasticsearch fields for an `elastic.count` (`service.name`). A funnel is always split by its steps and a campaign by its platforms and failure reasons, without this field. |
| `logs` | Up to 5 ids of the file's [log sources](#log-sources-and-people) shown when you look into a day: what they held that day and who they were about. |

| `query.type` | Fields | The daily number |
|---|---|---|
| `mixpanel.event` | `event`; `count`: `total` (default) or `unique` | How many times the event happened, or how many distinct users did it |
| `mixpanel.funnel` | `funnelId` (the number in the saved funnel's address) | The funnel's overall conversion, as a percentage |
| `mixpanel.report` | `bookmarkId`; optional `series`, `segment`, `as` (see [Saved Mixpanel reports](#saved-mixpanel-reports)) | One series of a saved Insights report, as the report computes it |
| `moengage.campaign` | `campaignId`, `stat` (as the vendor names it: `delivered`, `sent`, `click`…), `count`: `total` or `unique`, optional `platform` | That statistic of the campaign, summed over platforms unless one is named |
| `moengage.chart` | `dashboardId` and `chartId` (the 24 characters in the dashboard's and the chart's address), optional `series` (a funnel's step number such as `"3"`, or a behavior chart's letter such as `"B"`; the last step or `A` when unset) and `over` (another step or letter) | One series of a chart of a MoEngage analytics dashboard, as the chart is saved (its own events and period). With `over` it is `series` as a percentage of `over`: a conversion rate. The chart must be by day: one by week, by hour or with one total is refused, and the metric says which. Only with a MoEngage connection that signs in. Every metric of one chart is read with one request |
| `elastic.count` | `index`, `query` (a query string, `*` by default), `timeField` (`@timestamp` by default) | Documents matching the query that day |
| `ratio` | `numerator`, `denominator` (two other metric ids of the file), `over100` | Numerator as a percentage of the denominator, day by day. This is how numbers from **different sources** are related: pushes delivered per order created, orders in the logs per checkout event. |

### Saved Mixpanel reports

Mixpanel dashboards are made of saved **Insights reports**. A `mixpanel.report` metric reads one of
them as it is saved: its events, filters, formulas and breakdown. It is also the way to read a
**custom event** (a merged event made in Lexicon): the segmentation query behind `mixpanel.event`
cannot read a custom event by name, but a report built on it can.

```json
{
  "id": "checkout.report",
  "label": "Checkout conversion (report)",
  "connection": "analytics",
  "query": { "type": "mixpanel.report", "bookmarkId": "5550123", "series": "Checkout conversion", "segment": "$overall", "as": "rate" }
}
```

| Field | Meaning |
|---|---|
| `bookmarkId` | The report's number: in its address after `report-` (`editor-card-id="report-5550123"` on a board) or after `#report/`. |
| `series` | The series of the report to read, by the name the report shows (an event, a formula). The first series when left out. |
| `segment` | One value of the report's breakdown (`iOS`). When left out: the report's overall line (`$overall`) when it has one, otherwise the sum of its segments. A report broken down two ways is not supported. |
| `as` | `count` (default) or `rate`: the report already gives a percentage (a formula such as `B / A * 100`), so it is scored in points like a funnel. A `rate` report with a breakdown and no overall line needs a `segment`, since percentages do not add up. |

The report must be **by day**: a report by hour, week or month is refused with that message. The
report's own date range decides which days come back, and Workhub keeps the ones it asked for: a
report over the last 30 days imports 30 days on its first read, not 45. A report is read in **one
query** per refresh, whatever its range. It counts each day from that day's events, so it stays
open like a count (`settleDays` 3, `lagDays` 1, even as a `rate`); set them on the metric when the
report needs longer, such as a conversion with a window of several days. Splits (`breakdowns`) are
not offered for a report. An unknown `series` or `segment` is an error that lists the names the
report has.

### Log sources and people

Two more lists, both optional, make a day and a person easier to look into:

```json
{
  "logs": [
    {
      "id": "backend-errors",
      "label": "Backend errors",
      "connection": "elastic",
      "index": "logs-shop-*",
      "query": "log.level:error",
      "levelField": "log.level",
      "groupField": "error.type",
      "userField": "user.id",
      "fields": ["service.name", "trace.id"]
    }
  ],
  "users": [
    { "type": "mixpanel.user", "connection": "analytics", "label": "App events" },
    { "type": "moengage.user", "connection": "engage-data", "label": "Campaign profile" }
  ]
}
```

A **log source** is a set of Elasticsearch documents that explains what happened, read from a
Health (Elasticsearch) connection: `index` and `query` (query string, `*` by default) choose the
documents, `timeField` (`@timestamp`) dates them, `messageField` (`message`) is the text shown (or a
list of fields, `["error.message", "message"]`, of which the first one a document has is shown),
`levelField` tells errors from warnings, `groupField` is what a day's documents are grouped by (an
error type, a service), `userField` names the person a document is about and `fields` (up to 10)
are shown with each of a person's documents. `groupField` and `userField` must be keyword fields (ones Elasticsearch can group by, such as `error.type` or `user.id`, not a full-text `message`); a split field of an `elastic.count` too. A metric names the log sources to show with its
`logs`; every log source with a `userField` is also searched when a person is looked up.

A person's documents can be **told as a story** instead of shown as raw log lines:

```json
{
  "id": "backend-errors",
  "label": "Backend errors",
  "connection": "elastic",
  "index": "logs-shop-*",
  "userField": "user.id",
  "groupField": "error.type",
  "messageField": ["error.message", "message"],
  "story": "Payment of {order.amount} stopped: {error.type}",
  "valueLabels": { "error.type": { "TimeoutError": "the bank did not answer", "CardDeclined": "the card was declined" } },
  "fieldLabels": { "service.name": "Service", "trace.id": "Trace" }
}
```

| Field | Meaning |
|---|---|
| `story` | Up to 200 characters with `{field}` placeholders (up to 10). Each document of a person is titled with it: `Payment of 42.50 stopped: the bank did not answer`, and its raw line moves to the entry's detail. A field the document lacks shows `—`; a document that has none of them is titled by its message. |
| `valueLabels` | Per field (up to 10), how up to 30 of its values are shown: in the story, in a day's groups (a group of `error.type` named `TimeoutError` reads *the bank did not answer*) and in the fields shown with a person's documents. |
| `fieldLabels` | How the fields shown with a person's documents are named on screen (`trace.id` → *Trace*). |

A **user source** is where a person is looked up by id: `mixpanel.user` lists their Mixpanel events
(the activity stream) and profile; `moengage.user` shows their MoEngage profile (MoEngage has no API
for one person's campaign history). MoEngage's person API must be enabled for the workspace by
MoEngage support and needs a **Data API key with the Get User scope**, which is not the campaign
report key: connect MoEngage a second time with that key (here `engage-data`) and name that
connection. The id typed is the same in every source: Mixpanel's distinct id, MoEngage's customer
id, the value of `userField`, unless the source says `idFrom`.

**When the sources know a person by different ids** (Mixpanel by a device or distinct id, the
backend logs by a customer number), a log source or a `moengage.user` source can say
`"idFrom": "<property>"`: it is then asked with the value of that property in Mixpanel, not with the
id typed. The value is taken from the person's **profile** when it has the property; otherwise from
the person's **newest event in the range looked up** that carries it as an event property (an id
your app only sends with a few events, such as an account UUID). `$distinct_id` takes the profile's
distinct id. It needs a `mixpanel.user` source in `users` (the first one is used), and a log source
with `idFrom` needs a `userField`.

```json
{
  "logs": [{ "id": "backend-errors", "label": "Backend errors", "connection": "elastic", "index": "logs-shop-*", "userField": "user.id", "idFrom": "customer_id" }],
  "users": [
    { "type": "mixpanel.user", "connection": "analytics" },
    { "type": "moengage.user", "connection": "engage-data", "idFrom": "$distinct_id" }
  ]
}
```

The lookup then reads Mixpanel first (the profile and the events it reads anyway) and the other
sources after it, at no extra query. Each of those sources says where its id came from ("from
profile", or "from event" with the event's name). When neither the profile nor the events of the
range have the property, or Mixpanel could not be read, that source is not asked and says so; the
other sources still answer. A longer range finds an id that is only on rare events more often. The
id found is only used for that lookup: it is not shown, kept or stored.

### Views

A metrics file can group what belongs to one business flow, so the numbers of Mixpanel, MoEngage and
Elasticsearch of that flow are seen together. A view reads nothing of its own: it costs no query.

```json
{
  "views": [
    {
      "id": "checkout",
      "label": "Checkout",
      "description": "From the cart to the order confirmation push.",
      "group": "Payments",
      "link": "https://example.com/boards/checkout",
      "metrics": ["checkout.completed", "checkout.report", "orders.created", "order.push.delivered"],
      "logs": ["backend-errors"],
      "flowMap": "checkout"
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `id` | Its name in the file. Unique among the views. |
| `label` | What the screens show. |
| `description` | Up to 300 characters. Optional. |
| `group` | Up to 60 characters. The heading the view is listed under in Health → Metrics (a domain or a team, like a flow map's `group`); views without one are listed last. Optional. |
| `link` | A web address for the flow (a board). Optional. |
| `metrics` | 1 to 30 metric ids of the file, in the order shown. |
| `logs` | Up to 10 log source ids of the file. Optional. |
| `flowMap` | The id of a flow map of the profile that draws the flow. Optional. |
| `funnel` | The flow as steps people go through, from metrics of any source; see [Funnels across sources](#funnels-across-sources). Optional. |
| `markers` | Up to 5 metric ids drawn as markers on the view's charts: a marker on each day the metric has a value above 0. Typically a campaign's `sent` statistic, so a jump the day a campaign went out explains itself. Optional. |

| `summary` | Up to 500 characters. The sentence the view's summary card says, written in your language, with placeholders filled from the numbers on screen (see [The summary sentence](#the-summary-sentence)). Without it the card shows three or four short insight rows. Optional. |

A file has at most 20 views. A view that names a metric or log source the file does not have is
refused on import.

#### The summary sentence

A view's `summary` is one or two sentences in your own language. Each `{placeholder}` becomes the
number or words it names for the range the card shows (Yesterday or Last 7 days); numbers are bold.

| Placeholder | Becomes |
|---|---|
| `{day}` | "Yesterday", the weekday and date when the last complete day is not yesterday, or "In the last 7 days". |
| `{metricId}` | The metric's value for the range: a count with thousands separators (`12,345`), a rate with `%`. |
| `{metricId:delta}` | The change against a typical day (the 7 days before for a week) in words: "22 % less", "4 pts more", "the same". Shown in the danger color when the move is bad for that metric. |
| `{metricId:typical}` | The typical value it is compared with. |
| `{metricId:per100}` | A rate as "24 out of 100". |
| `{metricId:goal}` | "within the goal", "below the goal" or "above the goal"; nothing when the metric has no goal. |
| `{reason}` | The label of the main reason of the funnel's biggest drop (the value that went on, `pass`, is never a reason). |
| `{reason:share}` | Its share of what was lost, "77 %". |

Example: `"{day}, {orders.paid} orders were paid, {orders.paid:delta} than a typical day. {checkout.rate:per100} finished checkout, {checkout.rate:goal}, mostly because of {reason}."`

A metric id that is not in the file, an unknown `:modifier`, a stray `{...}` or `{reason}` without a
funnel with `reasons` is refused on import and listed. A placeholder with no number yet shows "—";
when more than half of them have none, the card shows its insight rows instead, like a view without
a `summary`. The rows use the metrics' labels without the view's own name or a "Prefix · " the
view's metrics share, without "(app)" or "(backend)", and copy as plain text like the sentence.

### Funnels across sources

A view's `funnel` lines up metrics of **different sources** as the steps a person goes through: an
app event in Mixpanel, a check in the backend logs, a push of a campaign. Each step is the metric's
daily number, so the screen can show how many made it from one step to the next. `reasons` say
which split explains the drop before a step: a split (`by`, one of the metric's `breakdowns`) of an
`elastic.count` or `mixpanel.event` metric, with human `labels` for its raw values.

```json
{
  "metrics": [
    { "id": "cart.checkout", "label": "Started checkout", "description": "People who pressed Pay in the app.", "goal": { "min": 500 },
      "connection": "analytics", "query": { "type": "mixpanel.event", "event": "Checkout Started" } },
    { "id": "payment.checked", "label": "Payment checks", "connection": "elastic", "breakdowns": ["payment.result"],
      "query": { "type": "elastic.count", "index": "logs-shop-*", "query": "event.action:payment_check" } },
    { "id": "order.confirmed", "label": "Order confirmed", "connection": "analytics", "goal": { "min": 400 },
      "query": { "type": "mixpanel.event", "event": "Order Confirmed" } },
    { "id": "promo.sent", "label": "Weekend promo sent", "connection": "engage",
      "query": { "type": "moengage.campaign", "campaignId": "weekend-promo", "stat": "sent" } }
  ],
  "views": [
    {
      "id": "checkout",
      "label": "Checkout",
      "metrics": ["cart.checkout", "payment.checked", "order.confirmed"],
      "funnel": {
        "steps": [
          { "metric": "cart.checkout", "label": "Pressed Pay" },
          { "metric": "payment.checked", "label": "Payment checked" },
          { "metric": "order.confirmed", "label": "Order confirmed" }
        ],
        "reasons": [
          { "step": 3, "metric": "payment.checked", "by": "payment.result", "labels": { "approved": "Approved", "declined": "Card declined", "timeout": "Bank did not answer" }, "pass": "approved" }
        ]
      },
      "markers": ["promo.sent"]
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `funnel.steps` | 2 to 8 steps in order: `metric` (an id of the file, each once) and an optional `label` (the metric's label otherwise). |
| `funnel.reasons` | Up to 4. `step` is the step (counted from 1, at least 2) whose drop from the step before it this explains; `metric` an `elastic.count` or `mixpanel.event` metric of the file; `by` one of its `breakdowns`; `labels` up to 30 raw values with the words to show; `pass` (optional) the raw value that is not a loss (an approved payment): the charts then split the total into went on and lost, and the lost by reason, and the summary never names it as a reason. |

A split drawn over 7, 30 or 90 days (stacked bars of "reasons per day") is **one query** of its
source, counted against the connection's hourly budget and kept in memory for 10 minutes; it shows
the 8 largest values and adds the rest up as *Other*. A campaign read with a key answers one day per
request, so its splits cover at most 14 days.

### People funnels

The funnel above adds up **daily totals** of different sources: it compares how much happened at
each step that day, not what the same people did. A **people funnel** answers the other question,
the way Mixpanel's own funnels do: of the people who did the first step, how many went on to the
next ones, in order, within a number of days.

| | Daily totals | People |
|---|---|---|
| Counts | Each step's number for the day, from its own source | The same people, step after step |
| Sources | Any: app events, backend counts, campaigns | App events of one Mixpanel connection |
| Period | Yesterday or the last 7 days | Yesterday, 7 or 30 complete days |
| Cost | Nothing: it uses the stored days | One request to Mixpanel when its tab is shown |

A view gets a people funnel in one of two ways:

- **With no change to the file.** A view whose `funnel` has at least two steps that are
  `mixpanel.event` metrics of the same connection gets one from those steps, in their order. Steps
  from other sources (a backend count, a campaign) are left out, and the screen names them.
- **With a `peopleFunnel` block**, to choose the events, the window or a saved report:

```json
{
  "id": "checkout",
  "label": "Checkout",
  "metrics": ["cart.checkout", "order.confirmed"],
  "peopleFunnel": {
    "connection": "analytics",
    "steps": [
      { "event": "Checkout Started", "label": "Pressed Pay" },
      { "event": "Plan Chosen", "label": "Chose a plan" },
      { "event": "Order Confirmed", "label": "Order confirmed" }
    ],
    "windowDays": 7,
    "savedReport": "1001"
  }
}
```

| Field | Meaning |
|---|---|
| `connection` | The Mixpanel connection that answers it. |
| `steps` | 2 to 8 events in order, each with an optional `label`. Without it, the steps are the view's `funnel` steps that are app events of that connection. |
| `windowDays` | Days a person has to finish the steps, 1 to 90. 7 when unset. |
| `savedReport` | The id of a saved Mixpanel **funnel** report (the number at the end of its address, after `#view/`). It is drawn with its own steps and the period it was saved with. |
| `savedReports` | Instead of `savedReport`, several of them (12 at most): `[{ "id": "1001", "label": "Registration" }, { "id": "1002" }]`. The **Saved report** tab then has a list to choose one; a report without a `label` is listed by its id. Each is read when it is chosen. |

The funnel card of the view then has tabs: **By people** (pick Yesterday, 7 days or 30 days),
**Daily totals** and, with `savedReport` or `savedReports`, **Saved report**. Each step shows the people who reached
it, its share of the step before and of the first step, and the people lost on the way. The card
opens on Daily totals; the tab you pick is remembered for that view on this computer.

What to know:

- A people funnel is read **only when its tab is shown**: one request of the connection's hourly
  budget, kept in memory for 10 minutes. Nothing of it is stored.
- The days are **complete days ending yesterday**. When the period is shorter than the window
  (yesterday with a window of 7 days), people who entered may still finish, so the last steps read
  low; the screen says so.
- It needs a connection that uses **Sign in with Mixpanel**
  ([how to sign in](metrics-mixpanel-signin.md)). A service account reads a funnel's conversion
  per day (a `mixpanel.funnel` metric) but cannot run a funnel from its steps over a period, and
  adding up its daily numbers would count the same person several times; with one, the file's
  `peopleFunnel` shows an explanation instead of numbers, and a funnel without the block gets no
  By people tab.
- Everyone is counted once (unique people), whatever `count` the metrics of the steps use.

### Traffic lights

Each metric gets a light for its last complete day, so the screen and a summary can say how it is
and why. It looks at the goal first, then at a typical day (the mean of the 7 days before):

| Light | When |
|---|---|
| **Bad** | Outside its `goal`; or, without a goal, 30 % worse than a typical day for a count, 5 points for a rate (worse is down unless `direction` is `upIsBad`). |
| **Watch** | Inside its goal but within 10 % of an end (2 points for a rate), or inside its goal while worse than a typical day; without a goal, 15 % (2 points) worse. |
| **Good** | Inside its goal and not worse than a typical day; without a goal, within those limits or better. |
| **Unknown** | No value that day, no earlier days to compare with and no goal, or a count too small to compare (below 20 both that day and on a typical day) without a goal. |

On screen the lights read **On track** (good), **Watch**, **Needs attention** (bad) and **Not enough
data** (unknown), always as a word beside an icon; a view's `markers` get none. How the view
dashboard, the funnel and reasons per day show them: [Health, The view dashboard](health.md#the-view-dashboard).

A count's day that was read and brought nothing is 0. The light uses only stored days: it asks no source.

A ratio is shown as a percentage. When it can pass 100 % by nature (pushes per order), say
`"over100": true`: the alert rules then treat it as a quantity instead of a rate, and the screen
stops warning that it went over.

Replacing the file keeps the stored days of the metrics whose query did not change. A metric whose
query or connection changed starts again, and its alert history is forgotten: the old numbers
measured something else. The same happens when a connection is edited to read something else (its
host, account, project or workspace, or its key).

## 3. Where the numbers show

**Health → Metrics** shows every metric as a cell (**Cards**) or as a row of a table (**List**).

| On a cell | What it is |
|---|---|
| The number | The last complete day. For a metric with a longer `lagDays` (a funnel: 3) it is the day that many days back, named by its date. In a view, the summary's **Last 7 days** makes it the last 7 complete days. |
| The change | That day against a **typical day**: the mean of the up to 7 stored days before it. A percentage for a count, points for a rate; green when the metric moved the good way, red the bad way. Not shown until there are earlier days. |
| The chart | The last 14 days, as bars, a line or an area (**⋯ → Chart**). |
| The traffic light | The last complete day against its goal and its typical day; and the open alerts (a click opens **Alerts**). |

A click on a cell opens its metric in a sheet at the right, over the page (the cell stays in place,
marked; another cell swaps the sheet, Escape closes it): the chart over **7**, **30** or **90 days** (all
that is kept), the typical day, **Today so far** (still counting, so partial), the lowest, highest
and average of the days shown, the possible causes of the day's move, what else moved, and when it
was read and why it could not be. Cells can be reordered by dragging, and **Ask Claude** leaves a
draft about the metric in a new chat. [Health → Metrics](health.md#metrics-as-cells) describes all
of it.

The pencil next to a metric's name (in its sheet, and in the table) renames it: Enter saves it,
Escape leaves it as it was. The new name is written to the profile's metrics file (**Export** gives
it back with the name changed); the id stays, so alert rules, alerts and flow maps that name the
metric keep working. The table shows the source, **Today (so far)**, **Yesterday**, the last 14
days, when it was read and its status.

### Look into a day

Open a metric's cell and click a day of its chart in the sheet (or reach it with the arrow keys and press Enter),
use **⋯ → Look into** on a cell or **Read the logs of that day** in its sheet (both open the last
complete day), or the calendar button of a row in **List** (it opens yesterday) to open that day of
the metric. Its value is compared with its
typical day (the mean of up to 7 earlier days with a value) and the panel shows:

- **What else moved that day**: the other metrics of the file on the same day against their own
  typical day, the biggest changes first. No source is asked for it.
- **Each split**: the metric's `breakdowns`, a funnel's steps (the conversion of each step from the
  one before), a campaign's platforms and failure reasons; each segment against its mean of the 7
  calendar days before (a day the segment did not happen counts as 0), the ones that moved most
  first. For a ratio, the splits of both of its metrics.
- **Each log source** the metric names: its documents that day against a typical day, its groups,
  and the people it was about (most documents first). Click a person to look them up.
- **Investigate with Claude** starts an agent session with what the panel shows as a draft, to
  find the cause in your code and data. It names people only when there are 5 or fewer. The draft
  and the chat are kept like any other chat.

Today is still counting, so it cannot be opened. A metric with `lagDays` keeps counting its last
few days for a while (people finish a funnel days later): those days can be opened, but their
numbers may still grow.

Opening a day asks the sources for that day and the 7 before it: one query per split for a
Mixpanel event, one for a funnel or an Elasticsearch count, one per day (8) for a campaign, one per
log source. They count against the connection's hourly budget like the daily reads; when it is spent
the panel says so. An opened day is kept in memory for 10 minutes, never on disk.

### Look up a person


**Health → People** takes an id and a range (the last day, 7 days or 30 days) and asks every user
source and every log source with a `userField` at once. It shows each source with what it found (or
why it could not; MoEngage says when it knows nobody with that id, Mixpanel shows 0 events, since
a project may keep no profiles), the profiles side by side, and one
timeline of everything, newest first, grouped by day; errors are marked, and each entry opens to its
properties. A source's chip filters the timeline. **Investigate with Claude** starts an agent session
with the person's id, timeline (the newest 120 entries) and profile as a draft, to explain what
happened to them. The profile's contact and place fields (email, phone, name, address, city,
region, IP, location, birth date, document numbers, push tokens) are left out of the draft. The id
and each entry's title go in as they are: when the id is an email, or a log message names someone,
the draft says so. Read it before sending; the draft and the chat are kept like any other chat.

A log source with a [`story`](#log-sources-and-people) titles each of its documents with that
sentence and shows its fields by their labels. A Mixpanel connection in
[Sign in with Mixpanel](metrics-mixpanel-signin.md) mode has no event stream: the person's events
show as one entry per event and hour with its count (*App Opened ×3*), and their profile is not read.

The lookup itself is not stored: it stays on the screen until you look up someone else, change
profile or leave the tab. A Mixpanel lookup takes 2 queries of the hourly budget (1 when signed in), the others 1.
With [`idFrom`](#log-sources-and-people) a source waits for the Mixpanel profile and is asked by the
id found there.

**Refresh** (at the right of Health's tabs, with Metrics open) reads now
(at most once every 5 minutes; the hourly limits below still apply). A metric that could not be
read keeps its stored values and says why: the connection does not exist or is of another kind, a
setting or the secret is missing, the source refused the credentials, asked to slow down, could not
be reached or answered something the metric cannot use.

**Health → Alerts** scores each metric like any other daily metric of Health: compared with its
own previous business days, with the limits of **Alert rules**, which can be overridden per metric
id (`metrics.<id>`, for example `metrics.checkout.completed`). Only complete days are scored: never
the day in course, and a day only after it was read once it had ended (so after the app was
closed overnight, yesterday is scored after the first read of the morning) and its `lagDays`
passed. A ratio whose numerator is a count that stopped reads 0 % on that day.

**Flow maps**: a part of a map can show a metric instead of an APM measure,
`{ "type": "metric", "id": "checkout.completed" }`. See [Flow maps](flow-maps.md#the-file).

## How often the sources are asked

Sources allow few queries (Mixpanel's query API: 60 an hour per project), so Workhub keeps what it
read and asks only for what can still change. This is the same idea as the hourly history of flow
maps, per day instead of per hour.

- **The first read imports 45 days** of each metric in one query. A campaign statistic is the
  exception: the source answers one day per request, so its first read imports 14 days (14
  requests) and each later read asks only for the open days. A campaign that sent nothing on the
  days asked costs one request more, to tell a quiet campaign (its days count as zero) from an id
  that does not exist (an error).
- **A day becomes final** `settleDays` after it ended and is never asked again. Each refresh asks
  for the days still open, up to today, in one query per metric.
- **Stored days** live in the app's database (`workhub.db`) and are kept 90 days. The screens,
  flow maps and alerts read from there: opening a screen never queries a source.
- **Two metrics with the same query** on the same connection are read once.
- **Reads that fit in one request go out together.** With **Sign in with Mixpanel**, up to 20
  events are one query, and every series of one saved report is one read of that report, when they
  ask for the same days (a metric added later asks for more days once, on its own): 28 events and
  a report with 6 series cost 3 requests a round, not 34. A
  metric whose part of the answer is wrong fails alone; when the request itself fails, its metrics
  fail together for the price of one request.
- **An hourly budget per connection**: 50 queries for Mixpanel, 100 for MoEngage, 600 for
  Elasticsearch, with at most 3 or 4 at a time. When it runs out, the metrics left are read in the
  next round and say so; their stored values stay.
- **Part of the hour is kept for what you open by hand**: the scheduled reads and **Refresh** never
  take the last 10 queries of a Mixpanel connection's hour (20 for MoEngage, 100 for
  Elasticsearch). They stay for looking into a day, a person or a funnel by people, which may use
  the whole hour.
- **After a failure** a metric waits 5 minutes before the next try, doubling up to 2 hours. When a
  source says "too many requests", every metric of that connection waits the time the source gives,
  or 1 hour. **Refresh** tries a failed metric again at once (to check a fix to the file, the
  connection or the sign-in), but never skips a "too many requests" wait. Closing the app skips
  nothing: the hourly count and the waits are kept across a restart.
- The first read happens about 45 seconds after the app starts, and nothing is read for a profile
  with Health off.

Connections show who reads them (*Used by … · Health metrics*).

**Picking a campaign.** Instead of typing a campaign id, a MoEngage connection can list its
campaigns by name (id, name, channel, status and, when MoEngage says, the day it was sent). With a
key this is MoEngage's *Search Campaigns* API (15 campaigns per page, one request of the budget): it
takes the same legacy *Campaign report* key as the statistics, but MoEngage turns it on per workspace
on request (support or your Customer Success Manager); until then it answers HTTP 401 and Workhub
says so. Signed in, the search tools of MoEngage's MCP server are used (three requests: push, email
and SMS). The picker is on **Settings → Profiles → (profile) → Screens → Health → MoEngage**, under
**Pick a campaign**: type part of a name and press **Search** (it never searches while you type),
then **Copy id**, or **Copy metric JSON** for a `moengage.campaign` metric (its sends per day on that
connection) to paste into the file's `metrics` list and adjust:

```json
{
  "id": "campaign.weekend-promotion",
  "label": "Weekend promotion",
  "connection": "acme-engage",
  "query": { "type": "moengage.campaign", "campaignId": "promo-weekend", "stat": "sent", "count": "total" },
  "direction": "downIsBad"
}
```

## What is stored

| What | Where |
|---|---|
| Connections (host, user name, project or workspace id) | `config.json` |
| Secrets and API keys | The encrypted secret store (`secrets.json`), never anywhere else |
| The metrics file of each profile, and the daily values read | `workhub.db` |
| The order of the cells, each metric's chart, each view's funnel tab, the metric left open in each view and the Health tab last looked at | This computer's preferences (not the metrics file) |
| A people funnel | Memory only, for 10 minutes |
| A campaign opened in a view (what it said, its totals, goals and platforms) | Memory only, for 10 minutes. The numbers of a one-time campaign that is over (not what it said) are kept in `workhub.db`, 300 campaigns at most |
| What a day or a person was made of when you looked | Memory only (a day for 10 minutes); only what you put in a chat with **Investigate with Claude** is kept, with that chat |

Nothing is sent anywhere except the queries to the sources you connected.

## Limits and what to know

- One number per day, plus the splits and people of a day you open. There are no hourly values.
- Days are the source's own days (the project's or workspace's time zone); Elasticsearch counts
  use this computer's time zone. When the source's time zone is behind this computer's, its
  yesterday is still running for a few hours after midnight here, and the card shows it as it is
  so far.
- Mixpanel's event and funnel query endpoints are the ones its reference documents for service
  accounts; the vendor marks them as in maintenance. A saved report is read with the Query API's
  saved-report endpoint (`/api/query/insights`); its reference shows a report without breakdown,
  so the shape of a broken-down series (segment, then days, with `$overall`) is read defensively.
- The Mixpanel and MoEngage adapters were written from the vendors' public API references and are
  tested against stand-in servers, not against real accounts. If **Test** or a read fails with a
  correct key, the metric's status says what the source answered; please open an issue with that
  text (never with the key).
- The splits of a Mixpanel event, a funnel's steps by day and the activity stream are read from
  Mixpanel's query API as its reference documents them; the shape of a split's answer is not shown
  there, so Workhub reads it defensively. MoEngage's person API and its campaign statistics by
  platform follow its public reference. None of these was tried against a real account.
- The demo (`npm run demo`) shows built-in synthetic metrics and refuses file imports; a metric renamed there keeps its new name until the demo closes.
