# Health

The **Health** screen (⌘/Ctrl+8) shows, for each environment, the errors, pods and slow endpoints
of your services, read from Elasticsearch (Elastic APM and Kubernetes metrics). Nothing is called
healthy unless it could be read. It is an optional module: turn on **Health** for the profile in
**Settings → Profiles → (profile) → Screens**.

## Set up

In **Settings → Profiles → (profile) → Screens → Health** (open the row; **Health** is also in the
Settings navigation, under the profile, where it opens into its pages). The Elasticsearch connection is on
the **Elastic (ELK)** page, and the environments (step 6) and refresh interval on **General**:

1. **Elasticsearch URL**: `https` only (`http` is accepted for localhost).
2. **Authentication**: **API key** or **Username and password**. Kibana shows the API key already
   encoded, or as `id:api_key`; paste either one. Use a read-only key or user. The secret is stored
   encrypted, never in the settings file.
3. **TLS certificate**: **System trust store**, **Pin one certificate** (give its SHA-256
   fingerprint; use this for a self-signed certificate) or **No validation** (only on a network you
   trust).
4. **Refresh every**: how often the screen reads. A global floor (**Never more often than**) applies
   to every profile, Refresh included, so a shared cluster is not overloaded.
5. **Test connection**, then **Save connection**. The test reads the cluster root. When an
   environment already names an index, it also counts the documents in that index. A key that may
   only read indexes is refused at the cluster root (it needs the `monitor` cluster privilege); the
   test then relies on the count alone.
6. **Environments**: add each one (production, staging…) with its `service.environment` values
   (comma separated, for example `prod, production`, because services do not always tag the same
   way), its APM errors, traces and metrics indexes (or **Use Elastic's default data streams**), the
   **Kubernetes index suffix**, whether it **Ships kube-state metrics**, and an optional **Kibana
   URL** that adds Kibana buttons. **Thresholds** decide when something is flagged.
   Each environment also has an **Id**: flow maps (`environmentId`) and metric files name the
   environment by it. A new environment's id follows its name (`Prod` → `prod`) until you type one;
   it takes lowercase letters, digits and single dashes, and no two environments share one.
   Changing the id of a saved environment unlinks the maps and metrics that name the old id, and
   their flow history starts over.

All queries are read-only aggregations. Error trends are cached for 30 minutes and slow endpoints
for an hour.

## Reading the screen

Health has four tabs: **Environments**, **Alerts**, **Metrics** and **People**. They are the page's
title, at the top of the page (the top bar's **Health** says where you are), and the arrow keys move
between them. It opens on the tab you last looked at in the profile (Environments the first time).

At the right of the tabs, one group stays in place on every tab: **Demo data** on a demo profile,
the age of the open tab's data (**Updated** for Environments and Metrics, **Checked** for when the
alert rules last ran) and **Refresh**, which reads the open tab's data again: the environments, the
alert rules or the metrics. People has no age and nothing to refresh (each search reads live), so
their places stay empty and nothing in the group moves. In a narrow window the age is left out.

Each environment has one of four states:

| State | Meaning |
|---|---|
| **Healthy** | Every signal that could be read is quiet. |
| **Degraded** | Something needs attention: pods not ready or crash-looping, new or worsening errors, services that stopped reporting. |
| **Blind** | Part of the picture is missing (for example no Kubernetes metrics), so it cannot be called healthy. **Blind spots** says what is missing. |
| **Unreachable** | Elasticsearch could not be reached. |

Under the tabs, one row holds the environments (a dot shows each one's state), a summary (how
many services, how many favorites, the error window), **Select** and **Only favorites**. Each
environment is a board, worst services first:

- **Favorites**: the services you starred, as large cards: state (**Healthy**, **Degraded**,
  **Erroring**, **Pods failing**, or **No data** when errors could not be read), the errors in the
  window with the typical day under them, and a chart of errors per day: one column per day of the
  trend window on a light track, the last one the rolling window in the card's color, a dashed line
  at the typical day named above the chart (hover a day for its date and count). Long service names
  are cut short; hover them for the whole name. A silent agent says for how long in hours or days
  ("Silent for 20 h", "Silent for 1 d 2 h"). When the color comes from something other than errors
  (a pod not ready or crash-looping, a silent agent) the card says so under the number. A line of
  facts follows: the trend (**New**, **Worsening**, **Ongoing** or **Chronic**; chronic signals are
  listed but never alert), the p95 of the service's slowest endpoint, its pods that need attention
  and its open metric alerts. **Investigate with Claude** is the icon at the top right.
- **All services**: every other service a signal names (errors, silent APM agents, slow endpoints),
  as small cards with the same chart. The star on any card adds or removes the favorite; favorites
  are kept per profile and show in every environment.
- A click on a card opens its details in a sheet at the right, over the board, so the cards stay
  where they are and another card can be picked without closing it. The sheet shows a sentence
  that sums the service up, its errors per day, its error groups with their share (an exception
  is named by its class, `PaymentException`; its namespace is under it and the full name shows on
  hover), its slow
  endpoints (a click on one shows the span breakdown and a comparison with the previous window),
  and its pods and agent, with the Kibana link and Investigate at the top. Drag the sheet's left
  edge to resize it (a double click goes back to the usual width) or use the widen button; the
  width is remembered. **Esc** or the cross closes it.
- **Slow endpoints**: the four slowest, one per row on a shared scale: a bar from p50 to p95 and a
  tick at p99, with calls and the failure share. **See all** opens the whole list under them, each
  row with its details.
- **Environment**: the verdict with its reasons and blind spots and **Open in Kibana**. Blocks with
  nothing to report (no pods needing attention, no Kubernetes warnings, every APM agent reporting)
  are one muted line under it; **Pods**, **Kubernetes warnings**, **APM agents** and **Container
  stderr** (a rough proxy when pod metrics are missing) get a card when they have something to
  show. **Show details** expands a row.

**Refresh**, at the right of the tabs, reads the environments again.

## Metrics

The **Metrics** tab lists the daily numbers the profile reads from its metric sources (Mixpanel,
MoEngage, counts of Elasticsearch documents, and ratios between them). **Cards** shows each metric
with yesterday, its change against a typical day, today so far and a column per day for the last
30 or 90 days; **List** shows them as a table. The pencil next to a name renames the metric. Which
numbers to read is named in a metrics file imported in **Settings → Profiles → (profile) → Screens →
Health → Metrics file**. Each source has its own page there (**Elastic (ELK)**, **Mixpanel**, **MoEngage**)
with its connections and the metrics that read from it. See [Metric sources](metrics.md).

Click a column of a chart to **look into that day**: what else moved, the day split by property,
funnel step or platform, the log groups of that day and the people they were about.
[Look into a day](metrics.md#look-into-a-day).

### Views

When the metrics file defines **views** (one business flow each), a picker bar sits above the
metrics, and the dashboard below it always uses the full width. The button on the left shows the
current view (**All metrics**, or the view's label with its group in muted text) and opens a menu:
a search box (with more than 6 views; it filters by label, group, description or id), **All
metrics**, **Favorites**, then one section per `group` heading (views without a group last, under
**Other**). Each row has a star, the view's label and its lights as small counts (**On track**, **To
watch**, **Need attention**, **Without data**), from stored days only: listing the views asks no
source. The arrow keys, Home and End move through the search box and the rows, Enter opens the
focused one and Escape closes the menu. The star on a row, and on the open view's header, adds the
view to your favorites. Your favorites also sit to the right of the button as quick chips: one click
opens the view and the open one is highlighted; with more than four, the rest fold into **+N**,
which opens the menu. Favorites are kept per
profile. A view shows only its metrics, in its order, with
its description, a link (**Open in** the link's host), a button to open its flow map when it has
one, and the log sources that explain it (**Logs:** their labels). Workhub remembers the view you
chose for each profile; a view the file no longer has falls back to all metrics. A metric that
runs a Mixpanel report carries a small **report** tag. Without views the tab looks as before.

### The view dashboard

With a view chosen, the tab opens with a dashboard for people who do not read queries: the summary
with the view's metrics, the funnel and the campaigns. A switch on the summary, **Yesterday** or
**Last 7 days**, sets the range of the summary, of the metrics and of the daily-totals funnel. Each
metric speaks of its last complete day: yesterday, or an earlier day for a metric whose numbers keep
arriving (a Mixpanel funnel), and then the day is named.

- **Summary**: the part to share. The numbers come first: right under its header, the view's
  metrics, one cell each (see [Metrics as cells](#metrics-as-cells)). Under them, a few sentences in large type, written from the numbers on screen
  with fixed sentences in your language (nothing is sent anywhere, no model writes them), the key
  numbers in bold. They say the outcome against a typical day (or against the 7 days before),
  whether the metrics with a goal met it, the metric that moved most, and the main reason of the
  funnel's drop. For example: *Yesterday, Placed an order: 278 (−22 % vs a typical day). Got the
  welcome push was 24 %, below its goal (25–30 %). Drop before Placed an order: −67 %; main reason:
  Out of stock (55 %).* When the funnel has `reasons`, **Out of every 100** shows the main reason's
  split of the range as a 10 × 10 grid with its legend, beside the sentences. **Copy text** copies the
  sentences; **Save as image** saves a PNG of the summary with its metrics wherever you choose: an
  open metric's sheet steps aside and the buttons are left out, and when the summary is taller than the
  window the picture shows the part on screen.
- **Funnel**: when the view has a `funnel` or a people funnel. With a [people funnel](metrics.md#people-funnels) the
  card has tabs: **By people** (the same people going through the steps, over yesterday, 7 or 30
  days), **Daily totals** and **Saved report** (with a list to choose from when the view names
  several saved reports). It opens on Daily totals and remembers the tab you
  pick for that view; a view without a `funnel` has no Daily totals, so it opens on its first tab
  (**By people**, or **Saved report** when it has only that) and reads it at once. Daily totals come from different sources, so they are not the same people
  walking through. They are drawn three ways; the switch (**Columns**, **Rings**, **Flow**) is
  remembered per view.
  - **Columns** (the default): a column per step on a gray track, its total, its share of the first
    step and its source (**App** for Mixpanel, **Backend** for Elasticsearch, **Campaigns** for
    MoEngage), joined by a soft ribbon; a chip between steps says how many were lost (the biggest
    drop in red). A step whose metric has a `goal` shows it on its column: a band for a goal with
    both ends, a line for "at least" or "at most". Under it, each `reasons` entry as one bar split
    into its reasons, with a table of counts and shares.
  - **Rings**: a ring per step from the outside in, each its share of the first step, the goal
    marked on its ring and a pill saying whether it was met; and each reason's lost counts as short
    radial bars.
  - **Flow** (only with `reasons`): where each count of the reason's metric went: the total, then
    the value that went on (`pass`) and the lost, then each lost reason. Without `pass`, the total
    goes straight to each reason.

  The reasons are read from the source when the dashboard shows the funnel: one request per reason
  of the connection's hourly budget, kept a few minutes, and switching the range or the chart asks
  nothing again. Hover or focus any mark for its numbers.
- **Campaigns**: when the view has campaign metrics (a MoEngage campaign, as a metric or as a
  marker), a table with each campaign, the last complete day it went out, its number that day and
  how the view's lead metric did that day against its typical day. Click a campaign to open it
  (several can be open at once):
  what the message said, its numbers (attempted, sent, failed, seen, clicks, with the distinct
  people of a count), its **goals** (how many people did the goal's event after the message, among
  those who saw it and among those who clicked, within the campaign's attribution window) and each
  platform. It is read when you open it, with a MoEngage connection that signs in: two requests of
  the connection's hourly budget (up to four on the first one after the app starts), kept 10
  minutes in memory. Once a one-time campaign is over (three whole days after it went out, or
  more when its attribution window or the metric's `settleDays` is longer), its numbers are stored
  in the app's database and shown from there with no request; the panel says when they were stored
  and **Read again** asks MoEngage once more (at most every five minutes; if that read fails, the
  stored numbers stay on screen). What the message said is never
  stored: a campaign shown from the database has no text until you read it again. When the profile
  reads a campaign tool but the view has no campaign, one line offers **Pick campaigns** (Settings
  → Health → MoEngage).

### Metrics as cells

Every metric of the view (or of the whole file, under **All metrics**) is one cell: its name and
source (**App**, **Backend**, **Campaigns**, **Calculated**), its number with the change against a
typical day (green when it moved the good way for that metric, red the bad way), its goal and its
typical day, a small chart of the last 14 days, its traffic light (**On track**, **Watch**, **Needs
attention**, **Not enough data**, always an icon with its word; hover it for the reasons) and its
open alerts. A metric listed in `markers` gets no traffic light: it marks when a campaign went out. A
warning mark next to the traffic light says the metric's last read failed, is waiting (for the hourly
budget, or to try again after a failure) or needs a look; hover it for the reason. The number on screen is then the last one stored.

| To | Do this |
|---|---|
| Look closer | Click the cell (or Enter). The metric opens in a sheet at the right, over the page, so nothing moves: the cell stays where it is, marked. Opened with Enter or Space, the focus moves to the sheet's title, and back to the cell when the sheet closes. A click on another cell shows that metric in the same sheet; a second click on the marked cell, the close button or Escape closes it (when a day is open over it, Escape closes the day first). Drag the sheet's left edge, or use its widen button, to make it wider; the width is remembered. |
| Ask why | **Ask Claude** (the sparkles on the cell, or the button in its sheet) opens a chat with a draft about the metric. Nothing is sent until you send it, and no source is read to write it. |
| Change its chart | **⋯ → Chart**: **Bars**, **Line** or **Area**. A count starts as bars, a rate as a line. Remembered per metric on this computer. |
| Reorder | Drag a cell by its handle, press Alt+← or Alt+→ on a cell, or **⋯ → Move earlier / Move later**. Remembered per view on this computer; **Reset order** in the toolbar brings back the file's order. |
| Open a day | **⋯ → Look into** the last complete day, or **Read the logs of that day** in the sheet: the splits, the log sources and the people of that day ([Look into a day](metrics.md#look-into-a-day)). |

The sheet of a metric has its name (the pencil renames it), its traffic light and its source at the
top, with **Ask Claude** and the **⋯** menu, and shows in one column:

- its chart over **7**, **30** or **90 days**, from the days already stored (it asks the source
  nothing): the goal as a shaded band, the last day called out against a typical day, campaign
  markers as thin lines, and a tooltip per day;
- its numbers: the last complete day, the typical day, the change, today so far, the goal, and the
  lowest, highest and average of the days shown;
- **Possible causes** of that day's move, each with the source that says it;
- **What else moved that day**: the other metrics that changed most against their own typical day;
- its id, its source and when it was read, with the reason when it could not be.

**Possible causes** are found in the days already stored, without asking any source:

| Cause | When it shows |
|---|---|
| The step before | The metric is a step of the view's funnel and the step before it moved the same way that day. |
| Another metric | A metric of the view moved the bad way for itself that day (a backend error count that rose). |
| A campaign | A campaign went out that day; or one that usually goes out on that weekday did not. The second is said only of a day that was read and is over: six hours after it ended here, since a source whose clock is behind this computer's is still counting it (one more than six hours behind may be told early). |
| The weekday | The number changed against a typical day but is what that weekday usually brings. |
| Open alerts | The metric has alerts open. |
| Logs | After you open the day: a log source logged more than on its typical day, with its largest group. |

**Cards** and **List** choose how the metrics are drawn inside the summary: as cells, or as a table
with the source, **Today (so far)**, **Yesterday**, the last 14 days, when it was read and its status.

### Goals, markers and reasons per day

In an open metric, a `goal` is shaded on the chart (a band between the ends; from the minimum up, or
from 0 to the maximum, when only one end is set). When the view names `markers`, a thin line marks
every day a marker metric was above 0 (**Campaign sent**); hover a day to read which.

A metric the file splits (its `breakdowns`, a campaign's platforms and failure reasons) has
**Reasons per day** under its chart: open it to see the split as a stacked bar per day over the days
shown, with a legend; a metric split more than one way picks the split. It is read only when you
open it (one request of the connection's hourly budget, kept a few minutes), never for every metric
at once; the split a funnel's `reasons` already read is drawn at once in the cell of the metric it
splits. A funnel's steps are rates and are not drawn this way.

## People

The **People** tab looks up one person by id in the sources the metrics file names (Mixpanel events
and profile, MoEngage profile, Elasticsearch log sources with a user field) and shows one timeline
of what happened to them, with **Investigate with Claude**. The lookup is not stored; a draft you
open from it is kept with its chat (without the profile's contact fields).
[Look up a person](metrics.md#look-up-a-person).

The timeline reads as a story: one entry per thing that happened, grouped by day, app events
(Mixpanel) and backend documents (Elasticsearch) interleaved by time. Each entry leads with its
title (a log source's `story` sentence when the file gives one, such as *Checkout stopped: the card
was declined in Checkout*), then the time and its source with the source's color. **Details** shows
the entry's fields by the labels the file gives them (`fieldLabels`).

Each source chip says what it found. A source that could not be read says why in words (the
source's own message included), not only "error". A Mixpanel connection that uses **Sign in with
Mixpanel** says **counts per hour**: Mixpanel cannot list one person's events that way, so the
timeline has one entry per event name and hour, with its count.

When a source was asked by an id taken from Mixpanel, or with the id as typed because Mixpanel had
none, one short line under the chips says so; hover it for each source's detail. The line is
hidden when the lookup found events. The id itself is never shown.

## Investigate with an agent

**Investigate with Claude** opens a Claude session with a summary of the signal as a draft; nothing
is sent. **Select** lets you pick several signals and **Investigate together with Claude**. The
session opens in the matching folder of the profile, else in its default folder.
**Copy request for infra** copies a message you can paste to your infra team, asking for kube-state metrics when they are missing.

## Alerts

The **Alerts** tab turns daily metrics into alerts that last: one alert per metric and subject,
updated while the problem lasts instead of a new notification every hour. The engine does not
care where a number comes from. One source is Health itself (no extra queries): errors per
service, stderr lines per container, calls to the slow endpoints per service and their failure
rate, one value per day (the last read of the day, a rolling 24 h figure). The other is the
profile's [metric sources](metrics.md): product events and funnels, campaign statistics, counts of
documents and ratios between them, each scored once its day is complete. Series keep 45 days.
The engine also records which days each source was actually read. A count that only lists what
happened (errors, stderr lines, slow calls) counts as zero on a day it was read with nothing for
that subject; a day it was not read (the app closed, the environment unreachable, a signal that
could not be read) is left out of the baseline and the sparkline, so coming back after a week away
does not turn a normal day into a jump.

**Rules.** Each metric is compared with its own previous 7 business days. Every limit is a
default in **Settings → Profiles → (profile) → Screens → Health → General** (**Alert rules**) and can be overridden per metric id.

| Rule | Fires when | Default |
|---|---|---|
| Jump | The day is above the average by a percentage, or several standard deviations away | 50%, 2 std devs |
| Sustained trend | The metric gets worse several business days in a row and ends above the average | 3 days, 20% |
| New subject | A subject appears for the first time in a number of days | 30 days |
| Rate change | A percentage moves the bad way by a number of points | 5 points |
| Missing data | A metric that reports daily has no sample for 24 h on a business day | |

Nothing alerts below the minimum daily volume (default 20; for a rate, its base). Metrics have a
direction: for a metric where down is bad (sign-ups, conversion) only drops alert. Business days
default to Monday to Friday. Severity is **high** for a jump above twice the jump percentage, a rate
change above twice its points, or any alert on a metric marked critical; **medium** for sustained
trends, new subjects and other jumps or rate changes; **low** near a threshold (80% of it) or for
missing data. A new source needs a week of history before new subjects are announced.

**Lifecycle.** A new alert is **New**. **Track** says you are on it; **Snooze** hides it for 7 or 30
days, or until the trend changes (another rule fires or the severity rises); **Resolve** closes it
and **Reopen** brings it back. While an alert is open its values, sparkline (last 14 days) and
severity update; severity only goes up. After 3 business days without a detection the row offers
**Looks back to normal. Resolve?**. Resolved alerts disappear after 7 days; the same problem on a
later day opens a fresh alert.

**Cards and list.** Alerts show as cards by default: the change in the severity's color with the
day's value against the baseline, the last 14 days as a line over a grey band (the range of the 7
values before the last), the status and **Resolve** (**Reopen** once resolved). The star pins an
alert: pinned alerts come first as large cards, with **To the inbox** next to Resolve; the rest
follow by severity. The other actions (open the source, Track, Send to inbox, Snooze, Reopen) are in
the card's **⋯** menu. **List** shows the compact rows instead. **Filters** holds the status,
severity and rule filters; each one set shows as a chip that clears it. **Only pinned** hides the
rest, and **Refresh** at the right of the tabs checks now. Pins, the layout and Only pinned are remembered. Home shows an **Alerts** card with the open count and the top high-severity
ones.

**Send to inbox.** When the profile has the [Plan](plan.md) module on, an open alert also offers
**Send to inbox**: it adds a pending **bug** to Plan's inbox with the alert's metric, subject,
values, period and link, and a new alert becomes tracked. It never creates a ticket by itself: the
item waits under **To review** for you to choose **Create ticket** (which creates the issue), **Local
task**, or discard it.
Sending the same alert again while its item is open does not add a second one.

**Settings → Profiles → (profile) → Screens → Health → General** (**Alert rules**) holds the thresholds, the business days, the minimum severity
that notifies (default high) and the per-metric overrides (minimum volume, jump percentage, rate
points, critical, muted). With `WORKHUB_DEMO_HEALTH=1` the tab shows a month of synthetic product
metrics with one alert of each kind; the demo never notifies.

## Notifications

**Settings → Notifications and alerts** (Health and metrics): an environment degrades, cannot be reached
or recovers, a service stops reporting, a pod stops being ready, an error signal starts worsening.
The top navigation and the menu bar panel show the state too.

**Settings → Profiles → (profile) → Screens → Health → General** (**Health · environments**) decides, per profile and per kind of alert, whether
it is announced and where: **Notification** (the OS notification) and **Menu bar** (the menu bar's
recent notifications). A kind turned off still shows on the Health screen. Two kinds take a
threshold of their own: **A service stops reporting** (announced once it has been silent that many
minutes; below the environment's *stopped reporting after* it changes nothing) and **Errors start
worsening** (announced from that many times its typical day). Pods and the environment changes
have no threshold to tune (shown as —). Left blank, the environment's thresholds decide, as before.
The same screen holds the metric alerts' minimum severity and business days (the per-metric
overrides stay in Settings → Profiles → (profile) → Screens → Health → General, **Alert rules**) and the profile's **Quiet hours**.

**Quiet hours** (Settings → Profiles → (profile) → Screens → Health → General, per profile, may cross midnight, such as 22:00 to 07:00):
Health, flow-map and metric alert notifications are not shown during them. They are still
recorded and cooled down, so they do not all arrive when the quiet hours end. Session and meeting
notifications are never held back.

**Settings → Notifications and alerts** (Health and metrics, metric alerts): a metric alert opens or escalates at
or above the profile's minimum severity. Snoozed alerts stay quiet; several at once arrive as one
notification. A click opens the Alerts tab.

Problems connecting? See [Troubleshooting](../troubleshooting.md#health-is-unreachable-or-returns-401).

Next: [Automations](automations.md).
