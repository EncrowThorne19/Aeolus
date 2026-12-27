# Mobile app

The Aeolus app for Android connects to the daemon on your computer through
the same private listener as the [browser](web.md). It draws native controls
and embeds no web page. The daemon keeps all conversations and work. Closing
or removing the app leaves them intact.

> [!WARNING]
> The Android app has been exercised only in an emulator. The repository also
> holds iOS code, which is **untested**. There is no iOS package.

The app offers what the browser offers on a phone: the console, projects,
questions, activity, history, usage and settings.

## Prepare the daemon

The app needs a web listener that your phone can reach. Put the computer
and the phone in the same Tailscale network, or another encrypted private
network that uses addresses in 100.64.0.0/10. Restrict the port to your own
devices. The connection itself uses HTTP without TLS.

1. Find the address of the computer, for example with `tailscale ip -4`.
2. Run `aeolus web enable 100.64.0.1:8769` with that address.
3. Restart the daemon [when it is idle](web.md#start-on-loopback).
4. Read the token on the computer. Anyone who has it can read your
   conversations and submit work with your permissions.

```sh
cat "${AEOLUS_HOME:-$HOME/.local/state/aeolus}/web.token"
```

## Install on Android

You need Android 7.0 or later on an arm64 device. Stable releases that
include the app attach `aeolus-android.apk` to the
[latest release](https://github.com/troy-mitchell/Aeolus/releases/latest).
There is no store version.

1. Download the APK on the phone. To check it on a computer first, download
   `SHA256SUMS` to the same directory and run
   `sha256sum --check --ignore-missing SHA256SUMS`.
2. Open the file. Android asks once whether the browser or file manager may
   [install unknown apps](https://developer.android.com/distribute/marketing-tools/alternative-distribution#unknown-sources).
   Allow it for that source and withdraw the permission afterwards.
3. Open **Aeolus**.

Install a newer APK over the old one to update. The saved connection stays.
Android accepts an update only when it carries the same signature. A file
named `aeolus-android-test.apk` comes from a development build with a
different key. Uninstall a test build before you install a release, and the
other way around. Uninstalling removes the saved connection from the phone.

Google plans to check apps from every source [from 2027](https://developer.android.com/developer-verification/guides/faq).
Android may then ask for additional steps before it installs or updates an
app from an unregistered developer.

## Connect

Connect the phone to the private network, then enter the listener exactly
as the daemon uses it.

| Field | Value |
| --- | --- |
| **Address** | The IPv4 address, for example `100.64.0.1`. Host names are not accepted. `127.0.0.1` means the phone itself. |
| **Port** | The port of the listener. The default is 8769. Port 80 does not work. |
| **Access token** | The contents of `web.token` |

On a narrow screen the port can move below the address. The eye button
reveals the token for checking. Hide it before sharing your screen.

Select **Connect**. The app saves the connection after the daemon has
accepted the token. It keeps the token in the Android Keystore and opens the
console directly the next time.

| Message | What to do |
| --- | --- |
| **Connection failed** or **Connection timed out** | Check that the daemon runs and that both devices are in the private network. The app keeps trying a saved connection. |
| **Invalid access token** | Enter the current `web.token`. |
| **The daemon refused this address** | Enter the address and port from `aeolus web status`, not a forwarded one. |
| **No Aeolus daemon answered here** | Another service uses this address and port. |

## Change the connection

If the saved daemon does not answer when the app starts, select **Edit
connection**. A refused token opens the same form. **Settings → Connection**
changes a working connection. The new values replace the saved ones only
after the daemon has accepted them. **Sign out** removes the token from the
app. Drafts stay on the phone and return with the same address and port.

A lost phone still holds the token.
[Replace `web.token`](web.md#start-on-loopback) to revoke it, and enter the
new token on your other devices.

## Find your way

The bar at the bottom switches between **Projects**, **Console** and
**Activity**. It is there on each of them. The dot on Activity means work is
running. The round button beside the bar offers **New** in Projects, **Write**
on the console and **History** in Activity. While you write, the bar makes room
for the message. **Projects** shows the number of decisions and unread replies.
The number is amber while a decision is among them and gray for replies alone.
**Search**, **Usage** and **Settings** are at the top of Projects.

A tablet or a phone on its side has no bar. It shows the panels beside the
conversation or opens them with a button in the header or a swipe from the
edge.

A project opens above the view where you select it. A strip of that view
stays visible at the top. You read and write in the project. Tap the
strip or **Close**, swipe down on the heading or use the back action of the
phone to return. On a tablet **Open fully**, the arrow in the heading, gives the
project the whole window at the same line and with your draft.

In the inbox and the settings the bar becomes a back arrow. Both the arrow and
the phone's back action return you to where you were. What you open in Projects
or Activity closes to that list, at the same place. Back closes the topmost
sheet or project first, then leads from Projects or Activity to the console.
On the console it leaves the app. A page to which you return continues where you
left it, and so does [a conversation](#read-and-write-in-a-conversation).

**Settings** also holds the appearance and the language. The app follows the
phone's light or dark mode and the daemon's language until you choose.

## Use the console

On an empty console, start with **New conversation**, look for previous work
with **Search** or tap **Write**. A disabled console shows its setup
instructions instead.

The console shows the same messages as the terminal and the browser. A
message from another client appears by itself. Your own stands there as soon as
you have [sent it](#send-a-message).

Until the console answers, a block below your message shows its
[current step](web.md#watch-the-console-work), the time and the end of what the
console model is thinking. Some models give only a count of tokens. The
thinking is kept nowhere, also not on the phone. With reduced motion the sign
and the text do not glide, but both stay up to date.

The app closes its connection in the background and reads the current state
when you return. It sends no notifications.
If the connection drops while the app is open, it tries again automatically.
Tap **Reconnect** to check sooner. This reads the current state without
sending your draft or repeating a previous command.

## Read and write in a conversation

A conversation opens at the line where you stopped, even if the app was closed
in between. The first visit begins at the first unread reply, or at the end if
there is none. If you had read to the end and messages have arrived since, the
first of them is at the top, below the line **New since your last visit**.

At the end the conversation follows new text. A new reply that is longer than
the screen shows its beginning. Scroll up to read earlier text. It stays in
place while the work continues below. The number on the round button counts the
new messages there. Tap it once for the first of them and again for the end.
Older messages appear by themselves on the way up, to the first one.

On the console, a project card shows your request above its result or
current state. Tap the card anywhere to open the full reply in its project.
A turn that the console answered itself unfolds in place instead.
**Fold all** and **Unfold all** in **Actions** change every turn and keep your
place. Tap the arrow of an unfolded turn to fold it again. The name beside the
arrow opens your message in its project.

A running turn is a card with one line each for its state, its latest update
and what it does now or waits for. Its subagents or jobs follow, one line each.
Tap the card to open the project, and tap it there to open the details. A job
opens its own details everywhere. A turn that is over leaves one
line with its state. [Follow a turn](web.md#follow-a-turn) explains them.

A reply counts as read once you have scrolled from its beginning to its
end and paused there for 300 ms, with nothing covering the conversation.
Replies appear while the project is still running, and reading one then
also counts. If it is the final report, it stays read in the terminal and
browser too. A running task has at most one unread reply, the newest answer
to one of your messages. Folded replies and a truncated **Reply preview**
leave the full reply unread.
A reply that you open from
the inbox counts right away. A failure counts only that way, or when you
select **Mark read**.

Your messages appear on the right. Replies stay in a card with the
author, project link and any actions. Times use the phone's local clock.
A new day has a divider. Touch and hold text to select a part of it. The button beside a message
or in a code block copies all of it. Links open in your browser.

### Send a message

Tap **Write** and type. The down arrow closes the composer without sending
anything, and **Draft** brings the text back. The phone's back action hides the
keyboard first and closes the composer next. In a project, tap the recipient
below the message field to resume writing at the same cursor position.

Each conversation keeps its own draft on the phone, even if the app ends or
you sign out. Enter starts a new line. The button beside the text sends it, and
so does Ctrl+Enter or Cmd+Enter of a hardware keyboard. The
[other shortcuts](web.md#keyboard-shortcuts) exist only in a browser. The field
is empty at once and the keyboard stays, so you can write the next message.

Your message stands in the conversation with a note below it until the daemon
has it:

| Note | What it means |
| --- | --- |
| **Sending…** | The message is on its way. |
| **Not confirmed** | The daemon does not know the message or does not answer. **Send again** repeats it, and the daemon runs it once in any case. **Edit** puts the text back into the field. Look at the conversation before you send it, because the message may have arrived. |
| **Waiting for the message above** | It leaves once you have decided about the one above. **Edit** takes it back. |
| **Not sent yet. It leaves this device when the task begins.** | The task waits for other work in its directory or for its quota. Until it begins only your phone has the message. **Edit** takes it back. |

A message that has not been sent needs the open app. If the task began while the
app was closed or offline, the message leaves as soon as the app is open and
connected again. If you stop the task before it begins, the message starts a new
one, so take it back first if you don't want that.

These messages are still there after the app has ended. The app never repeats one
without you. If the daemon refuses a message, the text returns to the field in
front of what you typed meanwhile, with the reason. Without a connection the text
stays in the field.

While a project works, more buttons can stand beside the send button:

| Button | What happens |
| --- | --- |
| **Queue** | Your message waits until the current turn has finished. |
| **Interrupt** | The current step stops and the client reads your message. |
| **Stop and send** | The client no longer accepts input. It stops, then your message runs next. |
| **End turn and send** | The same, but unfinished background work of the client also stops. The app asks first. |

As long as you have written nothing, the send button shows a square instead and
stops the task. The app asks first. The console has no such button.

A waiting message can offer **End turn and send now**. The [browser
guide](web.md#work-with-conversations) describes these actions in detail.
**Answer** opens a question of the project. While a question is open, the
text you send answers it.

## Projects, inbox and questions

**Projects** holds every conversation under its project, which is a directory
on the computer.

| Group | What it lists |
| --- | --- |
| **Inbox** | Tap **Needs you** or **Unread** to expand that group. A count of 0 has nothing to expand. Select the heading for the [whole list](#work-through-the-inbox). |
| **Running** | The number of conversations at work. Tap it to open Activity. |
| Your projects | The one with the latest activity first. Tap the name to fold or unfold it. The phone remembers that. Tap the plus to start a conversation there. |
| **General** | Conversations without a project |
| **Archived** | [Archived conversations](#archive-a-conversation). Press the heading to show or hide them. The group appears only when there are some. |

Inside a project the conversations that wait for you come first, then the
ones at work, then the latest. Each shows its title with the time since its
last activity, and below that the current step or the last message. Select one
to open it. Select the question mark beside it to answer a question, or the
blue dot to go to a reply. At the end of the second line you see whether the
architect may [delegate work](delegation.md#turn-delegation-off-for-one-conversation).
**Finishing jobs** means that it no longer may and that executor jobs still
have to finish.

Keep your finger on a conversation for its menu. There you can
[rename](web.md#rename-a-conversation) it, open its
[settings](#settings-of-a-conversation), turn its delegation on or off, mark its
replies as read, stop its task, start another conversation in the same project,
archive or delete it without opening it. The results of the search and the cards
under Activity have the same menu.

Use **New** in the bottom bar to start a conversation. **Search** begins with
your recent conversations. Type to search titles, directories and messages.
Choose **Conversations** or **Messages** to narrow the results. The highlight
marks the match. Clear the field to return to recent conversations. Archived
conversations come last. Only their title and directory are searched.

**New conversation** first asks where to work: in **General**, in one of your
projects or in **Another folder**. That one shows the folders of the computer,
not of the phone. Tap a folder to look into it and **Use this folder** to take
it, or go back and type the path. See [start a
conversation](web.md#start-a-conversation). If the daemon cannot use the
directory, the form says why. The app keeps the form until the daemon has
accepted it, also when you close the form or the app.

### Answer a question

Select an option or write an answer of your own. To write one after you
have selected an option, select the option again to take it back. **Clarify**
asks something back and **Supplement** adds information. The question then
stays open. Some questions of Aeolus itself only offer **Approve** and
**Decline**. **Open conversation** beside the name of the agent shows what
led to the question.

The app keeps your text until the daemon has confirmed the answer.

| Message | What to do |
| --- | --- |
| **Response not confirmed** | Send the unchanged answer again. The daemon records it once. |
| **Question changed. Open Inbox again.** | The question already has an answer or was replaced. Close it and look at the inbox. |

### Work through the inbox

What needs you is at the top, then come reminders about quiet work and the
unread replies. A row shows the project, its agent and directory, the time
and the beginning of the text. Press a question or **Answer** to answer it.
Any other row opens the message.

| Button | What happens |
| --- | --- |
| **Mark read** | The reply leaves the inbox. |
| **Mark all read** | The same for every reply of the section, one after the other. The app stops at the first one that fails. |
| **Ignore** | The question moves to the **Ignored** section without an answer. **Restore** brings it back. |
| **Dismiss reminder** | The reminder leaves the inbox. The work goes on. |

The inbox lists running work only while there is a reminder about it.
**Projects** and **Activity** show all of it.

### Settings of a conversation

Tap the name in the heading of the project. The settings show the directory,
the architect and the model. **Reasoning** shows the level selected for that
architect in this conversation or its configured default when available.
**Delegation** decides whether its architect may hand work to executors. The
switch changes after the daemon has saved it and is disabled while the app is
offline.

The pen beside the title [renames](web.md#rename-a-conversation) the
conversation.

**Activity history** lists the runs of this project. **Rotate session**
starts a new native session at the next idle point and asks you first.
The button with the three dots in the header opens **Actions**. In a project
that fills a tablet, what concerns it stands first there.

### Archive a conversation

Keep your finger on the conversation in Projects and select **Archive**, or tap
its name in the open conversation and select **Archive conversation**. The
conversation leaves the list at once. Select **Undo** in the message to take it
back. Aeolus does the same by itself [after 30 days without
activity](configuration.md#archive-old-conversations). **Settings → General**
shows the number of days.

Open **Archived** at the end of Projects and press a conversation.
**Restore and open** brings it back with its messages and your draft. The
[browser guide](web.md#archive-a-conversation) explains the rest.

### Delete a conversation

Keep your finger on the conversation in Projects and select **Delete**, or tap
its name in the open conversation and select **Delete conversation** at the end.
The app lists what will be deleted and what stays before anything happens. The
project directory and its Git history always stay. Only an empty folder of a
conversation in General goes with it. The [browser
guide](web.md#delete-a-conversation) explains the list and each message.

**Delete conversation** below the list confirms it, **Back** changes nothing.
If the answer is lost, select **Delete conversation** again, also after a
restart of the app. The conversation is deleted only once. Your phone then
discards its drafts, answers and unconfirmed messages for it, also if you
deleted the conversation on another device.

## Activity and usage

**Activity** shows the current work of all projects. On a tablet it follows a
project that fills the window. Each card shows the latest progress with the
subagents and workers below it. Turns that wait follow with their reason. Press
a card to open the project, or its details if you are in that project already.
A row for a subagent or a job always opens the details: the task, times, tool
calls and the result as far as they are known. The details follow the attempt
while it runs. If another attempt replaces it, a note says so. Close the
details and open the current card. **Open conversation** leads to the request
that the attempt works on. **Run details** can show elapsed time, tools that
finished (including failures) and reported output tokens. Missing numbers stay
blank.

**History** beside the bar lists the latest 20 runs grouped by local date.
Older ones appear as you scroll down. Use **Search activity** to find a
project, task or agent in all known runs, including runs outside the first
page. The settings of a project have the same list for that project alone.
Press a run to open its details. At their lower edge you can stop a task,
review an interrupted one, or amend, redirect or stop a [delegated
job](web.md#inspect-a-batch). The app names what it is about to stop and asks
first. **Back** changes nothing. Before sending, check the project, job and
task shown above **Instructions**. A message to a job stays on the phone until
the daemon has accepted it, even if you close the sheet. If a job has changed
in the meantime, the daemon refuses the message. Open the action again and send
it once more.

The two bars in the header of the console show
[what is left](web.md#see-what-is-left): the upper one for the architects, the
lower one for the executor accounts, each with its average. A phone narrower
than 360 points shows the bars without numbers. You can still tap them
for the figures.

Press them, or **Usage** at the top of Projects, for the details: one row for
each architect and account. Press a row for all its periods and budgets. The
time in it reads this one again, and **Refresh all** reads everything. The app
checks by itself while the console or the details are visible and the app is in
front. If such a check fails, the last numbers stay.

The ring in **Overview** names a single source and limit. A second window
and a daily budget can appear below it. Select **Architects** or **Executors**
to narrow the list when both are present. Tap **Compact list** to compare
all sources without the ring. Tap **Show overview** to bring it back.
Neither action refreshes usage. Aeolus remembers the choice, and every browser
and phone shows the same one.
[Inspect architect quota](cli.md#inspect-architect-quota) explains the
numbers. The bars and the entry are missing if the daemon reads no usage.

## Settings

Open **Settings** at the top of Projects. Use the arrow at the lower left or
the system Back action to return. On a tablet **Settings** is at the bottom of
the panel and the arrow in the header.

**General** holds what belongs to this device and its connection.

- **Appearance** and **Language** take effect at once and stay on the phone.
  **System** follows the light or dark mode of the phone.
- **Connection** shows the address and whether the daemon answers. **Edit
  connection** opens the form of the first start. Enter the token again, even
  if only the address changes. **Cancel** stops a running check. If the check
  fails, the message says why and the saved connection stays in use.
- **Sign out** asks first.
- Open **Remembered devices** under **Connection** to list the browsers that
  [stay signed in](web.md#remember-a-browser). Select **Revoke** to end the
  access of one. **Not confirmed** means that the answer was lost. Select
  **Retry**. The app holds the token itself and is not in this list.

You can paste a whole address such as `http://100.64.0.1:8769/` or the line
that `aeolus web status` prints into **Address**. The port moves to its own
field when you go on to the next one. The eye beside the token shows what you
entered. If the daemon runs with
[temporary network access](web.md#temporary-network-access), leave the token
empty.

**Environment** shows the local checks of the running daemon and the command
that repairs a problem. A dot marks the tab when something needs attention.
Run the command on the computer. **Refresh** requests a new check. If it
fails, the last results keep their timestamp and show a warning. An older
daemon has no such tab.

**About** shows the daemon version and links to the matching source.
**Open source license** reads the license from that daemon. Scroll through
the text and long-press to select it. **Third-party licenses**
lists the icons and the bundled fonts.
