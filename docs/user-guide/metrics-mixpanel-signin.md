# Sign in with Mixpanel (no service account)

A Mixpanel [metric source](metrics.md) normally reads with a **service account**, which only an
Owner or Admin of the Mixpanel organization can create. If you cannot get one, the connection can
read as **your own Mixpanel user** instead: you sign in once in the browser and Workhub reads what
your user can see, through Mixpanel's hosted MCP server.

Workhub calls that server itself. No agent and no Claude model take part in reading a metric.

## Set it up

1. **Settings → Profiles → (profile) → Screens → Health → Mixpanel → Connect Mixpanel** (or
   **Settings → Connections → Metric sources → Connect Mixpanel**: the same form).
2. **Sign in with**: pick **Sign in with Mixpanel**.
3. **Region**: the host you open Mixpanel at. `mixpanel.com` is the United States, `eu.mixpanel.com`
   Europe and `in.mixpanel.com` India. Each region has its own MCP server
   (`mcp.mixpanel.com`, `mcp-eu.mixpanel.com`, `mcp-in.mixpanel.com`).
4. **Project id**: the number in the project's address, `mixpanel.com/project/<id>/…`, or in
   Mixpanel's Project settings → Overview (for example `1234567`).
5. **Save connection**, open the connection again and press **Sign in…**. Your browser opens
   Mixpanel's sign-in page; approve Workhub there. The browser comes back to Workhub and shows a short
   "you can close this tab" page. The connection then says **Signed in on …**.
6. **Test** checks that your user can see the project.

The browser must come back within 5 minutes; **Cancel** stops waiting. **Sign in again…** replaces
the sign-in (for example after you changed Mixpanel accounts), and **Sign out** forgets it.

## What works in this mode

| In the metrics file | Works? |
|---|---|
| `mixpanel.event` (`count`: `total` or `unique`) | Yes. One Insights query by day per read. |
| `mixpanel.report` (a saved report by `bookmarkId`) | Only when Mixpanel answers the report with a value **per day**. A report whose answer is one total for its whole range is refused with "this saved report is not a daily line in the MCP answer"; read it with a service account, or describe the number as a `mixpanel.event`. |
| `mixpanel.funnel` (a saved funnel by `funnelId`) | No. The MCP server runs a funnel from its steps and only reads a saved report by its bookmark id, so a saved funnel cannot be read per day. Use a service account. |
| A view's people funnel (`peopleFunnel`, or a `funnel` with two or more app events) | Yes: one funnel query when its tab is shown, over yesterday, 7 or 30 complete days. Only this mode can run it; see [People funnels](metrics.md#people-funnels). |
| A saved funnel report (`peopleFunnel.savedReport`, or several with `savedReports`) | Yes, with its own steps and the period it was saved with. One `Get-Report` per report, when it is shown. |
| `breakdowns` of a `mixpanel.event` metric (Look into a day), and a view's `funnel.reasons` on such a metric | Yes: the day is split by each event property, one `Run-Query` per property, when you open the day. Saved reports (`mixpanel.report`) and funnels have no splits in this mode. |
| People lookup (`users` with `mixpanel.user`) | Partly. The MCP server has no event stream and no profile tool, so one Insights query counts the person's events (filtered by `$distinct_id`) per event name and hour: the timeline shows *App Opened ×3* at that hour, without event properties, and no profile. An `idFrom` of `$distinct_id` works (the id typed, once the person has events); any other `idFrom` property needs a service account. The hours are the Mixpanel project's clock: when the project's time zone differs from this computer's, the entries show shifted by that difference, and the newest hours of a project whose clock is ahead show at the end of the range. An event whose name reads as a failure, in English or Spanish (`Payment Failed`, `pago_rechazado`), is marked as one. |

A connection can be switched between **Service account** and **Sign in with Mixpanel** at any time.
Its metrics keep their names; the days read in one mode are a separate history from the other's.

## What it costs

- **One tool call per read** (and per person lookup), counted against the same hourly budget as a service account
  (50 an hour per Mixpanel connection, at most 3 at a time). Reads that fit in one call share it:
  up to 20 events that ask for the same days are one `Run-Query`, and every series of one saved
  report is one `Get-Report`. A read also opens or reuses one MCP session, which closes after a
  minute without use.
- **A split** is one `Run-Query` per property, when you open a day of a `mixpanel.event` metric.
- **Test** asks for your list of projects (one call).
- Workhub only calls the read tools `Get-Projects`, `Run-Query` and `Get-Report`; it never calls a tool that creates or changes a report, dashboard or setting.

## Where the sign-in is kept

What the sign-in leaves (the client Workhub registered with Mixpanel, the access and refresh tokens)
is stored only in Workhub's encrypted secret store (`secrets.json`), bound to the connection and its
region. It is never written to `config.json` or to a log. Deleting the connection, switching it back
to a service account, or **Sign out** removes it.

When the access token expires Workhub refreshes it. If Mixpanel refuses the refresh (you revoked the
access, or the sign-in is too old), the metrics of that connection say **The source refused the
credentials** with "Not signed in to Mixpanel, or the sign-in expired", and nothing is read until you sign in again.
A connection that was never signed in says the same, without asking Mixpanel anything.

## How the sign-in works

Workhub follows the MCP authorization flow: it reads the MCP server's protected resource metadata
and its authorization server's metadata, registers itself as a public client (no client secret),
and asks for an authorization code with PKCE (S256) and a random `state`. The browser comes back to
a one-time address on this computer, `http://127.0.0.1:<random port>/callback`, which accepts only
that `state`, only once, and closes when the sign-in ends or after 5 minutes.

## Limits

- This mode was written from Mixpanel's MCP documentation and tested against stand-in servers, not
  against a real account. If a read fails, the metric's status shows what Mixpanel answered.
- A region other than the three above (a proxy host typed by hand) has no MCP server and cannot sign
  in.
