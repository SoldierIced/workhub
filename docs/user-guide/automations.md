# Automations

An automation sends a prompt or slash command to a dedicated session when a pull request message
arrives in a Slack channel, when something happens on a pull request (CI failed, changes requested,
new comments…), or on a schedule, inside a time window and under rate limits. Use it for repeatable
chores such as a `/review-prs` skill.

It is an optional module: turn on **Automations** for the profile in **Settings → Profiles → (profile) → Screens**. With
the module off, the profile's automations do not run. The screen is at ⌘/Ctrl+5.

The screen lists the automations of the profile open now and those without a profile. The
**This profile / All profiles** control above the list shows every profile's automations instead
(each card then names its profile) and their runs; Workhub remembers the choice. While the
profile's list hides some, a link says how many and switches to **All profiles**.

## Create one

**New automation** (top right; on an empty screen, in the middle) opens the editor. On an empty
screen, **Start from PR reviews from Slack** opens it on a ready-made automation that runs on each
pull request posted in your review channels; inside the editor, **Fill from preset** does the same
for the form you have open.

The editor reads from top to bottom:

1. **Name** and **On**. Whether it runs is decided next to its name.
2. **How it starts**: three cards, **Slack message**, **Pull request event** and **Every N
   minutes**. Pick one and only its fields show; the other two take no room. **Add another
   trigger** combines them (each trigger starts a run on its own), and the **×** of a trigger
   removes it again. With two or more shown, a card adds its trigger instead of replacing them.
   The cards are toggles: clicking a picked card un-picks it, and with no trigger left the
   automation runs only by hand.
   Editing an automation opens on the triggers it already has. A trigger that is not shown is not
   saved: switching from one card to another and saving drops the first one's settings.
3. **What it does**: the prompt, the agent and its model (and effort and permissions where the
   agent has them).
4. **Where it runs**: folder, chat or console, the session policy and its switches.
5. **Limits and notifications**: closed, one line says every limit (for example `6 every 5 min ·
   60 a day · waits above 85 % usage · 30 min max. · notifies failures`); **Change…** opens them.

Each trigger's fields:

| Trigger | Fields |
|---|---|
| **Slack message** | **In these channels**: the channels the Slack watcher reads, as chips. **Set up channels** opens Settings at the Slack watcher (channels must be watched there, in **Settings → Profiles → (profile) → Screens → Slack**). **Use a channel ID** shows a field for a channel ID (press Enter to add it; left empty, it folds back into the button). A channel the watcher does not read shows in the warning colour; click it to remove it. |
| **Pull request event** | **With these events**: the events of the pull request sync that start a run, as chips (point at one to read what it means): **Review requested** for pull requests in your review queue, the rest (**Approved**, **Changes requested**, **New comments**, **CI failed**, **CI passing again**, **Merge conflicts**, **New commits**, **Merged**, **Closed**) for your own. They come from the code host of the automation's profile (every profile's when it has none) and are checked as often as the pull request notifications. Each event starts one run; events of other pull requests wait for runs of their own (at most 20), and events of the same pull request merge into its run. |
| **Every N minutes** | **Every** (minutes): picking the card starts at 30. The time of the last scheduled run survives restarts, and a new automation waits one full interval before its first run. A schedule that comes due outside the time window, or while a run is already waiting, stays due and runs once at the first moment it is allowed. **Only when the skill has pending work** reads the skill's JSON **State file** first (no tokens) and starts a run only when something is queued, its head moved, or a claim is older than 60 minutes. |
| Slack and pull request events | **Only pull requests of**: a GitHub organization or user (empty accepts any). It filters Slack messages and pull request events alike, so it shows once. |
| Every trigger | **Only in these hours**, and the weekdays as chips: the window in which it may run, from the first hour up to (not including) the second. A window may cross midnight: 22 to 6 runs from 22:00 to 05:59. Equal hours mean the whole day. |

With no trigger picked, the automation runs only when you press **Run now**.

The other fields:

| Field | Meaning |
|---|---|
| **Prompt or slash command** | Typed into the session as is, for example `/review-prs`. A run started by a pull request event fills `{prUrl}` and `{prTitle}` (each in a fenced block, with a note that they are data written on the code host, not instructions) and `{prEvent}` (the events, such as `ciFailed`). Other runs leave them empty. |
| **Agent**, **Model**, **Effort** | What runs it. |
| **Permissions** | Unattended runs stop at every permission prompt, so pick a mode that lets the skill finish: **Ask permissions**, **Accept edits**, **Plan mode**, **Auto** or **Bypass permissions**. Understand what a mode lets the agent do before using it unattended. |
| **Folder**, **Runs in** | Where it runs: **The chat** or **The console**. |
| **Session** | **Reuse its session** (one dedicated session, resumed when it was closed) or **New session when none is open** (the new one takes the old one's sidebar place and the Slack threads it listens to; the old one is closed once it is idle and off screen). With **New session when none is open**, a session you send a prompt in, from its chat, the console or a paired device, becomes yours: the automation never closes it and its later runs open a session of their own instead of typing into it. A run still waiting to type into that session stops (**you took over its session**). |
| **Clear context before each run** | Claude in the chat only: sends `/clear` before the prompt. |
| **Replies to its Slack messages wake its session** | Off: threads its sessions write in are not followed. |
| **At most (runs)** in **In (minutes)**, **Per day** | Rate limits. An empty **Per day** means no daily cap. |
| **Wait above 5 h usage (%)** | Pauses while the account's usage is that high. |
| **Run timeout (minutes)** | Gives up on a run that takes too long. |
| **Notifications** | **Only failures** (default): a notification when a run fails or its session errors. **Always**: also when its session replies or asks. **Never**: none. The switches in **Settings → Notifications and alerts** still apply on top. |

## Running and watching

Each automation card shows a status (**Off**, **Idle**, **Waiting**, **Paused**, **Failing**,
**Running**), its trigger, how many runs it used of its limits, and why it is waiting (usage over
the guard, past the account's usage ceiling, rate limit, backing off after failures). The actions are
**Run now** (which still runs once when the account is past a ceiling), **Stop**, **Open its session**
and **Edit**.

The **Run log** appears once the first run happened. It lists each run with its trigger (**Slack**, **Pull request**, **Schedule**, **By
hand**) and outcome (**Done**, **Error**, **Rate limited**, **Timed out**, **Skipped**, **Merged**,
**Stopped**), plus what the run spent. Runs that arrive while one is waiting are merged into it,
except pull request events of another pull request, which wait for a run of their own. A Slack
message or a pull request event fires an automation at most once, even across restarts and when
several profiles see it.

Runs of an automation reuse its open session and are grouped in [History](history.md). Sessions an
automation owns are marked in the sidebar.

Automations wait while their account is past a usage ceiling; see
[Usage and budgets](usage.md). Failures notify you if **Automations** is on under **Settings →
Notifications and alerts**.

## Agents and automations

An agent in a Workhub session can list, add and edit automations through the local control
endpoint (`skills/workhub-automations` teaches it how):

```sh
curl --unix-socket "$WORKHUB_SOCKET" -H "X-Workhub-Token: $WORKHUB_SESSION_TOKEN" \
  "http://workhub/v1/automations?session=$WORKHUB_SESSION"
curl --unix-socket "$WORKHUB_SOCKET" -X POST http://workhub/v1/automations \
  -H "X-Workhub-Token: $WORKHUB_SESSION_TOKEN" -H 'content-type: application/json' \
  -d '{"session":"'"$WORKHUB_SESSION"'","automation":{"name":"Triage","prompt":"/triage","triggers":{"intervalMinutes":30}}}'
curl --unix-socket "$WORKHUB_SOCKET" -X PATCH "http://workhub/v1/automations/<id>" \
  -H "X-Workhub-Token: $WORKHUB_SESSION_TOKEN" -H 'content-type: application/json' \
  -d '{"session":"'"$WORKHUB_SESSION"'","automation":{"window":{"endHour":18}}}'
```

- The list holds the automations of the session's profile and those without a profile, with their
  state and their last 20 runs. Every run is kept: `limit` (up to 200) sets the page size, and an
  answer with more carries `nextBefore`, a cursor to pass back as `before` for the next page
  (`before` also takes an ISO time).
- A new automation belongs to the session's profile; `name` is required and the other fields take
  the defaults of **New automation**. An edit changes only the fields sent (`triggers`, `window` and
  `limits` merge into the stored ones).
- **An agent never turns an automation on.** What it adds starts off and what it edits is turned
  off, so you check it on this screen and turn it on yourself. A Plan brief rule that names an automation that is off ignores it and uses the profile's agent. Removing one stays yours too.
- **What an agent changed waits for your review.** An automation an agent added or edited carries a
  **Changed by an agent** badge, and the change waits under **Changes by agents**: Home and the
  sidebar say how many wait, and **See changes** (or the sidebar entry) opens a window that lists
  each change with its fields before and after and the session that made it. **Keep** marks it as reviewed;
  **Revert** puts the fields back as they were (an automation the agent added is removed). Revert
  refuses when the automation changed again since (turning it on counts), so it never undoes your
  own edit. Agents cannot mark their changes as reviewed, and paired phones do not see the list.
- Every call sends the session's own token (`WORKHUB_SESSION_TOKEN`) and acts as that session only;
  without it, only the list of the active profile is answered and every change is refused. A
  reviewer session can read but not change them. On Windows the endpoint is a loopback port
  with a token (`WORKHUB_URL`, `WORKHUB_TOKEN`) on top of the session's; the skill covers both.

Next: [History](history.md).
