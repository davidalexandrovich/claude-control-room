<p align="center">
  <img src="build/icon.png" width="112" alt="">
</p>

<h1 align="center">Control Room</h1>

<p align="center">
  <b>Every Claude Code session on one screen.</b><br>
  See which one needs you, and answer it right from your menu bar.
</p>

<p align="center">
  <img alt="macOS menu bar app" src="https://img.shields.io/badge/macOS-menu%20bar%20app-1f2937?logo=apple&logoColor=white">
  <img alt="Runs only on your Mac" src="https://img.shields.io/badge/runs-100%25%20local-0f766e">
  <img alt="Made for Claude Code" src="https://img.shields.io/badge/made%20for-Claude%20Code-d97757">
</p>

<p align="center">
  <img src="docs/images/hero.png" alt="The Control Room dashboard, with the menu bar panel open over it" width="100%">
</p>

<p align="center"><sub>Real screenshots of the app. The sessions are samples from <code>npm run demo</code>.</sub></p>

---

You run five Claude Code sessions. You switch to email for a minute.
One session asks for permission. Another one asks you a question.
Forty minutes later, both are still waiting for you.

**Control Room fixes this.** It lives in your Mac's menu bar and watches every session for you.
When a session needs you, you see it right away, and you answer with one click.
No more searching through terminal tabs.

## What you get

- 🔍 **It finds every session.** Start `claude` in any terminal, and it shows up a moment later.
- ⌨️ **No terminal needed.** Start a session here with **New session**, and type to it in its console in the dashboard.
- 🎛️ **Model, effort and mode on every tile.** Click one in the tile's footer to change it for that session.
- 🚦 **Live status in plain words:** working, needs your approval, asked you a question, waiting for your reply, idle, inactive. A question that Claude writes in its reply counts too.
- ✅ **Approve, reject and answer** from the dashboard or from the menu bar. You see the exact command first.
- 📱 **Take a session to your phone.** Click **rc** on its tile, and the session shows up in the Claude app under the same name. It keeps running on your Mac.
- 🏷️ **The same names as your VS Code tabs.** A tile shows the name of its terminal tab. Rename a session here, and its tab gets the new name too.
- 🗣️ **Plain-English summaries.** Each session says what it works on in one short sentence. Anyone on the team can read it.
- 🔀 **Git and GitHub on every tile:** branch, changes, pull request, checks and review.
- 🗂️ **Your sessions, sorted into projects.** Pick a project when you start a session, or put a running one in it. Every tile shows its project.
- 🧭 **A coordinator for a project.** One session splits the work into tasks and starts a session for each, on a branch of its own. The sessions report back to it.
- 🌐 **Projects on claude.ai work on your Mac.** Connect a folder once. Threads of your projects can then run in it, and they show here with your other sessions.
- 📊 **Your Claude usage:** the 5-hour and weekly limits, with their reset times.
- 🖥️ **Made for many screens.** Put a wall of sessions on any display, or pop one session out to its own window.
- 🔔 **Alerts with on/off switches:** desktop notifications and a soft chime.
- 🧹 **Safe cleanup.** Close a session and delete its worktree, with clear advice about unsaved work.
- 💤 **Less memory, less battery.** A session that is idle for 2 hours goes to sleep and gives its memory back. One click wakes it where it stopped.
- ☕ **Keep awake.** One switch keeps your Mac awake, even with the lid closed, so long runs can finish.

> [!TIP]
> **Want to look first?** Run `npm install && npm run demo`, then open http://127.0.0.1:4318.
> You get the real app with sample sessions. The demo reads nothing from your Mac.

## A quick tour

### It lives in your menu bar

<table>
  <tr>
    <td width="44%"><img src="docs/images/menubar.png" alt="The menu bar panel: two sessions need you, live sessions, Claude usage and quick switches"></td>
    <td>
      <p>Click the icon next to the clock. A panel opens with:</p>
      <ul>
        <li><b>Needs you:</b> each waiting session, with <b>Approve</b>, <b>Reject</b> or its answer buttons.</li>
        <li><b>Sessions:</b> everything that runs, newest first, with its PR. A green phone means the session is on your phone too.</li>
        <li><b>Claude usage:</b> your 5-hour and weekly limits.</li>
        <li><b>Quick switches:</b> notifications, sounds and keep awake.</li>
      </ul>
      <p>The number next to the icon shows how many sessions wait for you.
      Right-click the icon for a menu: open the dashboard, show the wall on a display, open at login, or quit.</p>
    </td>
  </tr>
</table>

### Every session on one screen

<img src="docs/images/dashboard.png" alt="The dashboard: an overview on top and a wall of session tiles below">

The overview on top counts your sessions, lists what needs you, and shows your pull requests and usage.
You can arrange its cards the way you like:

- **Minimize a card:** click its **−**. It becomes a small chip beside the other cards, showing what matters, such as `Needs you 2`. The chip turns amber while something needs you. Click a chip to bring its card back.
- **Resize cards:** drag the gap between two cards to make one wider and the other narrower. Double-click a gap to go back to the usual widths.
- **Minimize all of them:** click **^** in the top bar. The cards fold into one slim row of chips, so the wall, and the console in Focus, get the room. Click it again to bring back the cards you had open.

Your arrangement is kept on this Mac.
Below it, each session is a tile, like a monitor on a wall. The label on its top edge says which [project](#projects) it is in. Every tile has three parts:

- **Top:** the name, the **rc** button, the task in plain English, and chips for the PR, the story and the branch.
- **Middle:** the status, big and clear, with buttons when the session needs you.
- **Bottom:** model · effort · repository, and a ring that shows how full the context window is.

The session you used last comes first, in its [project](#projects): the one you last sent a message, from any terminal, or typed to, answered or changed here.
Claude's own work does not move a tile, so the wall holds still while sessions run.
Drag a tile anywhere to put it there. It stays there until you use that session again.

Right-click a tile, or a row in Focus, for everything you can do to that session without opening it:
answer it, open its console, rename it, change its model, effort and mode with one click each,
put it in a project, send it to your phone, open its PR, put it first or last, copy its resume command, or close it.

### Projects

Put sessions that belong together in a project, such as "Checkout" or "Code reviews".
The label on the top edge of every tile says which project its session is in, at every tile size.

- **For a new session:** pick a project in **New session**, or choose **New project…** there and type a name.
- **For a session that runs:** click its label, and pick another project, a new one or none. The same label is in its details. Its right-click menu has a **Project** row too.
- **For several at once:** click the number on each tile to mark it, then click **Project…** above the tiles.

This only sorts the session. Its work goes on, and it stays in its project after a restart.

- **On the wall,** the tiles of a project stay together. Drag a label left or right to move the whole project.
- **In Focus,** each project has a header over its sessions, and sessions in no project come last. Click a header to fold it. A folded project still shows a dot when one of its sessions needs you.
  Drag a header up or down to move the project. Drag a session among the rows of another project, or onto its header, to move it there.
  To make an empty project, right-click the empty space in the list, type a name and press `Enter`.
- **Right-click a label or a header** to start a session in that project, rename it, move it or remove it. When you remove a project, its sessions stay.

These projects are Control Room's own, and don't show on claude.ai. A session you start yourself can't join [a project on claude.ai](#projects-on-claudeai): Claude Code has no way to do that.

#### A coordinator for a project

Right-click a project and click **Start coordinator…**. Pick the repo and say what the project is.
The coordinator splits the work into tasks. For each task it starts a session in the project, on a git worktree and branch of its own.
It does not ask you before it starts a session. You still approve each session's own tools, as usual.
Each session messages the coordinator when it finishes, gets stuck or needs a decision. The coordinator steers them the same way.
Its label says **Coordinator**, and it comes first in its project.
When it has stopped, **Restart coordinator** in the project's menu continues the same conversation.

**A session you start in the project yourself** knows the coordinator too, and tells it when a task is done.
Both must be on the same Claude account, because Claude Code sends no messages between accounts. **New session** says so when they are not.
A session you put in the project later is not told about the coordinator.

**You can also give the job to a session you have.** Right-click a session in the project, and click **Make it the coordinator**.
It keeps its own work, and it can start sessions in the project too. Control Room types one message in its console that says how.
**No longer the coordinator** in the same menu takes the job away again. The sessions of the project stay.

### Projects on claude.ai

A [project on claude.ai](https://code.claude.com/docs/en/claude-projects) is one conversation where Claude plans the work and gives each task to a thread.
A thread runs in the cloud, or in a folder on your Mac that you connected. Click **claude.ai projects** at the top to connect one:

1. Pick the folder and the Claude account that has the project, and click **Connect**. If Claude Code asks you something first, its console opens there for your answer.
2. On claude.ai, open the project. Pick **Work locally** from the **+** menu, and write what you want done.
3. Claude asks to use the folder. Click **Allow once**. The thread starts on your Mac.

The thread shows here like your other sessions, with its status, branch, changes, pull request and memory. Its tile says **claude.ai**.
When it needs you, it is in **Needs you**, and **Open** takes you to it on claude.ai. You type, approve and answer there.

- **It stays connected.** Control Room keeps `claude remote-control` running in the folder, even while the app is closed. When that stops by itself, the app starts it again, and **claude.ai projects** says why it stopped.
- **Each thread gets a git worktree of its own,** so two threads never change the same files. You can turn that off when you connect the folder.
- **Threads run in auto mode.** Claude edits files and runs commands without asking you each time. Your own permission rules and hooks still count.
- **Your phone can start a session there too:** in the Claude app, under **Code**.
- **Disconnect** also stops the sessions of that folder. Connect it again within about 4 hours, and claude.ai can go on with them.
- **It uses memory.** Each connected folder keeps one Claude ready, also when no thread runs. Disconnect the ones you don't use.
- **Threads in the cloud don't show here.** Claude Code has no way to list them for other apps.

**A project on claude.ai, or a coordinator here?**

| | Project here, with a coordinator | Project on claude.ai |
|---|---|---|
| Where the sessions run | on this Mac | in the cloud, or on this Mac |
| Where you type | in their consoles here | on claude.ai, or in the Claude app |
| Who approves the tools | you, as usual | auto mode |
| When your Mac sleeps | everything waits | threads in the cloud go on |

### What each status means

A session is always in one group. The tabs, the cards, the counts, the menu bar and the alerts all use the same rule, so they never disagree.

| Group | A session is here when |
|---|---|
| **Needs you** | It asks for an approval, or asks a question with options. Or its last reply needs something from you: an answer, a choice, your word, a sign-in, a command to run. Or it stopped on an error. |
| **Working** | Claude writes or runs a tool. Or its turn is over, but it goes on by itself: a command in the background, helper agents, a timer that wakes it up, or another session it waits for. The tile says which. |
| **Idle** | Its work is done, and nothing waits for you. |
| **Inactive** | The same as idle, but for a longer time. You set how long in **Settings → Sessions**. |

Claude often asks its question in plain text at the end of a reply. Claude Code itself calls such a session idle.
So Control Room reads each finished reply: first by its words, and then with Claude Haiku, which also says in one line what you must do.
When it is wrong, click **Doesn't need me** on the tile. The session leaves the list until its next reply.
With **AI summaries** off, only the words are checked, so it finds fewer of these.

### Answer without leaving

<img src="docs/images/needs-you.png" alt="Two tiles: one needs approval for a command, one asks a question with three answer buttons">

An approval shows the exact command. A question shows its options as buttons.
One click sends your answer to the right terminal.
Right before it presses a key, Control Room checks the session again, so an old card can never approve the wrong thing.

### Start and type here

Click **New session** at the top, or press `N`. Pick a folder, add a [project](#projects) and a first message if you like, and press `Enter` or click **Start session**. `Shift+Enter` adds a line to the message.
Claude Code starts in Control Room, and its details open with a live console.
The console is the session's real terminal: type messages, slash commands, `Esc`, `Ctrl+C`, arrows, and paste, as in any terminal tab.
`Shift+Enter` starts a new line in your message.
The bar above the console works like a window's title bar. **A↓** and **A↑** change the text size; click the number for the usual size.
**−** minimizes the console to its bar, and **⤢** fills the whole window with it. Double-click the bar to do the same, and press `Esc` outside the console to go back.
Drag the left edge of the details panel to make it wider or narrower. Double-click the edge for the usual width.
The console has edges and corners of its own: drag the top or bottom for its height, a side for its width, a corner for both. Double-click an edge to reset it.

### Other coding agents

Codex, Gemini, Cursor Agent, Kimi Code and Ollama can run here too, next to Claude Code. Pick one under **Agent** in **New session**. Only the ones installed on your Mac can be picked. **Settings → Coding agents** lists each one, and shows the install command for any that's missing.

- **How it runs:** in a console here, the same as in a terminal tab. Your login shell starts it, so it finds the same PATH as your terminal. Sign in to each agent in its console the first time.
- **The first message** goes over as one argument. Kimi Code and Ollama start empty, so type the first message in their console.
- **Ollama** opens its own menu, where you pick a coding tool, such as Codex or OpenCode, and a local or cloud model. When Ollama isn't running, its server starts for that console and stops when you close it.
- **When one fails to start,** its console stays open until you press Enter, so you can read why.
- **Its tile** shows its screen, the same way a terminal's does. **Working** means its screen moves. **Stopped · check it** means its screen has stood still for a few seconds after working. It may be done, or asking you something, so you get a desktop notice to look. **Inactive** comes after the same idle time as for sessions.
- **Usage:** Codex's 5-hour and weekly limits show under Claude's in the usage card and the menu bar, read from the session files Codex writes on each reply, wherever it runs. The others keep their usage on their own side, so the card says where to look: `/stats` in a Gemini console, `/usage` in a Kimi console, your dashboard on cursor.com. Ollama's local models have no limits.
- **What only Claude Code gets:** approvals, model, effort, mode and plain-English summaries all come from Claude Code's own files. For another agent, answer what it asks, and change its settings, in its console.
- **Your own agent:** in **Settings → Coding agents**, add a name and the command, as you'd type it, for example `aider --model sonnet --message {prompt}`. `{prompt}` is where the first message goes. It's passed as one argument, never run as shell code.

### Saved prompts

Keep the prompts you type again and again, and use one in a click.

- **Save one:** type it as the first message in **New session** and click **Save as prompt**, or add it in **Settings → Saved prompts**.
- **Start with one:** in **New session** your prompts are chips above the first message. A click puts that prompt in the box, after anything you've already typed. Edit it if you like, then press `Enter`. Clicking another chip swaps in that prompt instead, so you can look through them freely. The chip in use is highlighted with an **×**: click it to take its prompt out. Once you've edited the message yourself, a chip goes after your text, so nothing you wrote is lost.
- **Slots to fill in:** write `<PR URL>`, `<ticket>` or any `<name>` in a prompt, for example `review <PR URL> against <ticket>`. When it's the first message in **New session**, each slot gets a line of its own, and the cursor starts in the first one. `Enter` goes to the next line, and on the last one it starts the session. What you type replaces the slot in the message. A slot you leave empty stays as it is, so Claude asks you for it. Click **×** on a line to close it; its slot stays in the message. The saved prompt keeps its slots for next time.
- **Its own model, effort and mode:** give a prompt the ones it works best with in **Settings → Saved prompts**, such as Opus · xhigh · plan for a planning prompt. A click on its chip sets them in **New session**, and says **Set by** that prompt. **Any** leaves that choice as it is. A prompt's settings never become your defaults: the next **New session** opens with the ones you picked yourself. **Save as prompt** keeps the model, effort and mode chosen in the dialog.
- **Use one in a running session:** click the speech-bubble button on the console's bar and pick one. It's pasted at Claude Code's prompt but not sent, so you can change it first. Press `Enter` to send it.
- **From the top bar:** click **Prompts**, next to **Notifications**.
  - Click a prompt to copy it, then paste it into any session, including one in VS Code or a Terminal tab.
  - **▶** starts a new session with it.
  - **Add or edit prompts** opens them in Settings.
- **Rename, change or delete:** in **Settings → Saved prompts**, with each prompt's model, effort and mode. A prompt with no name shows its first words. Changes save when you leave the field. Deleting takes a second click.

They're saved on this Mac in `~/.claude-control-room/config.json`, and are the same for every account.

A session started here keeps running when you quit Control Room. It is back in its console when the app opens again.
Close it with **Close…**, or type `/exit` in its console.

A session that runs in another terminal, like PyCharm's, shows **Move here** once it is idle.
Control Room stops it there and continues the same conversation here, with `claude --resume`. Then its old terminal tab is no longer needed.
It keeps its model, effort and mode.

### Model, effort and mode

A tile's footer shows the session's model, effort and permission mode, for example `Opus 5.5 · xhigh · auto`.
Click one to pick another. The change is for that session only: your defaults for new sessions stay as they were.
**New session** asks for all three. The mode starts on **auto**.

Control Room types `/model` or `/effort` into the session, as you would. When Claude Code asks to confirm the switch, Control Room says yes. So it changes them for sessions it can type into: the ones started here, the ones in tmux, and VS Code terminals with the helper. The model and effort change between turns.
The mode changes with Shift+Tab, so Control Room has to read the screen: it does this for sessions started here and the ones in tmux.
For a session in another terminal, like PyCharm's, click **Move here** first.

### Take it with you

Leaving your desk? Click **rc** on a session's tile. The same button is in its details, on the bar of a full-window console, in its right-click menu and in the menu bar panel. The key is `C`.
All of them do the same thing.
Control Room types two of Claude Code's own commands into that session: `/rename` with the name of its tile, and then `/remote-control`.
So the Claude app shows the same name as the tile, and the tile then keeps that name.
A second later, the session is in the Claude app on your phone, under **Code**, and at [claude.ai/code](https://claude.ai/code).
It keeps running on your Mac, so you can reply from your phone or from the terminal.

- **A green rc** means the session is on your phone. Click it to open the session at claude.ai.
- **Under another name there?** Hover the button to see it. One click gives the session its right name on your phone too.
- **Asleep?** One click wakes it first, and then puts it on your phone.
- **Busy?** It works while Claude is busy too. Only a session that asks you something must get its answer first.
- **Signed in to another Claude account since?** Then Claude Code no longer passes on the name of a conversation that was on the phone before.
  So Control Room starts the session again with its name, which takes a few seconds. The conversation goes on where it was.
  It never cuts off work for that. A busy session goes to your phone at once, as “Chat on …”, and one more click gives it its name when it is idle.

### Two Claude accounts

Keep a personal account next to your work one. Claude Code keeps each login in its own config folder (`CLAUDE_CONFIG_DIR`), and Control Room reads them all.
Add one in **Settings → Claude accounts**: a name, such as Personal, and a folder, such as `~/.claude-personal`. Click **Sign in** and pick the account.
The sign-in opens in your default browser, in a normal window. claude.ai may be signed in to another account there. If the page shows the wrong account, switch to the right one on that page first.

**New session** then asks which account to use. It starts on the account whose tab you are on. On **All accounts** it starts on the default one, or on the one set in **Settings → Claude accounts → New sessions start on**. The account you pick is the one that runs, even when a `claude` function in your `~/.zshrc` would send that folder to another one. `ANTHROPIC_API_KEY` and `CLAUDE_CODE_OAUTH_TOKEN` stay out of the session, since either would beat the account's login. If a session still lands on another account, Control Room tells you.

Each account can have a start folder, in **Settings → Claude accounts**, such as `~/code/work` for one and `~/code/side` for the other. New session opens in the folder of the account it starts on. It switches folders when you pick another account, unless you already picked a folder yourself. **Terminal** opens in it too, while you are on that account's tab. Without one, New session offers the last folder you used and Terminal uses **Settings → Start terminals in**.

A session can change accounts while you work in it, as when one account runs out of usage. Right-click it and pick the account under **Account**, or click the account in its details. It starts again on that account and continues the same conversation, with its name, project, model and mode. It changes once it is idle, so no turn is cut off. One that sleeps stays asleep and wakes up on the new account.
Control Room copies the conversation to the new account's config folder, where its Claude Code looks for it. The first account keeps its copy as it was. The new account reads the whole conversation with its first reply, which counts against its usage.
A session in another terminal moves here first (**Move here**). A session in the background, one that claude.ai started, and a project's coordinator stay on their account.

A session on another account has its name in pink on the tile, in Focus and in its details.
To see one account's sessions, pick it next to the filters above the wall, or click its count in the Sessions card. **Default** is every session that is not on another account.
Sessions you start yourself show up too: `CLAUDE_CONFIG_DIR=~/.claude-personal claude`.
The usage card shows each account's limits, once **Connect Claude Code** has added the status line to that account as well.
Links open in the Chrome profile signed in to the session's account: a link a personal session opens, or that you click on its tile or in its console, goes to the Chrome of your personal Google account, and a work session's to your work one. Control Room matches them by email. A session whose account has no Chrome profile with that email opens links in your default browser, as before. `open` run in a session's shell still goes to the default browser.
**Move here**, **Copy resume command** and the model and effort switches keep each session on its own account.
Click an account's name in Settings to rename it: call the default one "Work", say. Removing an account takes it out of Control Room only. Its folder and login stay.

### Names you choose

A tile has the same name as the session's VS Code terminal tab.
Rename the tab in VS Code, and the tile follows within two seconds.

To rename from Control Room, click ✏️ on the tile, or next to the name in the details. Type the new name and press Enter, or click elsewhere.
The VS Code tab gets the new name too. Esc cancels.
A session in another terminal, like PyCharm's, keeps the name in Control Room only. Its terminal tab does not change.
For a session started here, Control Room also types `/rename` with the new name. So Claude Code, `/resume` and your phone show it too.
That name wins over `/rename`. To go back to the automatic name, rename it to nothing: clear the box and press Enter.
A tab you never named shows only the program's name, like `claude`. Then the tile uses Claude Code's own title for the session.

### Plain English, for everyone

<table>
  <tr>
    <td width="48%"><img src="docs/images/details.png" alt="Session details: summary, branch, changes, PR, story, model and the live conversation"></td>
    <td>
      <p>Click a tile to see its details:</p>
      <ul>
        <li>what the session works on, and what it does right now;</li>
        <li>its branch, changes, pull request and story;</li>
        <li>the pages it published on claude.ai with the Artifact tool, and an <b>Artifact</b> button that opens the latest one;</li>
        <li>the model, effort, context size and cost;</li>
        <li>the live conversation.</li>
      </ul>
      <p>The branch and changes are those of the checkout it works in. A session started in your main checkout that
      went on to work in a worktree beside it, with <code>cd ../shield-27336</code> or edits there, shows that worktree.
      Going back to the main checkout to run its tools doesn't count.</p>
      <p>The short summaries come from Claude Haiku, through your own <code>claude</code> command.
      They are written for people, not only for engineers.</p>
    </td>
  </tr>
</table>

### Sleep: less memory, less battery

An idle session still holds its memory. Each session also starts its own copy of every MCP server that runs on your Mac.
Together that is often more than 1 GB for a session that does nothing.

So a session started here goes to sleep after 2 hours idle. Its process ends, and its memory is free again.
Its tile stays, with its name, folder and status. A session that waits for your reply still shows that.

- **Wake it:** open it, or click **Asleep** on its tile. It goes on with the same conversation, model, effort, mode and name.
- **Put one to sleep now:** right-click it and click **Put to sleep**. The menu shows how much memory that frees.
- **Put all idle ones to sleep now:** click **Free up** next to **Memory** in the **This Mac** card.
- **Change the 2 hours, or turn it off:** **Settings → Sessions → Put a session to sleep after**. When your Mac runs short of memory, 30 minutes idle is enough.

These sessions never go to sleep by themselves:

- one that still works, waits on a timer, or runs a command in the background;
- one that is on your phone, or that claude.ai started;
- a coordinator, and the sessions of its project;
- one that wrote with another session in the last 12 hours;
- one that holds worktree claims, for its first 12 idle hours. It gets its claims back when it wakes, unless another session took them;
- one whose console is open on your screen, or holds a message you have not sent;
- one that runs in another terminal. Click **Move here** in its details first.

**Fewer MCP servers:** **Settings → Sessions** lists the MCP servers that run on this Mac. Click off the ones your sessions here don't need.
It counts for sessions you start or wake after that. Your own Claude Code settings stay as they are. Threads of a project on claude.ai still start all your servers.

Control Room itself uses less too. Its animations stand still while you work in another app, and it looks at git and GitHub less often while none of its windows is on screen.

### A wall of monitors, on any screen

<img src="docs/images/wall.png" alt="The wall on its own display: twelve sessions in a grid">

Choose **Wall on display** to put the wall on another screen. On a display of its own, it opens full screen.
The tiles resize so every session fits, like a real control room.
To watch just one session, pop it out to its own window and drag it to any screen.

### Focus on one session

<img src="docs/images/focus.png" alt="Focus layout: one session large on the left, the other sessions in a list on the right">

**Focus** shows one session large, with the others in a list beside it, under their [projects](#projects). Press `1` to `9` to switch.
Drag the edge between them to give the session or the list more room. Double-click that edge for the usual width.

### AI news, once a day

**AI news**, next to *Live* at the top, opens the day's five most useful new things for coding with Claude Code, building AI into backends, and leading a team that does: what changed, what to do about it, and a link to its source.
Claude picks them from the web once a day, on the account you choose. It is off until you turn it on in that panel, since it uses a little of that account's usage.
The run gets web search only: no files, no shell, no MCP servers, no hooks. A dot on the button means a newer day's picks you haven't opened.

### Close cleanly

<table>
  <tr>
    <td width="40%"><img src="docs/images/close.png" alt="The close dialog: release claims, delete the worktree, and the advice 'Safe to delete'"></td>
    <td><img src="docs/images/worktrees.png" alt="Worktree cleanup: five worktrees that are safe to delete, all selected"></td>
  </tr>
</table>

The **×** on a tile asks two things:

- ☑ **Close the session and release its claims.** On by default.
- ☐ **Delete the worktree.** Off by default. Next to it, you get advice: *Safe to delete*, *Probably safe*, *Keep it for now*, or *In use*. To delete work that is not saved, you must tick one more box.

To close several at once, click each one's number box, or `⌘`-click it. Then press **Close** in the bar above the sessions.
They close one by one, each with its claims released. Their worktrees stay. `Esc` clears the marks.

**Worktree cleanup** (This Mac → Clean up) checks every worktree of a repo for uncommitted changes, unpushed commits, open pull requests and live sessions.
It deletes folders only. Your branches stay, on GitHub and on your Mac.

## Install

**You need:**

- A Mac. It is tested on macOS 15 Sequoia with Apple silicon.
- [Node.js](https://nodejs.org) 22 or newer.
- [Claude Code](https://github.com/anthropics/claude-code) (the `claude` command).
- Optional: the [GitHub CLI](https://cli.github.com) `gh`, signed in, for pull request status.
- Optional: [tmux](https://github.com/tmux/tmux), to start sessions and type to them in Control Room: `brew install tmux`.
- Optional: [VS Code](https://code.visualstudio.com), to jump to a session's terminal and to answer from the dashboard.
  **Open in** also works with Cursor, PyCharm, IntelliJ IDEA, WebStorm and Zed. A session opens in the IDE whose terminal runs it.
  Sessions in other terminals open their folder in the IDE you pick in **Settings → Open other sessions in**.
  Until you pick one, it is VS Code. When VS Code is not there, it is the IDE Claude Code is connected to, else the first IDE in Applications.
  A session started here keeps its console, and **Open in …** beside it opens its folder in that IDE, to see the changes.
  PyCharm, IntelliJ IDEA and WebStorm open only git repos, because they add a `.idea/` folder to what they open.
  Put `.idea/` in your global gitignore, or worktree cleanup counts it as unsaved work.
- Optional: for **rc**, the Claude app on your phone, and Claude Code signed in with a claude.ai plan. See [Remote Control](https://code.claude.com/docs/en/remote-control).

**Build and install (about 3 minutes):**

```bash
git clone https://github.com/davidalexandrovich/claude-control-room.git
cd claude-control-room
npm install
npm run package
ditto "release/mac-arm64/Control Room.app" "/Applications/Control Room.app"
open "/Applications/Control Room.app"
```

On an Intel Mac, the app is in `release/mac` instead of `release/mac-arm64`.

The app is signed for your Mac only. That is normal for an app you build yourself, and macOS opens it without a warning.
If macOS ever blocks it, open **System Settings → Privacy & Security** and click **Open Anyway**.

**On the first start:**

- The dashboard opens, and the icon appears in the menu bar, next to the battery and Wi-Fi icons.
- **Open at login** turns on by itself, so the icon is back after every restart.
- The Dock icon shows only while a Control Room window is open. Closing the window keeps the app in the menu bar.

### Finish setup (one time)

A banner at the top of the dashboard offers two steps:

1. **Connect Claude Code.** This adds a status line, a quiet `PermissionRequest` hook and a link opener (`env.BROWSER`) to `~/.claude/settings.json`, and to the `settings.json` of each other Claude account. It saves a backup first. A `BROWSER` you set yourself stays as it is.
   With them, the dashboard knows your usage limits, the model, the effort, and what each approval asks.
   The status line also shows `model · effort · context · 5h · week` in your terminal.
   **Settings → Claude Code → Disconnect** removes both and gives your old status line back.
2. **Install the VS Code helper.** This is a tiny local extension. It tells the dashboard which VS Code terminal runs which session.
   Then **Open in VS Code** shows the right terminal, and Approve, Reject and answers work from the dashboard.
   Tiles also take the names of your terminal tabs, and you can rename them from the dashboard.
   If a VS Code window does not connect within a minute, run **Developer: Reload Window** in it. Your terminals survive the reload.

You can also do these later, in **Settings**:

- **Shortcut:** paste an API token to see story names and states. The app finds `sc-12345` in the branch, a note or the chat.
- **Keep awake without a password:** the switch runs `pmset`, so macOS asks for your password each time. Settings shows one sudoers rule that allows only these two commands.
- **AI summaries:** on by default. They also find the sessions that wait for your reply. You can turn them off.

### Update

Click **Update** at the top of the dashboard when it shows, or open **Settings → Update**.
Control Room pulls the new commits into the folder it was built from, builds itself again (about 3 minutes) and restarts. Sessions started in Control Room keep running.
It pulls only when the branch can fast-forward; otherwise it says so and changes nothing. Uncommitted changes in that folder go into the build too.

By hand, it is:

```bash
git pull && npm install && npm run package
```

Then quit Control Room (right-click the icon → **Quit**), copy the new app over the old one, and open it again:

```bash
rsync -a --delete "release/mac-arm64/Control Room.app/" "/Applications/Control Room.app/"
open "/Applications/Control Room.app"
```

If **Settings** then says the VS Code helper is outdated, click **Update**.
Then run **Developer: Restart Extension Host** in VS Code. Your terminals keep running.

### Uninstall

1. In the dashboard, open **Settings → Claude Code → Disconnect**. This puts your old status line back. In **claude.ai projects**, disconnect your folders too: they stay connected without the app.
2. Right-click the menu bar icon. Turn off **Open at login**, then choose **Quit**.
3. Delete `/Applications/Control Room.app`.
4. Optional: delete `~/.claude-control-room` (settings and small caches) and `~/Library/Application Support/Control Room`.
5. Optional: in VS Code, uninstall the extension **Control Room Bridge**.

## Everyday use

| To… | Do this |
|---|---|
| See what needs you | Click the menu bar icon. |
| Open the dashboard | Click **Open dashboard** in the panel, or press ⌘ Space and type "Control Room". |
| Put the wall on another screen | Click **Wall on…** in the panel, or **Wall on display** in the dashboard. |
| Watch one session on its own | Click the pop-out button on its tile. |
| Continue a session on your phone | Click **rc** on its tile, or press `C`. Then open the Claude app and tap **Code**. |
| Put a session in a project | Click the label on the top edge of its tile. For a new session, pick one under **Project** in **New session**. |
| Take a session off the **Needs you** list | Click **Doesn't need me** on its tile. It counts again after its next reply. |
| Free memory | Click **Free up** in the **This Mac** card, or right-click one session and click **Put to sleep**. |
| Wake a session | Open it, or click **Asleep** on its tile. |
| Start a session and type to it | Click **New session**, pick a folder, click **Start session**. Type in its console. |
| Reuse a prompt you type often | Save it with **Save as prompt** in **New session**. Then click its chip there, pick it from the speech-bubble button on a console's bar, or copy it from **Prompts** at the top. |
| Use a second Claude account | Add it in **Settings → Claude accounts** and sign in. Then pick it under **Account** in **New session**. |
| Continue a session on another Claude account | Right-click it and pick the account under **Account**, once it is idle. Or click the account in its details. |
| Open a terminal | Click **Terminal** at the top, or press `T`. A shell starts in the [start folder](#two-claude-accounts) of the account whose tab you are on, else in the folder from **Settings → Start terminals in**, on a green tile with its screen. Click the tile to type in it. It keeps running when the app quits. With zsh, each command goes to your history as it runs, so `⌃R` finds it in every terminal. A terminal gets your own editor and keys, even when Control Room was started from a Claude Code session. |
| See the changes of a session started here | Click **Open in …** in its details, or right-click it. Its folder opens in the IDE from Settings. |
| Stop using a terminal for a session | Open its details and click **Move here**, once it is idle. |
| Change a session's model, effort or mode | Click it in the tile's footer and pick another, or right-click the tile. |
| Do anything to a session without opening it | Right-click its tile, or its row in Focus. |
| Make the details panel wider | Drag its left edge. Double-click the edge to go back. |
| Make the console taller or shorter | Drag its top or bottom edge, or a corner. |
| Put a session's tile somewhere else | Drag it there. |
| Make the console text bigger | Click **A↑** above the console. |
| Give the console the whole window | Click **⤢** above it, or double-click its bar. `Esc` outside the console goes back. |
| Update Control Room | Click **Update** at the top, or **Settings → Update**. |
| Rename a session | Click ✏️ on its tile or in its details, type the name, press Enter or click elsewhere. Its VS Code tab gets the name too. |
| Move the icon | Hold ⌘ and drag the icon along the menu bar. |
| Quit | Right-click the icon and choose **Quit**. |

<details>
<summary><b>Keyboard shortcuts</b></summary>

<br>

Press `⌘/` or `?` to see them all in the app. Hover a button, or right-click a session, to see each shortcut. The `⌘` and F-key ones follow PyCharm and work while you type in a console too.
In a session's right-click menu, the keys act on that session, and `1` – `4` pick an answer to its question.

| Key | Action |
|---|---|
| `⌘N` or `N` | Start a new session |
| `⌘T` or `T` | Open a terminal |
| `⌘,` | Settings |
| `⌘/` or `?` | Keyboard shortcuts |
| `⌘K` or `⌘E` | Go to a session: type part of its name, repo or branch, then `↵` |
| `⌘↓` `⌘↑`, `⌃⇥` `⌃⇧⇥`, or `→` `←` | Next or previous session |
| `↑` `↓` | The session above or below |
| `Home` / `End` | The first or last session |
| `⌘1` – `⌘9` or `1` – `9` | Go to that session |
| `↵` | Open the selected session: its console, or its IDE |
| `⇧Esc` | Leave the console, so the single keys work again |
| `Space` | Show or hide its details |
| `⌘R`, `F2` or `⇧F6` | Rename it |
| `A` / `R` | Approve or reject |
| `P` | Open its pull request |
| `X` | Close the session |
| `⌘`-click | Mark it, to close several at once or put them in a project |
| `⌘O` | Open its folder in your IDE |
| `⇧F4` | Pop it out to its own window |
| `C` | Continue it on your phone |
| `⌥⌘R` | Show its folder in Finder |
| `⇧Home` / `⇧End` | Move it to the front or the end |
| `⌘⇧C` / `⌥⌘⇧C` | Copy its resume command or its session ID |
| `F` | Switch between Focus and Fit |
| `Esc` | Close panels, or clear the marks |

Keys typed right after the window gets focus are ignored. So typing meant for another app cannot approve anything.

</details>

<details>
<summary><b>How it works</b></summary>

<br>

There is no database and no cloud service. The app reads these again and again: about once a second while one of its windows is on screen, and every 3 seconds when none is.

| Source | What it gives |
|---|---|
| `~/.claude/sessions/<pid>.json` (written by Claude Code), and the same in each other account's folder | which sessions are alive, their status, why one waits, and whether Remote Control is on |
| the process table | that each session is still a running `claude` process, and its terminal |
| the transcript `~/.claude/projects/…/<session>.jsonl` | the conversation, the current tool call, the title, PR links, the timers and helper agents that keep a session going, and the last reply. It reads only the new bytes each time. |
| the status line tap | model, effort, context size, cost and usage limits |
| the permission hook | what a waiting approval or question asks |
| `git` and `gh` | branch, changes, pull request, checks and review |
| `<repo>/.git/*-sessions.json` (optional) | worktree claims, if your repo keeps a registry of which session works where |
| the Shortcut API (optional) | story names and states |
| the VS Code helper (optional) | which terminal runs each session, and the name on its tab |

The one-line summaries come from one short call to Claude Haiku, through your own `claude` command.
The same call says whether the last reply waits for you, and what you must do.
Each call costs about 0.04¢. It runs once for each finished reply, and now and then while a session works.

**rc** types into the session's terminal, the same way Approve does: through `tmux`, or through the VS Code helper.
It types `/rename` with the tile's name, and then `/remote-control`. A new session that has no name yet goes without one.
The name goes in first because newer versions of Claude Code send any text after `/remote-control` to Claude as a message.
A conversation that another account had on the phone is a special case: Claude Code marks it for good (`noHistoryBackfill` in its transcript), and holds its earlier messages and its name back.
Only the name it starts with gets through. So Control Room turns Remote Control off there, ends the process, and continues the conversation with `claude --resume … --remote-control=<name>`.
Your phone then shows only the messages from that moment on. Which name each session got is in `~/.claude-control-room/phone-names.json`.

**A message you did not send** stays yours. Before Control Room types a command or an answer, it sets your text aside with Claude Code's own `Ctrl+S`, and brings it back after that.
A VS Code terminal can't be read from outside. There your text is cleared first. Press `Ctrl+Y` in that session to get it back.

**claude.ai projects** runs `claude remote-control` in a tmux session of its own for each folder you connect, named `crp-…`. The sessions that run below that program are the ones claude.ai started.
Control Room reads its screen to say how the connection is doing. Which folders you connected is in `~/.claude-control-room/connections.json`.

**Sleep** ends the session's process. Claude Code has the conversation on disk already, so nothing is lost.
Waking runs `claude --resume` in a new console, with the same model, effort, mode and name.
Claude Code deletes conversations that nobody used for 30 days. Control Room keeps the file of a sleeping session fresh, so that does not happen to it.

A tile's name comes from the first of these that it has:
the name you gave its VS Code tab, the name you gave it in Control Room, the name from `/rename`, the Shortcut story, Claude Code's own title,
the plain-English summary, the branch, and last the folder.
A story names it `<story id>-<short title>`, such as `27336-Logistics Truck Alerts`. With AI summaries on, Haiku writes the short title once
per story, after its epic, so the sessions of one epic read alike. Otherwise the story's own name stands in.
Until its first prompt a session is called **New session**, unless it has a name you gave it or Claude Code's own title: the branch it starts on, and that branch's story, are about earlier work.
**Rename** asks the VS Code helper to rename the tab, the same as **Rename** in VS Code. It types nothing into that session.
For a session outside VS Code, the name goes to `~/.claude-control-room/names.json`, by session id. When it runs in `tmux`, Control Room types `/rename` into it too.

**New session** runs `claude` in a tmux server of Control Room's own (`tmux -L control-room`), through your login shell, so it gets the same PATH and variables as a terminal tab.
Your own tmux and its config stay untouched. To look at these sessions from a terminal: `tmux -L control-room ls`.
The console is a tmux control-mode client: it streams the session's output to the page and sends your keys with `send-keys`.

</details>

<details>
<summary><b>Privacy and safety</b></summary>

<br>

- The app's server listens on `127.0.0.1` only. Other computers cannot reach it.
- It checks the `Host` and `Origin` of every request. Every action also needs a header that a web page from another site cannot send.
- Approve, Reject and **rc** read the session's status again right before they press a key. **rc** never types into a session that is asking you something.
  It starts a session again only when that one is idle, and holds no message you did not send.
- **Rename** changes the VS Code tab, or for other terminals `~/.claude-control-room/names.json`. It types only `/rename` into a session, and only when that session runs in `tmux` and asks you nothing at that moment.
- A console types only what you type in it. It reaches only the sessions Control Room started, on its own tmux server.
- **Sleep** never stops a session that still works, asks you something, or holds a message you did not send. It checks that again right before.
- **Move here** works only on an idle session, so it never cuts off a turn. The conversation continues from Claude Code's own transcript.
- Model and effort change only on an idle session, and the mode never while the session asks you something: Shift+Tab there would approve edits.
- Shortcut tokens stay in `~/.claude-control-room/config.json`. The page only ever sees their last four characters.
- The only calls that leave your Mac are: GitHub, through your own `gh`; Shortcut, only if you add a token; and your own `claude` command, for your account status and the short summaries.
  A session's summary runs on its own account.
- **Connect** in **claude.ai projects** lets claude.ai start sessions in that folder, with your files, tools and MCP servers. Only your click connects a folder. After you sign in to another Claude account, it stays disconnected until you connect it again.
- After **rc**, Claude Code itself shares that session with your claude.ai account, as `/remote-control` always does. Control Room sends nothing there.
- The app keeps its own settings and caches in `~/.claude-control-room/`. The only change it makes to Claude Code is the status line and hook in `~/.claude/settings.json`, and in each other account's `settings.json`. You add them with **Connect** and remove them with **Disconnect**.
- `/model` and `/effort` also save the choice as your default for new sessions. After a change from a tile, Control Room puts your previous `model` and effort defaults back in the session's account's `settings.json`, and touches nothing else there.

</details>

<details>
<summary><b>Troubleshooting</b></summary>

<br>

**I can't see the menu bar icon.**
On a MacBook with a notch, macOS hides icons that do not fit. Hold ⌘ and drag the icon to the right, or quit another menu bar app.

**Approve and Reject are grey.**
The dashboard needs a way to type into the session's terminal. Install the VS Code helper, or run the session inside `tmux`. Until then, use **Open in …**.

**rc does not work.**
- *Can't type in this terminal:* rc needs the VS Code helper, or a session that runs in `tmux`. In other terminals, type `/rename` and the name yourself, then `/remote-control`.
- *It shows up as “Chat on …”:* another Claude account had it on the phone before. Click **rc** again when the session is idle.
  A session in another terminal first needs **Move here**, in its details.
- *Did not connect:* look at the session. The first time, Claude Code asks you there to confirm Remote Control.
  It also needs a claude.ai login, not an API key. On Team and Enterprise plans, an admin must turn Remote Control on first.

**A folder in claude.ai projects is not connected.**
- *Stopped:* the line under it says why. Control Room tries again by itself, and **Try now** does it at once.
- *Asks you something:* answer it in the console that opens there. The first time, Claude Code asks whether you want Remote Control.
- *claude.ai shows no Projects:* on Team and Enterprise plans, an Owner first turns on **Cloud sessions**, **Chat and Cowork unified** and **Project coordinator**, in this order, in the organization settings. Remote Control must be on too.

**A session waits for me, but it is not in Needs you.**
Check that **Settings → Sessions → Plain-English summaries** is on. Without it, only the words of the reply are checked.
Right after a reply, it can take a few seconds until Haiku has read it.

**A session is in Needs you, but it needs nothing.**
Click **Doesn't need me** on its tile.

**A session does not go to sleep.**
[Sleep](#sleep-less-memory-less-battery) lists the sessions that never sleep by themselves. You can put most of them to sleep with the moon button in their details. When that button is grey, hover it to see why.

**Rename is grey, or does not work.**
- *Grey:* a session in a VS Code terminal needs the VS Code helper, because the name goes on its tab.
- *"Update the VS Code helper first":* click **Settings → VS Code helper → Update**. Then run **Developer: Restart Extension Host** in VS Code. Your terminals keep running.

**New session says it needs tmux.**
Install it with `brew install tmux`, then click **New session** again.

**A new session asks something first.**
In a folder Claude Code has not seen before, it asks whether you trust the folder. Answer it in the console in the dialog. The session opens once it starts.

**Move here is grey.**
The session is busy, asking you something, or running a background task. Move it once it is idle.

**An approval card shows no command.**
That session started before you connected Claude Code. Sessions you start after connecting show everything.

**Usage says "no data yet".**
Connect Claude Code, then send a message in any session. The status line reports your limits after the next reply.

**Keep awake asks for my password.**
`pmset` needs admin rights. Add the sudoers rule that **Settings → Keep awake** shows, and the switch works without a prompt.

</details>

## Develop

```bash
npm install
npm run demo         # the UI with sample sessions, at http://127.0.0.1:4318
npm run build        # UI (Vite) + server bundle + VS Code helper package
npm run app:only     # run the Mac app from source (after a build)
npm start            # the server only, then open http://127.0.0.1:4317
npm test             # rules, parsers, settings merge, layout, helper protocol, demo, and a real server with a stand-in for Claude Code
npm run typecheck
npm run package      # build release/mac-arm64/Control Room.app
npm run screenshots  # take the README pictures again, from the demo
```

The code lives in:

- `server/`: the Node server. It has no runtime dependencies.
- `web/`: the React UI.
- `shared/`: the data and the rules that the server and the UI share, such as when a session needs you (`state.ts`) and what the phone button does (`phone.ts`).
- `electron/`: the Mac app shell, the menu bar icon and the panel.
- `vscode-extension/`: the VS Code helper.
- `scripts/`: icon drawing, helper packing and the screenshot script.
- `tests/`: the tests.

To run a second copy beside the installed app, give it a data folder and a port of its own:

```bash
CONTROL_ROOM_DIR=/tmp/control-room-dev CONTROL_ROOM_PORT=4399 npm start
```

It sees the same sessions, but it puts none of them to sleep unless you set that in its Settings.

---

<p align="center"><sub>Made for people who run more Claude Code sessions than they can watch. Built with Claude Code.</sub></p>
