# A session on the phone

Part of [Remote access](remote-access.md). A session's screens (its chat, its changes, a
sub-agent) take the whole screen: they have no bottom bar.

## The chat

The chat takes the whole screen, with the prompt box at the bottom. Its text follows
**Settings → Text size**, at the size of the lists' text or larger.

You can write while the agent works: with text in the box, **Send** shows beside **Stop**. Claude Code
takes the message into the work it is doing; an agent that cannot gets it when its turn ends. A
message that could not be sent says so and goes back in the box.

**Listen**, under each finished reply, plays it on the phone. The computer does the work, as with
[Listen on the desktop](sessions.md): a long reply is first summarized on the session's Claude
account (one small paid query), then read with the voice and speed of **Settings → General →
Voice** (with **System voice**, the best installed voice of the phone's language). Nothing sounds on
the computer. **Pause** and **Stop** show while it plays, and hearing the last one again asks nothing
of the computer. When the phone does not let the sound start by itself, tap **Play**. The button
shows with a computer that runs macOS and this version of Workhub or a later one.

Opening a chat again shows what was said. With an agent the computer reads back (Claude Code,
Codex and the other built-in agents), the phone loads the stored conversation, a page at a time
as you scroll up. With an agent that keeps no conversation of its own (the demo agent, a custom
ACP agent), the phone loads the chat the computer itself keeps for the session: your prompts, the
agent's replies and its tool calls, so reloading the phone or coming back later no longer empties
it. That chat lasts while Workhub runs: after the computer's app restarts, such a session starts
empty again.

Under the title, a warning pill names the permission mode only when the session's tools run
without asking (for example *Bypass permissions*). Any other mode, or one the agent does not
report, shows nothing.

## The strip over the prompt box

A row of pills sits right over the prompt box. Each pill shows only while it has something:

| Pill | Shows | Tap it for |
|---|---|---|
| **Stage 2 of 3** | the chat's live board, at the stage it is in (its title when it has no stages) | the board's stages and its agents; the whole board, with its log and tables, stays on the computer |
| **3 changes** | how many files the session changed on its branch | the changed files; a file opens its diff, **See all the changes** opens the Changes screen |
| **2 agents** | the sub-agents at work | each one; a row opens its conversation |
| **1 in the background** | tasks the agent left running (a command, a watcher) | what each one does and for how long |

Each pill opens a sheet from the bottom; close it with its X or a tap outside it.
The changes are read when the chat opens and again each time the agent finishes a turn. The board
pill needs a computer that shares live boards with paired devices; until then it does not show.
The phone only reads a board: it cannot send, change or remove one, and a profile with Live boards
turned off shows none.

Permission requests and questions that wait for your answer are pinned above the strip, in an area
that scrolls and never takes more than about half the screen, so the strip and the prompt box stay
in view while you answer.

## Closing a session

**⋯** at the top right holds **Changes** (also when the strip shows none) and **Close session**.
Closing asks first, and it ends the session on the computer too. The back arrow only leaves the
chat.
