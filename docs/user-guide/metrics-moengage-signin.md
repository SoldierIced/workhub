# Sign in with MoEngage (no key)

A MoEngage [metric source](metrics.md) normally reads with the workspace id and the legacy
*Campaign report* key, which a MoEngage admin hands out. If you cannot get it, the connection can read
as **your own MoEngage user** instead: you sign in once in the browser and Workhub reads what your
user can see, through MoEngage's hosted MCP server (`https://mcp.moengage.com`).

Workhub calls that server itself. No agent and no Claude model take part in reading a metric.

## Set it up

1. **Settings → Profiles → (profile) → Screens → Health → MoEngage → Connect MoEngage** (or
   **Settings → Connections → Metric sources**: the same form).
2. **Sign in with**: pick **Sign in with MoEngage**. The API host, workspace id and key fields go
   away: the sign-in decides the workspace and data centre.
3. **Save connection**, open the connection again and press **Sign in…**. Your browser opens
   MoEngage's consent page, which names your account, workspace, role and data centre; approve
   Workhub there. The connection then says **Signed in on …**.
4. **Test** runs one campaign search to check the sign-in.

The browser must come back within 5 minutes; **Cancel** stops waiting. **Sign in again…** replaces
the sign-in (another workspace, say), and **Sign out** forgets it.

## What works in this mode

MoEngage's MCP server gives a campaign's statistics as **totals over a range of at most 30 days**,
without a number per day. Workhub asks for 30 days starting the day before the campaign was sent (the server may count its days in another time zone). So:

| In the metrics file | Works? |
|---|---|
| `moengage.campaign` of a **one-time** campaign | Yes, as the campaign's total **on the day it was sent** (nothing on the other days). The total keeps growing for a few days (opens and clicks come late) and that day is read again while it is open (`settleDays`, 3 by default). A view's `markers` on such a metric mark the day the campaign went out. |
| `moengage.campaign` of a **periodic or triggered** campaign | No: there is no number per day to read. The metric says "daily numbers of a periodic or triggered campaign need the campaign-report key". Use a key-based connection. |
| `stat` | A statistic as the server names it (`sent`, `attempted`, `failed`, `click`, `impression`, `open`, `delivery_rate`, `ctr`), matched without regard to case, spaces or underscores. `count: "unique"` looks for `unique_<stat>` (`unique_click`). A statistic the campaign's channel does not have reads 0. |
| `platform` | Read from the campaign's statistics by device. |
| Splits of a day (platforms, failure reasons) | No. |
| `moengage.user` (People) | No: use a key-based connection with a Data API key. |
| A campaign in full (Health → Metrics → a view's **Campaigns** → click a campaign) | Yes, and only in this mode: what the message said, its totals, its conversion goals (among the people who saw it and among those who clicked) and its platforms, over the 30 days from the day before it was sent (the last 30 days for a campaign that keeps running). Read when you open it. The numbers of a one-time campaign that is over are stored (never what the message said) and shown from there. |
| `moengage.chart`: a chart of an analytics dashboard | Yes, and only in this mode, when the chart is by day: a funnel's step or a behavior chart's series per day, or one as a percentage of another (`over`). The chart is read as it is saved, with its own period; every metric of one chart shares one call. A chart by week, by hour or with one total is refused. |
| Picking a campaign | Yes: the server's campaign search lists push, email and SMS campaigns by name, 15 at most (one request; three on a server with one search per channel). |

A connection can be switched between **Workspace id and key** and **Sign in with MoEngage** at any
time. Its metrics keep their names; the days read in one mode are a separate history from the other's.

## What it costs

- **Two tool calls per metric read** (the campaign is found by id, then its statistics), counted
  against the same hourly budget as a key (100 an hour per MoEngage connection, at most 3 at a
  time). A server with one search per channel takes up to four, and so is the first read after
  the app starts charged, before Workhub knows the server's tools.
- **A campaign opened in a view** is two tool calls (the search by id and the detailed statistics),
  kept 10 minutes in memory. Like a metric read, the first one after the app starts is charged up
  to four, and a server with one search per channel takes up to four.
- Workhub only calls the read tools: the campaign search (`search_campaigns`, or
  `search_push_campaigns`, `search_email_campaigns` and `search_sms_campaigns`),
  `get_campaign_stats`, `get_detailed_campaign_stats` and `get_chart_data` (a dashboard chart). It
  never calls a tool that creates, changes or sends a campaign.

## Where the sign-in is kept

As for [Sign in with Mixpanel](metrics-mixpanel-signin.md#where-the-sign-in-is-kept): the client
Workhub registered and the tokens live only in the encrypted secret store (`secrets.json`), bound to
the connection. Deleting the connection, switching it back to a key, or **Sign out** removes them. A
refused refresh shows "Not signed in to MoEngage, or the sign-in expired" and nothing is read until you
sign in again.

## Limits

- Written from MoEngage's MCP Server article (help.moengage.com) and tested against fake tool answers,
  not against a real account. The article does not show the campaign id in a search answer or the date
  format of its timestamps; Workhub reads them defensively (a search by id gives that campaign).
- The send day is the campaign's scheduled time in this computer's time zone.
