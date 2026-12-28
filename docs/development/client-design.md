# Browser and Android design

The desktop browser, the phone browser and Android use one visual language
and the same React Native controls. Adapt to available space, the keyboard,
the pointer and the safe area. The [native client contract](../specs/17-native-client.md)
defines navigation, drafts and what counts as read.

## First connection

Place the wind mark over two slanted tiles inside a pair of orbits. Put
this illustration beside a single form on a desktop and above it on a
phone. Scale it down or drop it when the keyboard needs the space. Keep
the inputs mounted through that change. Preserve the browser password
manager fields, the explicit remember switch and the separate address and
port on Android. Never put a credential into a heading or a status label.

Reuse the mark and orbits on the first empty console. Give the user two
ways in, a solid neutral button to start work and a glass button to search.
Show real work, a conversation name or a setup instruction in preference
to this invitation.

Use one connection indicator. Let the activity footer take over from
the header on a wide screen. A project keeps its directory under its name.
If the connection stays down, add a compact notice with a manual retry.
Tell the user that work can continue on the daemon. Keep their draft
available. Never infer a stop or invent a retry time.

## Settings

Keep General, Environment (when supported) and About in one tab strip.
Preserve unsent edits while switching tabs. Show the three appearances as
miniatures, with both a ring and a check on the selection. Put language
and access in separate groups. Device cards use the short ID and dates
from the server. Keep the warning visible if a revocation is unconfirmed.

Group readiness checks by role and separate blocking findings from optional
tools. Timestamp a successful read and identify stale results on failure.
Keep the actual daemon version, source and license texts available in About.
Keep the full text selectable. A sheet that replaces a spinner with a
document needs the same reading and touch area as one that opens with
the document already loaded. On Android, keep the whole moving body
inside its frame, even when the keyboard changes the space available.

## Layers

- Draw one stationary `Sky` in the window. Each sliding side panel needs
  its own sky with independent gradient IDs. Docked panels share the
  window's background. The top blends blue at the left
  with lilac and a little rose at the right. Fade to a neutral canvas near
  the middle. Dark mode uses blue and graphite over near black. The sky
  never follows a scrolling row.
- Lay reading surfaces on opaque `paper`. Keep a single plane for a wide
  conversation. On a phone group an answer with its source and actions.
  Use a pale blue bubble on the right for the user's words. The sender
  and alignment must still distinguish a message without its color.
- Use `Glass` or `Frost` for navigation, a floating composer and quick actions.
  Leave the text sharp. Use thin glass only over the sky. A light rim and
  soft shadow separate the controls from the canvas. Browsers can blur
  the backdrop. Android and browsers without that effect increase the
  surface opacity over moving text, and one shadow does for a control. Never blur an entire page or its rows.
  A bar and a round action above content that scrolls are a `GlassTabs` and a
  `GlassPane` over a `GlassSource`. On Android 13 and later they bend the
  light at the rim, Android 12 blurs, and an older system, battery saver or
  high contrast text gets the solid tint. Draw text and icons on them in `ink`
  or `body`. The veil keeps 4.5 to 1 for these over any content.
  If the browser requests reduced transparency, use solid paper for
  controls. Follow changes in either direction without disturbing focus.
- The bar of a phone and the round button beside it are clear glass, `GlassTabs`
  and `GlassPane`. The blur is small, the rim bends what passes below and
  the veil covers 42 percent, or as much as the text needs. Use it for these
  two only, because each piece filters again while something moves below it.
  A browser that cannot bend keeps the blur, the rim and the shadow under a
  denser veil. A bed marks the selected tab and travels to the next one. A
  finger that stays or slides holds a lens, which selects where it is lifted
  and gives up 56 points above or below the bar. With reduced motion the bed
  jumps and nothing swells or stretches.
- Use solid sheets. Show a grabber on a bottom sheet and dim the view
  behind it once. A wide dialog stays centered. Anchor a short menu to
  its trigger when space permits. Keep a warning and its action close
  together, away from the usual affirmative action. The veil only dims. A
  floating menu keeps the surrounding screen visible.

## Forms and decisions

Start conversation settings with the title and directory. Keep the
architect and current work distinct from the controls that change them.
Begin the form for a new conversation with its place, as short buttons that wrap,
and keep one line below them for what the chosen one means. The browser of
folders keeps its height from one folder to the next, its path stands above the
list and its buttons stay at the lower edge.
For a new conversation show the selected architect's model next to the choice.
Keep the first message through a failed request. Disable the controls
while waiting for its receipt.

Give a project question its source, the full question and the choices in
reading order. Offer free text only when allowed. Clear the local validation
hint as soon as the answer is valid. Editing cannot confirm delivery or
make a stale question current, so keep those warnings. Keep the action in the
footer within reach of a thumb. A short confirmation uses a centered
title, a clear verb and a way to cancel. On a short screen drop the
decorative icon before taking space from the text or actions.

When an Android sheet changes around a field, keep the current text under
the cursor. A letter can arrive before the form has published the previous
edit. Check a continuous word as well as the first key, a clear and a
replacement from the form.

## Scale and color

Read `client/theme.js` and `app/src/ui/sizes.ts` for the actual values in
both schemes. Dimensions are logical points. Use the shared components
before adding a local style.

| Element | Starting point |
| --- | --- |
| Page title | Instrument Sans semibold, 32 with a 39 line height |
| Dialog or panel title | Instrument Sans semibold, 22 with a 28 line height |
| Conversation | 16 with a 25 line height, system fallback for other scripts |
| Body and metadata | 15 and 12.5 respectively. Use tabular figures for changing numbers |
| Reading pane, sheet, card | Corner radii of 32, 36 and 26 |
| Bubble, field | Corner radii of 22 and 16 |
| Phone content | 18 at the sides, 12 between groups, 18 inside a card |
| Desktop at 1440 | 244 for projects, 802 for the conversation, 298 for activity, 24 around and between them |
| Desktop text | Center up to 706 for messages and 730 for the composer. Secondary pages use up to 790 |
| Controls | Give a finger at least 44 by 44. Let the height grow with text |

Use green for the primary action and live work, blue for navigation and
unread content, amber for attention and red for danger. Give every state
a name or a distinct shape. Keep a contrast ratio of at least 4.5 for
normal text on the reading surface, for the primary action and for labels
directly on the sky. Check each gradient endpoint in both schemes.

A conversation is its title, with its directory where that is shown, and
the marks of its state: a dot for running work, a clock for a wait, a question
mark, a dot for an unread reply. It has no icon, color or initial of its own.
`AgentMark` identifies the provider. Start a title at the edge of its list or
card, whatever the state, so that all names form one column. A state stands
behind the name. Only the inbox, which is a list of states, puts it in front,
in a column of one width.

The project list has two lines for a conversation. Keep the title, the mark and
the time on the first, and the text and the delegation label on the second.
The marks form one column and the times end at one edge. The title and the text
give way with an ellipsis, never the time or the label. Use the short forms of
`since` for the time. Set the second line in the size and color of metadata, and
only the reason of a wait in amber. A heading is quieter than the titles below
it, and folding it leaves its height as it was. Compare the list in Chinese at
390, 700 and 1440, because the labels there have other widths.

The button for the menu of a row takes the place of the time while a mouse is on
the row. A mark beside it stays, and the row keeps its height. The menu begins
with the title on a wide window, because it can cover the row. A switch in a menu
names its value at the end of its line and leaves the menu open.

The plus in the heading of a project is always there, quieter than the name and in
line with the marks and times below it. A count or a mark of a folded project
stands before it.

## Run details

Put the title and agent beside a way back to the source.
Show reported measurements in a short strip with individual labels. Keep
the elapsed clock local to its cell. Count tool calls with a known outcome.
Output tokens exclude the incoming context. Leave a reading out if the
attempt is incomplete or its totals could span multiple commands.
Use time, a small glyph and text for a history event, in daemon order.
An attempt change removes the old measurements and controls together.

## Instructions for a job

Put the action in the sheet title and the selected job beneath it.
Keep its project, executor, state and task together above the editable
instructions. They describe the target when the sheet opened. A live
update must never attach a draft to a different job or attempt.

## Folded turns and live cards

A request and its result occupy one rounded surface. Join the edges only
for the two consecutive rows of the same turn. Keep each row measurable
on its own. A turn of a project is one target: both rows open the project
at the same place, up to the edges of the card and without a gap between
them. Do not draw a chevron on it, because no press unfolds it. Both rows
start at the inner edge, the second one with the mark of its state. The name
of the project is part of the request. It is the only one there, so set it
apart from the other small text and keep the full name in the label. Make
each row a link with a name of its own, and only one of them a stop of the
tab key. An answer of the console itself has nothing to open. It keeps a
chevron in front of both rows, which unfold the turn. An open turn has the
chevron at the same edge.

The reply excerpt is reading text. Use the body size (15) or larger and
keep ordinary replies at a contrast ratio of 10 or more on both folded
surfaces. The author, clock and status can use the smaller label size.

The whole running card is one target behind its texts. Its buttons, its jobs
and a reply that can be selected stand above it.

Keep the running card and the console block it replaces the same size.
Reserve the update and step lines while they are empty. Place a mint disc
behind the activity ring and keep the status in words next to the agent.
A completed run takes one line. Changing tools, elapsed time or preview
content must leave the reader's selection in place.

Announce a change of phase once to a screen reader. Keep the announcement
separate from the clock and changing progress lines. On Android use a
label so there is no second copy of the status to paint over the card.

On short screens share one footer row between Usage, Settings and the
theme switch. Keep full hit targets and spoken labels when only the icons
fit. Leave room to see the archive heading and the rows it opens.

Show the full destination name and directory before restoring or deleting.
Group the items that stay separately from the items that will be deleted.
Keep the confirmation action outside the scrollable content.

A temporary message follows the frontmost surface. Place it above the
composer, below a floating heading or above a question, clear of the
choices. Moving it keeps its expiry and must not announce it twice.
Withdraw an undo action as soon as the corresponding archive ends,
including when another device restores or deletes the conversation.

## Usage

Put the role bars in a single glass button. Reserve the slots for the
marks, numbers and reset hints before data arrives. Draw a provider mark
only for a single known provider. Use a role mark for a mix. Keep the
individual readings in the accessible label. Deduct the visible side
panels, safe areas, controls and title before choosing a layout. Include
the buttons that move to the header when the keyboard opens. Use the
single line only if there is room for both reset hints. Keep the height
of the header constant.

Name one account or model group and one limit inside the ring. The arc
uses its remaining share with the same precision as the bar. Draw the
track alone for zero. Leave the ring out when there is no measured limit.
Keep reset times, cached states and separate budgets visible. A pair of
small tiles can show a second window and an executor budget with their
own names. At large text sizes place the figures below the ring. Offer
a compact list for comparing all sources. Changing the layout or scope
uses the same data and keeps the same refresh schedule. The layout is the
user's choice for every device, the scope only for the open sheet.

## Floating conversation

Open the project above the console using the same reader and composer
as the full view. On a wide window put it in the middle, at most 760 by 860
points, and leave at least 24 points of the console at the sides and 55 above
and below. In a browser it comes out of the pressed row like a funnel and goes
back there, so the user sees where it belongs. A drawing of its paper, its title
and grey lines flies in its place. The conversation never bends.
Use the phone's separate paper replies here even on a wide desktop.
Give it its name, an expand action and Close. A phone has no expand action,
because the project fills it already. Keep the bar on the underlying page. A
thin green rule in the margin locates a requested message without tinting its
text. Keep long project names from displacing the sender, time or copy action.

## Navigation

On a phone keep Projects, Console and Activity in one bar that never moves,
64 points high, 20 from the sides and 8 above the system's own bar. Icons have
24 points and names 12, and no name is cut at 360 points of width. The round
button stands 12 points beside it and offers what the view is for: New, Write or
History. A view that leaves shifts by an eighth of the width and fades while the
next one arrives from the other side, in the order of the tabs. A second press
on the way turns it round. On a secondary page the bar folds into a round
return button. Content passes below the bar and ends 16 points above it, so
that the last row can be read. Show no scroll bar on the lists of a phone. On a
wide window keep Activity alongside Inbox and Settings. Only an open project
narrows Activity to that conversation. Always leave a visible connection
indicator when the user hides the panel.

Keep a drawer attached to its edge when the window grows wide enough
to dock it. A previous swipe or closing animation must not move it out of
reach. When space narrows again, leave the drawer closed. Keep the
conversation at the same reading position through both changes.

The open composer takes the place of the bar. A hint uses the same height limit
as the field. Let the editor grow with the text up to its line limit, then
scroll within it. Match this height to the system text size. The button and the
first line need their full height even when there is a recipient below the
field. Keep the recipient a full touch target throughout the turn. Pressing it
focuses the draft without moving the cursor. Queue and Interrupt occupy that
same row as the turn starts, keeping the message above it in place. Closing a
sheet can return to an open draft. Never reopen a parked editor just to restore
the last focus.

On a phone the browser can leave the page at its original height while
the keyboard covers part of it. Fit the whole app to the visible area
and follow its offset at normal scale. Keep the layout still during pinch
zoom. Keep the last usable frame while the viewport reports zero size.

Lead Inbox with separate counts for decisions and unread replies. Keep
quiet reminders and ignored entries in their own lists. Give the entire
row a target and leave its explicit actions independently reachable.

Give keyboard help a full-width settings row. Group the shortcuts by
where they work, align key caps on the right and let the label wrap.
Keep a visible keyboard outline around both lines of a folded turn. Use
the green reading guide for that outline and blue for focused controls.
Show a shortcut in the tooltip only where that shortcut works.

Keep the search field, clear button and filters above the results. The
heading of a group says what its rows are. Leave room for the
keyboard. Keep the height stable as the results change.

In Activity history, keep the title and local time on one line, close to
the outcome below it. Divide the list by local date and separate undated
runs. Keep search in the header. Filter in the current conversation or
across the workspace according to where history opened. Keep a way to open
each attempt.

## Interaction

Keep controls in the same relative positions when a message changes, a
count increases or a connection recovers. Keep source text selectable.
Allow long titles to yield to controls. Provide the full name to assistive
technology. Respect a remembered reading position and avoid moving the
composer when a status changes.

Render the visible rows first while a conversation fades in. A browser
then fills in the rest of the loaded page for selection and Find, holding
the same text in place. Skip that staging with reduced motion. Long
histories still mount a window around the reader.

The selection of a glass bar rests on a quiet bed. Under a finger it turns
into a lens that follows, shows larger what it passes and selects where the
finger lifts. A finger that leaves the bar by more than 56 points gives up.
The bar swells by 3 points and gives way by 6 at most. With reduced motion
the bed jumps and the bar stands still.

Use the shared motion helpers. Fade and slide a newly opened view, show
where a sheet came from and move the selected segment. Animate transforms
and opacity, keep identity across live updates and skip nonessential
motion when requested. What closes moves in the first frame after the press
and is gone within a quarter of a second. Only a project that flies back into
its row takes 0.36 seconds. In the app a sheet and a project come all the way
from below on a spring. The conversation and the keyboard follow once they
have arrived, and the search stands from the start where the keyboard leaves
it. Spinners turn only where they can be seen. A full-width drawer has no outer
shadow, nor has a sheet from below in the app. While
it slides, use the rim and a denser tint on the controls. Restore their
shadows and backdrop only on the surface that comes to rest in view.
Respect focus, Escape, Android back and browser
history. Keep text input and its main action in reach above the keyboard.

## Checks

Use the [browser and app scenarios](testing.md#mobile-client) and inspect
the rendered screens. Check both schemes, English and Simplified Chinese,
a narrow phone with its keyboard, a resizing desktop and larger text.
Check hover, visible keyboard focus, touch, reduced motion, offline states
and partial data. Verify a real Android export on an emulator. The browser
address-form export covers interaction but cannot verify system bars,
native font loading, system back or the Android keyboard.
