# History

**History** (⌘/Ctrl+6) lists the sessions of every configured account and agent, grouped by folder.
It reads the agents' own session files, so it also shows sessions that were not started in Workhub.
Sessions in temporary folders are not listed, unless the search is a session's exact id (as when
you open one from Usage and reports).

The page header shows when the list was last read (**Updated 14:07**) and **Refresh**, which reads
the sessions again. The search box sits under it.

## Find and filter

- **Search sessions** finds every word you type in the title, first prompt, folder, branch and
  session id of every session, and in the conversation of Claude Code sessions (what you wrote and
  what the agent answered; tool output is left out). Kiro, OpenCode and Codex sessions are found by
  title, prompt, folder and branch only: Workhub cannot read their conversations yet. The last word
  also matches the start of a word (from two letters on), accents do not matter (`cancion` finds
  `canción`), and any part of a title, prompt, folder or branch matches too (`gateway` finds
  `PaymentGateway`).
- With words in the box the results are one list, best match first, each with the text around the
  match highlighted and its folder (hover it for the full path); **Show more** loads the next 50. The filters below still apply.
- Filter by **Agent**, **Profile** and **Account**; each filter shows only when there is a choice
  to make (two or more of them), and **Hide automations** when there are automation runs. With any
  filter showing, the search box keeps a line of its own and the filters sit under it.

### Older sessions

To keep start-up quick, History reads the newest 400 sessions of each account from their files.
Older sessions that are already in the search index stay listed and searchable without being read
again (Claude Code; for Kiro, OpenCode and Codex they stay in the index but are not listed). When an
account has more, the end of the list says so and **List older sessions** reads 400 more of each
account, which are then indexed and stay listed from then on. A session leaves History and the
index only when its file is gone.

### The search index

The search uses an index Workhub keeps on this computer, inside its database (`workhub.db`, so the
copies in `backups/` hold it too); nothing is sent anywhere. It is built from the agents' session
files the first time Workhub starts with this version, then kept up to date every few minutes and
shortly after a session stops, reading only the sessions that changed (or were renamed). While it
builds, **Indexing… done/total · results may be incomplete** shows under the search box; sessions
not indexed yet still match by title, prompt, folder and branch, without an excerpt. A very long
conversation is indexed up to about 2 MB of text. The index takes about twice the size of the text
it holds (tens of megabytes for a few hundred long sessions); it is a cache, rebuilt from the
session files when needed.

On a paired phone, the search icon on the Sessions screen searches the same index, limited to the
profile's folders (see [Remote access](remote-access.md)).

## Resume

At rest a row shows only the session: its title, date, branch and agent. A click selects it; the
arrow keys (and Home, End) move the selection along the list.

- **Enter** or a double click on a session continues it in the app. **Resume** does the same; it
  shows on the selected row and on the row under the pointer or holding the focus. A session that
  is already open shows **Open**, and resuming it shows it instead of starting it again.
- The **⋯** of the row (shown with the pointer or the focus on it, and on the selected row) and a
  right click open the same menu: **Resume in the App**, **Resume in Console** (the agent's
  terminal UI; Claude Code only, the other agents have no terminal view in Workhub), **Reveal
  Folder**, **Copy Session ID** and **Tags…** (labels for
  [Usage and reports](usage.md#usage-and-reports)).

Claude Code, Kiro, OpenCode and Codex sessions can be resumed. A resumed conversation replays its
earlier messages and marks where it resumed. ACP agents first try `session/load`; when the agent
supports `session/resume`, Workhub also tries that if loading is unavailable or fails. Resume
restores the agent's stored context without replaying messages into the window. Claude Code and
Codex chats show their earlier messages from the agent's own transcript; for Kiro and OpenCode the
agent can remember a conversation whose earlier messages the chat does not show.

If both attempts fail for Codex, the session shows the agent's error and keeps the original
session id; it does not start an empty conversation in its place. If the error says another Codex
client owns the session, close that conversation in the Codex app, CLI or IDE, then retry from
History. Workhub does not take over an active writer. An unsupported resume, or a failed resume
for another ACP agent, still starts a new conversation with a **New conversation** notice: any
earlier messages shown are history only and the new agent does not remember them. An agent you
define in `config.json` can behave like Codex with `"strictResume": true`.

Runs of an automation reuse its open session and are grouped in History.

You can also resume from a folder (**Resume session…** in the folder's menu in the sidebar), and from
a pull request or ticket, where **Past sessions** lists earlier sessions that mention it and why they
matched (same PR, same branch or same ticket).

## Agents and the history

An agent in a Workhub session can read the history through the local control endpoint
(`skills/workhub-automations`): `GET /v1/history` lists past sessions newest first, filtered by
`agent`, `automation` or `folder`; with words (`q`) it searches the index like the search box,
best match first, and each match carries the text around it (`snippet`); `GET /v1/history/<agent>/<session id>` returns the
last messages of one of them, with text shortened and tool output and images left out. It cannot
resume, rename or change a past session. These calls need the session's own token
(`WORKHUB_SESSION_TOKEN`); without it they are refused.

Next: [Usage and budgets](usage.md).
