# Keyboard shortcuts

On macOS the modifier is ⌘. On Windows and Linux use Ctrl in its place.

## Navigation

| Shortcut | Action |
|---|---|
| ⌘/Ctrl+1 | Home |
| ⌘/Ctrl+2 … ⌘/Ctrl+9 | Until you arrange the top bar, the keys you always had: Pull requests, Tickets, Slack, Automations, History, Flow maps, Health, Plan. Once you arrange it, the screens it shows, in its order (Sessions aside, which keeps ⌘/Ctrl+0); the tooltip of each screen and the command palette show its key |
| ⌘/Ctrl+0 | Sessions |
| ⌘/Ctrl+, | Settings |
| ⌘/Ctrl+K | Command palette (also **Search or go to…** in the top bar): the screens, sessions, actions and Settings sections; type to find those and much more ([The command palette](#the-command-palette)); ↑/↓ choose, Return runs, Esc closes |

A screen you switched off has no key: open it from ⌘/Ctrl+K or from the **View** menu, which lists
every screen, or from **More** in the top bar, which lists it too. The View
menu shows ⌘1 and ⌘0 only, since ⌘2 to ⌘9 follow the order each profile gives its bar.

### The command palette

⌘/Ctrl+K, or a click on **Search or go to…**. With nothing typed it lists the screens (each with
its key), the open sessions in sidebar order, **New session**, **Customize the bar…** and the
Settings sections. Type and it searches, in one list ranked across everything, each row saying
what it is:

| Kind | Found by | Opening it |
|---|---|---|
| Screen | Its name in English or Spanish (**health** or **salud** find Health in either language), its plain words (**alerts**, **métricas**, **pr**, **review**) | Shows the screen |
| Tab of Health or Plan | Its name (**Health › Metrics**, **Plan › Milestones**) | Shows the screen on that tab |
| Session | Its name, folder, agent or state | Shows it (a stopped one starts again) |
| Action | **New session**, **Customize the bar…** | Does it |
| Setting | A Settings section, any setting by its name or its hint, a profile by its name | Opens the Settings window on that page and that row, marked, as the window's own search does |
| Pull request | Its title, number (**42** or **#42**), repository, branch or author | Shows it in Pull requests |
| Ticket | Its title or key | Opens it in its window |
| Flow map | Its name, id, group or description | Shows it in Flow maps, on its environment |
| Plan task, Milestone | Its title (a task also by its ticket or area) | Shows Plan with its sheet open |
| Automation | Its name or prompt | Opens its editor in Automations |
| Past session | Its title, first prompt, folder or branch | Shows it in History |
| Your message, Agent reply | A few words of what you sent, or of what the agent answered, in the open sessions | Shows the session with its find bar on those words and that message's match current |

Case and accents never matter (**metricas** finds **Métricas**). A screen, setting or thing whose
name holds what you typed comes before a session or a message that only mentions it, so **health**
shows the Health screen above a session called *health-metrics*, and your own messages come before
the agent's answers. Each kind shows a few results at most, and when nothing matches the palette
says so. Pull requests and tickets are the ones their screens last loaded; the palette never asks
the code host or the tracker again while you type.

### The top bar

From the left: the sidebar button, **Home** (the house, always first), the screens you show, the
**Search or go to…** field (it opens the command palette), **New** and Settings. **Sessions** counts
the sessions that need you (ready to review, waiting for an answer, failed) and stays lit inside any
session.

**Customize the bar…** (right-click the bar, or find it with ⌘/Ctrl+K or in **More**) lists every
screen the profile has, with a switch to show it at the top or not and a handle to drag it to
another place. From the keyboard, ↑/↓ go from screen to screen and Alt+↑/↓ (⌥↑/⌥↓ on macOS) move
the focused one. The number before a screen is its place in the bar. Each profile keeps its own
arrangement; **Reset** goes back to the default (every screen, Sessions first). Esc closes the
panel and puts the focus back where it was when you opened it.

In a narrow window the screens keep their names: the search field gets shorter first, then the last
screens move behind **More**. **More** is always in the bar: it also lists the screens you switched
off and **Customize the bar…**. **More** is lit while the screen you are on is one of them, and shows a dot while one of the
screens that did not fit has something for you (a count, or Health not healthy).

## Sessions

| Shortcut | Action |
|---|---|
| ⌘/Ctrl+T | New session with the profile's preferred agent |
| ⌘/Ctrl+L | New session with the first agent in the File menu |
| ⌘/Ctrl+Y | New plain shell session |
| ⌘/Ctrl+Shift+N | Open the session in a new window |
| ⌘/Ctrl+Shift+W | Close the session |
| ⌘/Ctrl+Alt+1 / 2 / 3 | Show as App / Show as Console (Terminal) / Show as Shell |
| ⌘/Ctrl+Alt+↓ / ⌘/Ctrl+Alt+↑ | Next / previous session, in sidebar order (wraps around; sessions in folded groups count) |
| ⌘/Ctrl+J | Next session that needs you (a question or permission waiting, an unread reply, a failure); press again to cycle through them |
| ⌘/Ctrl+F | Find in the session's conversation (also the search button in the session bar): opens the find bar; Return / Shift+Return go to the next / previous match, Esc closes it |
| ⌘/Ctrl+Shift+A | Answer the session's pending permission request or question: the focus moves to the oldest one |
| 1-9 | With the focus on a permission request, pick its first, second… button |

## Composer

| Shortcut | Action |
|---|---|
| Return | Send |
| Shift+Return | New line |
| Esc | Interrupt the agent |
| ↑ | In an empty composer, or with the caret on the first line: the session's previous prompt (up to the last 50) |
| ↓ | While going through earlier prompts: the next one, then back to what you were typing |
| Esc | While going through earlier prompts: back to what you were typing |
| Paste | Attach images |
| @ | Open the file menu (a path after the `@`): ↑/↓ choose, Return or Tab inserts the path, Esc closes it |
| / | At the start of the composer: the command menu, with the same keys |

## Terminal

| Shortcut | Action |
|---|---|
| Shift+Return | In the agent's Terminal view: new line in its prompt (sent as Alt+Return) |

## Other

| Shortcut | Action |
|---|---|
| Alt+↑ / Alt+↓ | Move the focused session or group up or down in the sidebar (also in its row menu) |
| ⌘/Ctrl+Return | Send all comments, in the **Review changes** window |
| ⌘/Ctrl+Alt+. | Stop reading aloud |
| Esc | Leave selection mode in Health |
| Reload | View menu: reloads the window. Workhub also does it by itself if a window crashes; your sessions keep running and their chats come back |
| Zoom | View menu: reset zoom, zoom in, zoom out, full screen |

The key assigned to **New {agent} Session** in the File menu follows the agent order; only the first
agent gets ⌘/Ctrl+L.
