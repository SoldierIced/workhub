# Settings

Open **Settings** with ⌘/Ctrl+, , the gear at the top right, the menu bar icon, or the app menu on
macOS (**File** elsewhere). Settings opens in a window of its own, which can stay open while you
work in a session: switch between them like any other window. There is one Settings window; opening
it again brings it to the front on the section asked for. Esc or the window's own close control
closes it. Changes show in the main window as soon as they are saved.
Forms use a save bar (**Save**, **Discard**, ⌘/Ctrl+S); moving to another section or closing the
window with unsaved changes asks first.
Each section starts with a one-line description of what it is for.

Fields that take a model or a reasoning effort are a list with the known choices and **Other…**.
Models come from the agent (Claude's aliases `opus`, `sonnet` and `haiku` until it lists its own),
efforts are **Low**, **Medium**, **High**, **Extra high** and **Max**. **Other…** opens a text field
for any other value; a saved value the list does not know shows there, never lost.

The navigation on the left has eight entries in three groups: what holds for the whole app (**This
app**), what each profile has (**Per profile**), and **Advanced**. Everything outside **Profiles**
applies to the whole app; everything inside a profile applies to that profile only. A red dot marks a
section with a problem in the stored settings; the **Fix** buttons at the top open the place that
fixes it (a profile's problem opens that profile on the right page).

The navigation can grow long while a profile is open (its pages and screens are listed under it).
Then the part above **Advanced** scrolls on its own and **Advanced** stays at the bottom, always in
reach; a line under the search box shows once the list is scrolled. The page on screen is kept in
view, also when it was opened from a link or a search, and an entry you click stays under the
pointer. The up and down arrow keys move between the entries. Hover the red dot to read what it means.

| Group | Section | What it holds |
|---|---|---|
| This app | **General** | **Language and appearance**: language (System, English or Spanish), **Light or dark**, **Terminal colours** (**Change…** opens the searchable list with a preview), **Use these colours in the whole app**, and **Text size** (**Adjust…**: app and conversation text, terminal font, size and scrollback, 10,000 lines by default and up to 100,000; kept on this computer). **On open and close**: **Keep my sessions in the sidebar** (they come back stopped), **Start them when Workhub starts** and **When the window closes, keep running in the menu bar** (notification area on Windows, status area on Linux). **Voice**: read replies of new sessions aloud, **Voice and speed** on one row with **Test**, and the **Model to summarize before reading**. **Updates**: **Check for new versions automatically**; when a newer version is found, what changed in the versions after yours (**New**, **Improved**, **Fixed**; the newest 10 when you are far behind), with **See all the changes on GitHub**. |
| | **Notifications and alerts** | What Workhub tells you about, where, and when it stays quiet; the app icon badge and the menu bar panel. |
| | **Agents** | One card per agent installed on this computer, with its own sign-in and its accounts, **Add account** and each account's form; the usage reading switch under each agent. See [Agents](#agents). |
| | **Connections** | The services Workhub reads, grouped by kind (Code, Tickets, Calendars, Slack, Health, Metric sources), each with the profiles and screens that use it. See [Connections](#connections). |
| Per profile | **Profiles** | The list of profiles: colour and symbol, name, an **active** badge and a summary (folders, screens that are on, agents offered), with **Open** and a copy button that duplicates it; **New profile** adds one. Every profile is also listed under **Profiles** in the navigation. See below. |
| Advanced | **Prompts** | The instructions Workhub writes to agents, by area, each editable with **Restore default**. See [Prompts](#prompts). |
| | **Advanced** | **Diagnostics and help** (**Setup check**, **Welcome tour**, **How Workhub works**), **Tools installed by Workhub** (version, size and **Remove** for each tool in its own tools folder, see [Getting started](getting-started.md#tools-workhub-installs-for-itself)) and **Data**: where `config.json`, `secrets.json` and the `workhub.db` database are kept, the database size, **Back up now**, **Show backups folder** and **Restore from a backup**, what each kind of data takes and **Compact now** (see [Usage](usage.md#how-long-it-is-kept)). |

### A profile

A profile opens like a section of its own. Click it under **Profiles** in the navigation (or
**Open** on its row in the list): its own page shows, titled with its name (and an **Active** badge
when it is the active one), with the id, the name, the colour and the symbol, and at the end, apart,
**Delete this profile**. Deleting removes the profile and its settings from Workhub; your folders and
their files stay, and a profile an automation runs in cannot be deleted until that automation is
removed or moved. Editing a profile never changes which profile is active; that is chosen in the
sidebar.

Its four pages are listed under it in the navigation, always there while it is open; each page is
titled with the profile and the page (*Acme › Screens*). A profile you opened before keeps its pages
listed when you open another one, so you can go straight to one of its pages. With the list of
screens under **Screens** folded, **Screens** is marked as the current page. A new profile lists its
pages too; **Screens** and **Agents** open once it is saved (hover them to read so), and its colour dot
is the colour it will be saved with:

| Page | What it holds |
|---|---|
| **Folders** | The profile's folders, the default folder for new sessions, each folder's options, and worktrees ("each new session in its own worktree"). |
| **Screens** | Listed in the navigation with each screen that has settings under it (Pull requests, Tickets, Chat watcher, Health, Flow maps, Plan, Review before the pull request); a click there opens that screen's row, brings it into view and marks it as the current page (the arrow beside **Screens** folds the list). One row per screen with its switch and the connection it reads on the same row: **Pull requests**, **Tickets**, **Slack**, **Automations**, **Health**, **Flow maps** (reads the Health connection), **Plan**, **Live boards** and **Review before the pull request**. Opening a row shows that screen's settings for this profile: trackers ([Tickets](tickets.md)), the Slack archive time and the watcher ([Slack](slack.md)), [Health](health.md) in [five pages](#health-pages), importing maps and limits ([Flow maps](flow-maps.md)), calendars, reminders, the brief, people and the inbox ([Plan](plan.md)), the [Live boards](live-boards.md) switch (boards show in the chat that sent them; no settings of their own), and the [review before PR](review-before-pr.md). **None** as the connection turns Pull requests or Tickets off. Turning on a screen that has a skill (Live boards, Automations, Flow maps, Plan) asks which agents should get it: every Claude Code folder and every other agent found here, the ones without it already checked. **Install** copies it right away; **Not now** skips it. |
| **Agents** | **Agents this profile offers, in order** (the first one offered is the default), **If a Claude account reaches its limit** (account failover), and which accounts and agents the profile offers. |
| **Sessions and links** | **Open links with**, **Use this profile for folders without one**, and the environment variables of its sessions (values stored encrypted). |

#### Health pages

**Health** is the one screen whose settings are split into pages, because it reads from several
sources. In the navigation, **Health** under the open profile's **Screens** opens into its pages
(a second click closes it); the same pages are tabs at the top of the Health row.

| Page | What it holds |
|---|---|
| **General** | What is not tied to one source: the environments to watch, how often Health reads, the alert kinds, the metric alert rules and the quiet hours ([Health](health.md)). |
| **Elastic (ELK)** | The profile's Elasticsearch connection (URL, authentication, TLS, **Test connection**), the metrics of the file that count Elasticsearch documents and the file's log sources. |
| **Mixpanel** | The Mixpanel connections (**Connect Mixpanel**, with **Sign in with Mixpanel** when picked), the metrics of the file that read from Mixpanel and the file's `users` entries for Mixpanel. |
| **MoEngage** | The MoEngage connections (**Connect MoEngage**), the metrics of the file that read from MoEngage and its `users` entries. |
| **Metrics file** | Import, paste, export or remove the file, the ratios, the file's views, the ids a metric can name and a small example. See [Metric sources](metrics.md). |

Each source page shows its connections first, then its metrics (each row with the error the metrics
table gives, such as the connection a metric names not existing), then how to add more: import the
file, or ask an agent that has the `workhub-metrics` skill (the page offers to install it).


Old links into Settings keep working: a link to a former section (Tickets, Health, Plan, AI review…)
opens the active profile on the **Screens** page, on that screen's row.

#### Links to a screen's settings

Each screen with settings has an address that opens its page: the profile's **Screens** page with
that screen's row open and marked in the navigation. `profiles/<profile id>/screens#<screen>` opens
it for one profile, and the screen's name alone for the active profile:

| Screen | Active profile | One profile (`acme`) |
|---|---|---|
| Pull requests | `pullRequests` | `profiles/acme/screens#pullRequests` |
| Tickets | `tickets` | `profiles/acme/screens#tickets` |
| Slack (chat watcher) | `slack` | `profiles/acme/screens#slack` |
| Health | `health` (a page: `health#health-mixpanel`, `-elastic`, `-moengage`, `-file`) | `profiles/acme/screens#health-mixpanel` |
| Flow maps | `flowMaps` | `profiles/acme/screens#flowMaps` |
| Plan | `plan` | `profiles/acme/screens#plan` |
| Review before the pull request | `aiReview` | `profiles/acme/screens#aiReview` |

`profiles/acme` alone opens the profile's own page, `profiles/acme/folders` (or `agents`,
`sessions`) one of its pages.

## Profile › Agents

A profile's **Agents** page (**Profiles**, the profile, **Agents**) is one list, **Agents this
profile offers, in order**: a row for every account (such as "Claude Code · Personal", with its
config folder and its usage when Workhub has read it) and for every agent that runs with its own
sign-in. Agents and accounts the profile does not offer are listed too, greyed, after the offered
ones ("not offered in this profile").

- The **Offer** switch at the end of a row adds the account or agent to the profile, or takes it
  out. Once a profile offers a Claude account, Claude's own sign-in is no longer a row: the
  profile's Claude sessions always use one of its accounts.
- Drag a row by its ⋮⋮ handle, or use ↑ and ↓, to change the order. The first offered row has the
  **Default** badge: **New session**, opening a session from a pull request or a ticket, and the
  [review before PR](review-before-pr.md) when you picked no reviewer start with it.
- **Account switch** → **If a Claude account reaches its limit**: **Ask me**, **Automatic** or
  **Never**. The session continues with the next Claude account of the list, with the same
  context. With a single Claude account offered there is nothing to switch to, and the choice is
  off.

The order belongs to the profile. With two Claude accounts, **Personal** and **Work**, an "Acme
side project" profile can list Personal first and an "Acme web" profile Work first: each profile's
new sessions start on its own first account, and when that one reaches its limit the session moves
to the other.

## Search

Type in the box at the top of the navigation, or press ⌘/Ctrl+F while Settings is open. Every
setting's label, hint and help text is searched in the current language, without regard to case or
accents. Each result shows where it lives (Group › Section › Subgroup, and for a profile's setting
the page and screen), its label and hint. Enter (or a click) opens the section, scrolls to the
setting and highlights it for a moment; a profile's setting opens the profile that is open (else the
active one) on its page, and a profile's name opens that profile. The arrow keys move between results. Esc clears the search, and a second Esc closes Settings.

## Where settings live

**Settings → Advanced → Data** shows the folder with `config.json` (settings, never secrets) and
`secrets.json` (tokens, encrypted with the operating system keychain). Everything else Workhub
remembers between launches (open sessions, names, watcher state, spend, Plan, flow maps and their
history, live boards, History's search index) is in one database file, `workhub.db`, in the same folder; the row shows its path and size.
A copy `workhub-YYYY-MM-DD.db` is made in `backups/` about 30 seconds after the app starts and once
a day after that; **Back up now** makes a separate one, `workhub-YYYY-MM-DD-HHmm.db`, and **Show
backups folder** opens the folder. The newest 7 daily and the newest 7 manual copies are kept.
**Restore from a backup** lists them with their date, size and kind; **Restore…** asks first, then
checks the copy (a damaged one, or one made by a newer Workhub, is refused and nothing changes) and
restarts Workhub on it. Open sessions stop; `config.json` and `secrets.json` are not touched. The
database it replaces is kept as `workhub.db.before-restore-<timestamp>` and listed as "Before a
restore", so you can go back to it the same way. Restoring is available on this computer only, never
from a paired phone or the control endpoint. If the database ever has to be moved aside because it was damaged, a
notice in **Diagnostics and help** and in **Data** says where it went (see
[Troubleshooting](../troubleshooting.md#the-database)). The first start of this version moves the
JSON state files of earlier versions into the database and renames them to `.migrated`; see
[Troubleshooting](../troubleshooting.md#the-database). Workhub makes no network
calls except to services you configure and, if you turn it on, GitHub for update checks. There is no
telemetry. See [SECURITY.md](../../SECURITY.md) for what is stored where.

## Agents

**Settings → Agents** lists the agents installed on this computer and the accounts they sign in
with. Which of them a profile offers, in which order, and the account failover are set in each
profile (see [Profiles](profiles.md#accounts)).

Each agent has a card: its name, whether it is installed, and **Add account** (Kiro keeps one login
per computer, so it offers **Add variant**: the same login with other variables, command, model or
mode). The rows of the card are:

- **Sign-in of this computer · no extra account**: the agent's own login, used by profiles that
  offer the agent without an account. **Edit** shows its state, plan and usage, the default mode of
  its sessions and its usage ceilings.
- One row per account: its initial, name, plan (when the usage reading knows it), sign-in folder and
  where it is offered, for example *offered in Acme web (1st), Side project (2nd)* (its place in
  each profile's agent order). On the right, the most spent window with its ceiling
  (*5 h: 82 % · cap 90*). **Edit** opens the account's form in place.

The account form has **Name** (how it appears in New session: *Claude · Work*), **Sign-in folder**
(**Choose…**; an empty folder is a new login, Workhub runs the agent with `CLAUDE_CONFIG_DIR` or
`CODEX_HOME` pointing at it), the sign-in state, and **Offer in profile**: one switch per profile,
saved with the account. A new account is added at the end of each checked profile's agent list and
is offered there as soon as it is saved; which account goes first is decided in the profile. **More
options** holds **Model and permission mode when starting**, **Stop sending automatic work past
the…** (the 5 h and weekly ceilings of the account, see [Usage and budgets](usage.md#budgets-ceilings)),
and **Environment variables and command** (values go to the secret store). **Delete** removes the
account.

A profile that offers a Claude account no longer offers Claude's bare login. When a new account
would take the bare login away from a profile, the form says so and offers **Create “Personal”
pointing at ~/.claude**, which makes the computer's login an account of its own.

Under the Claude, Codex and Kiro cards, a switch turns their usage reading on (**Show plan usage**,
**Show credits left**). Off, no usage bars or login state are shown for that agent.

**Not installed · How to install them** lists the agents Workhub did not find, with how to install
each. They appear in the list once Workhub finds them in the `PATH`; **Search again** looks again.

### Workhub tools for agents

How agents in your sessions reach Workhub (Plan, automations, history, the review of their changes,
flow maps, and your other sessions: see [Agents that work with other sessions](sessions.md#agents-that-work-with-other-sessions)).
Two ways, which can be on together:

- **Give sessions the Workhub MCP server** (on by default): every new session except reviewers
  gets Workhub's MCP server, `workhub`, with tools such as `plan_today`, `inbox_propose`,
  `automation_save` and `history_search`. Claude Code (app and console view, except the console on
  Windows) and the ACP agents (Kiro, Codex, OpenCode) get it. Nothing to install. A session that
  is already open gets it when it starts again.
- **Skills**, per Claude Code folder (one row per Claude account): **Install** copies the
  `workhub-*` skills into `<folder>/skills`, **Update** replaces Workhub's older copies, **Remove**
  deletes them. A folder with the same name that you made yourself shows as **Your own copy** and
  is never touched.
- **Skills for other agents**: one row per agent that reads the same `SKILL.md` skills and has run
  on this computer (its home folder exists): Codex (`$CODEX_HOME/skills` or `~/.codex/skills`),
  OpenCode (`~/.config/opencode/skills`), Gemini CLI (`~/.gemini/skills`) and Kiro
  (`~/.kiro/skills`). Same **Install**, **Update** and **Remove**. Kiro only loads the skills an
  agent lists in its resources: add `skill://~/.kiro/skills/*/SKILL.md` to the agent you use.
- **Editing a skill**: the **Workhub skills** list above the folders has one row per shipped skill,
  with an **Edit** action. The editor shows the text agents get; change it (for example to add your
  team's own rules) and **Save**. The text must start with a frontmatter block (`---`) that has a
  `description:` line, which is what agents see first; Workhub sets `name:` to the skill's name.
  Save updates every copy Workhub installed (each Claude Code folder and each other agent); folders
  where the skill is missing or is your own are left alone. An edited skill shows an **Edited**
  mark, and **Restore Workhub's text** removes your version and puts Workhub's text back in the
  installed copies. Saving text equal to Workhub's also removes your version. Your versions are kept
  in the app's data folder, in `skills-own/<skill>/SKILL.md`. Workhub's updates never overwrite an
  edited skill: your version stays the one that is installed, until you restore Workhub's text. That
  also means an edited skill does not get what a new Workhub version changes in it (a new option of
  the endpoint it teaches, say): after an update, restore it or carry the changes into your text.
- **MCP outside Workhub**, per Claude Code folder: adds `workhub` to Claude Code's user settings
  (`claude mcp add-json --scope user`), so `claude` in any terminal reaches this Workhub while it is
  open. Not on Windows, where the endpoint's token changes at each launch.

The MCP costs little: Claude Code loads the tool definitions on demand. In a benchmark on the same
tasks (scripts/bench-agent-tools), the MCP took fewer turns, fewer tokens and less time than the
skills; the skills add the rules of when to use each call. See
[architecture](../architecture.md#agent-tools-mcp-and-skills) for the numbers.

## Connections

**Settings → Connections** holds the services Workhub reads. Each is set up once here; each profile
picks which one its screens use. Every connection says who uses it, for example *Used by Acme web ·
Pull requests*. **Edit** opens its form in place, with the fields its service needs; **Edit as text**
shows every option as `key=value` lines for anything the fields do not cover. Secrets go to the
secret store.

| Group | Add | Fields |
|---|---|---|
| **Code** | **Connect GitHub**, **Connect GitLab** | Name and host (empty: the public service). Workhub reads through the `gh` / `glab` login; no token is asked for. **Branches never deleted** (the branches **Close PR** never deletes) is shown once for the whole app. |
| **Tickets** | **Connect Jira**, **Connect Linear**, **Connect GitHub Issues** | Name, Jira site and account email, API token or key, project keys and statuses to hide; **Test**. GitHub Issues asks for no token (it reads through your `gh` login), only the **Repositories** to read. |
| **Calendars** | **Add calendar (ICS)** | Name, your address in the calendar and its private address; **Test**. How often a profile reads its calendars is set in its Plan. |
| **Slack** | | **Watch Slack channels**: the watcher (account and model, interval, hours, channels) and the **Tracking hook** that follows threads from sessions, for the whole app. See [Slack](slack.md). |
| **Metric sources** | **Connect Mixpanel**, **Connect MoEngage** (also on the **Mixpanel** and **MoEngage** pages of a profile's [Health settings](#health-pages), the same forms) | Id (the profile's metrics file names the connection by it), name, and what the source signs in with: Mixpanel's region, service account user name, project id and secret; MoEngage's API host, workspace ID and API key. **Refresh every** (15 minutes to 24 hours); **Test**. See [Metric sources](metrics.md). |
| **Health (Elasticsearch)** | **Connect** | URL, authentication (API key or user and password), TLS (system, pinned fingerprint or insecure); **Test**. **Read at most every** (how often any profile may read Elasticsearch) is shown once. |

## Prompts

Every instruction Workhub itself writes to an agent, grouped by where it is used: **AI review**,
**Continue elsewhere**, **Listen**, **Chat watcher**, **Sessions**, **Pull requests and tickets**
and **Health and flow maps**. Each row says when the prompt is sent; open it to edit the text.

- An edited text is used from the next time that prompt is sent, in every profile and whatever the
  language of the app. A text left as it is keeps following the default, also when a later version
  of Workhub changes it; an edited one stays as you wrote it. **Restore default** goes back.
- `{name}` placeholders are filled in when the prompt is sent; the row lists the ones it knows.
  Some are required (the row says which): that is where Workhub puts what it gathered, such as the
  diff, the messages or the error data. A text with an unknown placeholder, or without a required
  one, cannot be saved; leaving out an optional one only warns that its information will not be sent.
- Only the instruction is editable. Workhub always adds, as before, what it gathered, the reply
  formats it reads back (an AI review's findings and verdict), its notes that pasted data is
  untrusted, and the lines that keep a reviewer read-only.
- A profile's own review brief (**Profiles** → **Screens** → **AI review**) wins over the one here.
  The meeting brief is not here: it is edited per profile in **Profiles** → **Screens** → **Plan**.
- A text left blank goes back to its default; a prompt cannot be turned off from here.
- The texts are kept in `config.json`, under `options.prompts`. A new version of Workhub never
  overwrites them: it only changes the defaults of the prompts you left as they were. A text for a
  prompt this version does not have stays in the file, unused. A text over 20,000 characters is
  left out when the file is read; the rest are kept.

## Remote access

Pair a phone with this computer and choose what it may do: the relay address, this computer's
name and fingerprint, the QR code to pair, and the paired devices with their capabilities. See
[Remote access](remote-access.md).

## Notifications and alerts

**Settings → Notifications and alerts** is the one place that answers "does this notify me, and
when not?".

The first row holds **Notify me** (the master switch: off, Workhub shows no notification at all and
everything stays visible in the app), **Send test** and **Pause…** (1 hour, until tomorrow, or until
you resume; the menu bar icon has the same pause). While paused, the row says until when and offers
**Resume**. If the system does not let Workhub show notifications, the section says so and offers
**Turn on**.

**What notifies you** is a single table with one row per source:

| Column | What it holds |
|---|---|
| **When…** | What happens, in words: "A session finished replying", "A session is waiting for your permission or answer", "A session failed", and so on. |
| **Notify** | The switch of that source. |
| **Threshold** | Set for the whole app: edited in the row. Kept per profile: each profile's value, which opens that profile. "—" when the source has none. |

The rows are grouped:

- **Sessions**: replied (only when you are not looking at the session), waiting for you, failed.
  A session notifies once until you look at it, and its newest notification replaces the older
  one. The waiting row's threshold is the reminder: while a permission or a question still waits,
  Workhub notifies again every 5, 15, 30 or 60 minutes (15 by default), or never
  (**No reminder**). Sessions of an [automation](automations.md) notify only when they fail unless its
  **Notifications** field says otherwise.
- **Pull requests**: one row with how many events are on ("8 of 10 on"); open it for a switch per
  event (review requested, approved, changes requested, comments, CI failed or passing again,
  conflicts, new commits, merged, closed).
- **Agents**: "An account's usage crosses a threshold", with the thresholds in % (for example
  `80, 95`), saved when the field loses focus. It notifies once per threshold and usage window.
  This is the only place the usage thresholds are edited; ceilings stay with the accounts.
- **Health and metrics**, listing the profiles with Health on: environments that degrade, stop
  answering or recover; services that stop reporting, pods that go down and errors that worsen
  (both rows share one switch); metric alerts ("from High"); flow-map limits ("per map"). Their
  thresholds, minimum severity, business days and map limits are kept per profile, so the table
  shows each profile's value and opens it.
- **Work**: tickets, meetings (each profile's reminder lead time, set in its Plan), Slack and
  automations.

Channels (system notification or menu bar panel) are not a column: the app-wide sources always use
both. Health alerts can still pick their channels per kind, with the Health screen of each profile.

**When not to notify** holds the quiet hours. They hold back Health, metric and flow-map alerts;
sessions and meeting reminders always come through. Quiet hours are kept per profile: with one
profile they are edited right there, with several each profile's hours are listed with a link to
the profile.

**App icon and menu bar** holds the app icon badge, which counts the sessions that need you (Dock
on macOS, taskbar on Windows, launcher on Linux) and goes away as you look at them, and, on macOS
and Windows, what the menu bar panel shows: meetings (and how many), Plan tasks, pull requests,
Health, usage and recent notifications, each a chip that turns on or off.

## Read aloud

**Settings → General → Voice** reads each finished reply aloud with a voice installed on your
computer: pick the voice and speed on one row, **Test** them, and choose whether new sessions start
with it. A session's own switch (in
its sidebar menu) overrides the default. Sessions opened by automations, reviews or Slack start with
it off. Stop speaking with ⌘/Ctrl+Alt+. .

**Model to summarize before reading** is the Claude model the chat's **Listen** button summarizes a long agent message
with before reading it (a list of Claude models with **Other…**; empty: **haiku**). Each summary is a small paid query on the session's
Claude account; a small model costs the least. See [Sessions](sessions.md#the-composer).

## Language

The interface is available in English and Spanish. Agents answer in the language you write to them.

## Environment variables (development)

Demo and data-folder variables are listed in the [README](../../README.md#development).
