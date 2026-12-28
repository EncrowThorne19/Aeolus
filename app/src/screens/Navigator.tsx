import { memo, useMemo, useRef, useState, type ComponentRef } from "react";
import { SectionList, useWindowDimensions, View } from "react-native";
import {
  described,
  links,
  pending,
  sidebar,
  withInbox,
  type Group,
  type Link,
  type Session,
} from "../../../client/navigation.js";
import { groupMoves } from "../../../client/moves.js";
import { tr } from "../../../client/text.js";
import { useHint } from "../keys";
import { useActions, useSession, type Page } from "../session";
import {
  headerHeight,
  Chevron,
  Brand,
  Frost,
  currentRow,
  Dot,
  fold,
  Icon,
  IconButton,
  PanelButton,
  Press,
  radius,
  Row,
  Text,
  themed,
  touch,
  useDark,
  useDock,
  usePanels,
  useSince,
} from "../ui";
import { stands } from "../ui/motion";
import { line, unselectable } from "../ui/platform";
import { MORE, useConversationMenu } from "./ConversationMenu";
import { ListCell, useListKeys, useOpening } from "./NavigatorKeys";

/** Below the last row. */
const END = 16;

/** The rows of a group that shows. The archive is folded until it is opened. */
type Shown = ReturnType<typeof withInbox>[number] & { id: string };
type Mark = NonNullable<Group["mark"]>["key"];

/** The lowest control beside the list, where a mouse can be. */
const small = Math.max(36, line);
/** The icon for a new conversation, and its button around it. */
const ADD = 16;
const round = (width: number) =>
  ({
    width,
    right: 11 - (width - ADD) / 2,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: width / 2,
  }) as const;

/** The left panel: the console, every project with its conversations, pages. */
export function Navigator() {
  const styles = useStyles();
  const dark = useDark();
  const { drawer, foldProject, go, open, setTheme, show, tab } = useActions();
  const opening = useOpening();
  const { phone, gutter, left, right } = usePanels();
  const { docked } = left;
  // The list of a phone runs on below the bar.
  const { room } = useDock();
  const end = phone ? room : END;
  const { height, fontScale } = useWindowDimensions();
  const short = height < 520;
  const inbox = useSession((s) => s.page === "inbox");
  const pages = useSession((s) => links(s.state, s.page, s.subject));
  const groups = useSession((s) => sidebar(s.state, s.page, s.subject));
  const folded = useSession((s) => s.folded);
  // The panel keeps this while it is closed, and nothing else does.
  const [archive, setArchive] = useState(false);
  const [expanded, setExpanded] = useState<"needs" | "unread">();
  // It closes with its last notice, and the next one does not open it again.
  if (
    expanded &&
    !groups.some(({ counts }) =>
      counts?.some(({ key, opens }) => key === expanded && opens),
    )
  )
    setExpanded(undefined);
  const sections = useMemo(() => {
    const hidden = archive ? folded : [...folded, "archived"];
    return withInbox(groups, expanded, hidden);
  }, [groups, expanded, folded, archive]);
  // What moves is drawn anew, so that the others and the reader stay.
  const [name] = useState(groupMoves);
  const [drawn, rowKeys] = useMemo(() => {
    const keys = name(sections);
    const drawn = sections.map((section, i) => ({
      ...section,
      id: section.key,
      key: keys.sections[i],
    }));
    return [drawn, keys.rows];
  }, [name, sections]);
  // Beside the list there is nothing more to open.
  const working = right.shown
    ? undefined
    : () =>
        phone
          ? tab("right")
          : right.docked
            ? fold?.("right", false)
            : drawer("right");
  const visit = (page: Page) =>
    opening({ page, subject: "main" }, () =>
      page === "chat" ? open("main") : go(page),
    );
  // The archive opens at the end of the list, often below the edge. Bring in
  // as many of its rows as fit below the heading.
  const list = useRef<ComponentRef<typeof SectionList<Session, Shown>>>(null);
  const last = useRef({ height: 0, heading: 0, opens: false }).current;
  function reveal(_: number, height: number) {
    if (last.opens)
      // The list stops at its end by itself.
      list.current?.getScrollResponder()?.scrollTo({
        y: last.height - end - last.heading,
        animated: !stands(),
      });
    last.height = height;
    last.opens = false;
  }
  function turn({ id, kind }: Shown, hidden: boolean) {
    if (kind === "project") return foldProject(id, hidden);
    last.opens = !hidden;
    setArchive(!hidden);
  }
  const follow = ({ key }: Link) =>
    key === "usage"
      ? show("Usage")
      : visit(key === "main" ? "chat" : (key as Page));
  const link = (to: Link) => {
    const { key, label, icon, current } = to;
    const onPress = () => follow(to);
    // Leave room for the list on a short screen, even with large text.
    if (short && key !== "main")
      return (
        <Press
          key={key}
          id={key + "-link"}
          accessibilityRole="button"
          accessibilityLabel={label}
          tip={label}
          {...currentRow(current)}
          onPress={onPress}
          fill={current ? "selected" : "none"}
          style={[styles.compact, current && styles.active]}
        >
          <Icon name={icon} tone="mid" />
          {left.width >= 330 * fontScale && (
            <Text lines={1} style={styles.shrink}>
              {label}
            </Text>
          )}
        </Press>
      );
    return (
      <Row
        key={key}
        id={key + "-link"}
        icon={icon}
        title={label}
        selected={current}
        low={docked}
        onPress={onPress}
      />
    );
  };
  useListKeys(
    pages,
    useMemo(
      () =>
        working
          ? sections
          : sections.map((section) => ({
              ...section,
              counts: section.counts?.filter(({ key }) => key !== "running"),
            })),
      [sections, !working],
    ),
  );
  const [main, ...others] = pages;
  const settings = others.pop();
  return (
    <View style={[styles.panel, { paddingHorizontal: gutter }]}>
      <View style={[styles.brand, docked && styles.tall]}>
        <View style={styles.name}>
          {!phone && <Brand size={32} />}
          <Text kind={phone ? "hero" : "title"} lines={1} style={styles.shrink}>
            {phone ? tr("Projects") : "Aeolus"}
          </Text>
        </View>
        {phone ? (
          <>
            <SearchButton compact />
            {pages.slice(1).map((to) => (
              <IconButton
                glass
                key={to.key}
                id={to.key + "-link"}
                label={to.label}
                icon={to.icon}
                onPress={() => follow(to)}
              />
            ))}
          </>
        ) : (
          <>
            <IconButton
              glass
              id="new-project"
              label={tr("New conversation")}
              icon="new"
              onPress={() => show("NewProject")}
            />
            <PanelButton
              close
              side="left"
              id="hide-projects"
              label={tr("Hide sidebar")}
              icon="menu"
              onDrawer={() => drawer()}
            />
          </>
        )}
      </View>
      {!phone && <SearchButton />}
      {!phone && link(main)}
      <SectionList
        ref={list}
        testID="project-list"
        style={styles.list}
        contentContainerStyle={{ paddingBottom: end }}
        // It would show for a moment whenever a phone comes back to the view.
        showsVerticalScrollIndicator={!phone}
        sections={drawn}
        keyExtractor={(row) => rowKeys.get(row.key) ?? row.key}
        stickySectionHeadersEnabled={false}
        CellRendererComponent={ListCell}
        initialNumToRender={20}
        onContentSizeChange={reveal}
        renderSectionHeader={({ section }) => (
          <>
            {!!section.label && (
              <Heading
                section={section}
                open={inbox}
                low={docked}
                onPress={() =>
                  section.kind === "inbox"
                    ? visit("inbox")
                    : turn(section, !section.folded)
                }
                onHeight={(height) => {
                  last.heading = height;
                }}
              />
            )}
            {section.counts && (
              <View style={!docked && styles.paper}>
                {section.counts.map(({ key, ...counter }) => (
                  <Counter
                    key={key}
                    id={"summary-" + key}
                    kind={key}
                    {...counter}
                    low={docked}
                    expanded={key === "running" ? undefined : expanded === key}
                    onPress={
                      !counter.opens
                        ? undefined
                        : key === "running"
                          ? working
                          : () =>
                              setExpanded(expanded === key ? undefined : key)
                    }
                  />
                ))}
              </View>
            )}
          </>
        )}
        renderItem={({ item, index, section }) => (
          <View
            style={
              !docked && [
                styles.grouped,
                index === 0 && styles.first,
                index === section.data.length - 1 && styles.last,
              ]
            }
          >
            <SessionRow session={item} low={docked} />
          </View>
        )}
        renderSectionFooter={({ section }) =>
          section.data.length || !section.empty ? null : (
            <Text kind="small" style={styles.empty}>
              {section.empty}
            </Text>
          )
        }
      />
      {!phone && (
        <View
          style={[
            styles.foot,
            !docked && styles.paper,
            !docked && styles.separate,
          ]}
        >
          {!short && others.map(link)}
          <View style={styles.line}>
            {short && others.map(link)}
            {short ? (
              settings && link(settings)
            ) : (
              <View style={styles.grow}>{settings && link(settings)}</View>
            )}
            <IconButton
              id="theme"
              label={dark ? tr("Light") : tr("Dark")}
              icon={dark ? "sun" : "moon"}
              onPress={() => setTheme(dark ? "light" : "dark")}
            />
          </View>
        </View>
      )}
    </View>
  );
}

/** In the header if the docked panel can be hidden, otherwise in the panel. */
export function SearchButton({ compact = false }: { compact?: boolean }) {
  const { show } = useActions();
  const shortcut = useHint("search");
  const styles = useStyles();
  if (!compact)
    return (
      <Press
        id="search-projects"
        accessibilityRole="button"
        accessibilityLabel={tr("Search")}
        tip={shortcut ? `${tr("Search")} (${shortcut})` : tr("Search")}
        onPress={() => show("Search")}
        style={styles.search}
        fill="solid"
      >
        <Frost thin />
        <Icon name="search" size={16} tone="mid" />
        <Text tone="mid" style={styles.grow}>
          {tr("Search")}
        </Text>
        {shortcut && (
          <Text tone="mid" kind="small">
            {shortcut}
          </Text>
        )}
      </Press>
    );
  return (
    <IconButton
      glass
      id="search-projects"
      label={tr("Search")}
      shortcut={shortcut}
      icon="search"
      onPress={() => show("Search")}
    />
  );
}

const signs = {
  needs: { icon: "question", tone: "amber" },
  unread: { icon: "mail", tone: "accent" },
  running: { icon: "pulse", tone: "green" },
} as const;

/** How much waits or works. With nothing to open it takes no press. */
function Counter(props: {
  id: string;
  kind: keyof typeof signs;
  label: string;
  count: string;
  opens: boolean;
  low: boolean;
  expanded?: boolean;
  onPress?: () => void;
}) {
  const styles = useStyles();
  const { id, label, count, expanded, onPress } = props;
  const { icon, tone } = signs[props.kind];
  const shown = props.opens ? tone : "muted";
  const style = [styles.summary, props.low && styles.low];
  const name = label + " " + count;
  const content = (
    <>
      <Icon name={icon} size={18} tone={shown} />
      <Text kind="label" style={styles.grow}>
        {label}
      </Text>
      <Text kind="label" tone={shown}>
        {count}
      </Text>
    </>
  );
  if (!onPress)
    return (
      <View testID={id} accessible accessibilityLabel={name} style={style}>
        {content}
      </View>
    );
  return (
    <Press
      id={id}
      accessibilityRole="button"
      accessibilityLabel={name}
      aria-expanded={expanded}
      style={[style, expanded && styles.active]}
      fill={expanded ? "selected" : "none"}
      onPress={onPress}
    >
      {content}
    </Press>
  );
}

/**
 * The heading of the inbox opens its page. The others fold their rows, and a
 * project also takes a new conversation there.
 */
function Heading(props: {
  section: Shown;
  /** Whether that page is open. */
  open: boolean;
  low: boolean;
  onHeight: (height: number) => void;
  onPress: () => void;
}) {
  const styles = useStyles();
  const { show } = useActions();
  const { section, low, onPress } = props;
  const { id, kind, label, count, folded, mark, starts } = section;
  const inbox = kind === "inbox";
  const shortcut = useHint("inbox");
  const hint = inbox && shortcut ? `${label} (${shortcut})` : section.hint;
  // It stands for the open conversation while that is folded away.
  const current = inbox ? props.open : folded && !!section.current;
  const create = tr("New conversation") + " · " + label;
  return (
    <View style={styles.above}>
      <Press
        id={"group-" + id}
        tip={hint}
        accessibilityRole="button"
        accessibilityLabel={[label + " " + count, folded && mark?.label]
          .filter(Boolean)
          .join(" · ")}
        {...currentRow(current)}
        aria-expanded={inbox ? undefined : !folded}
        onPress={onPress}
        onLayout={({ nativeEvent: { layout } }) => {
          if (kind === "archived" && folded) props.onHeight(layout.height);
        }}
        fill={current ? "selected" : "none"}
        style={[
          styles.heading,
          low && styles.low,
          starts && styles.clear,
          current && styles.active,
        ]}
      >
        <Text
          kind="small"
          tone={current ? "ink" : "muted"}
          lines={1}
          style={styles.label}
        >
          {label}
        </Text>
        {!inbox && <Chevron open={!folded} size={14} />}
        <View style={styles.grow} />
        {(folded || kind === "archived") && <Text kind="small">{count}</Text>}
        {folded && mark && <Sign mark={mark.key} />}
        {inbox && <Icon name="right" size={14} tone="muted" />}
      </Press>
      {starts && (
        <Press
          id={"new-in-" + id}
          tip={create}
          accessibilityRole="button"
          accessibilityLabel={create}
          onPress={() => show("NewProject", { place: id })}
          style={[styles.start, low && styles.smaller]}
        >
          <Icon name="add" size={ADD} tone="muted" />
        </Press>
      )}
    </View>
  );
}

const SessionRow = memo(function SessionRow(props: {
  session: Session;
  low: boolean;
}) {
  const { drawer, peek, show, state } = useActions();
  const opening = useOpening();
  const styles = useStyles();
  const { session, low } = props;
  const { key, apart, status, shortcut, delegation, notice } = session;
  const age = useSince(session.at);
  const asks = !!shortcut && shortcut.notice?.mark !== "unread";
  const { near, around, ways, more } = useConversationMenu(
    key,
    session.title,
    session.open,
    session.archived !== undefined,
  );
  function press({ question, archived, open: place }: Session) {
    if (archived !== undefined)
      return show("ArchivedConversation", { subject: place.id });
    if (!question)
      return opening({ page: "chat", subject: place.id }, () =>
        peek(place.id, place.entry, place.visit),
      );
    // It may have been answered since this row was drawn.
    const now = pending(state(), question);
    if (now) show("Decision", { id: now.id });
    else drawer();
  }
  return (
    <View style={[styles.line, unselectable]} {...around}>
      <View style={styles.grow}>
        <Row
          id={key}
          ways={ways}
          title={session.title}
          detail={session.archived ?? session.text}
          detailTone={asks || notice ? "mid" : undefined}
          label={described(session, age)}
          selected={session.current}
          low={low}
          oneLine
          leading={notice && <Sign mark={notice.mark} />}
          end={
            <View style={styles.end}>
              {!!apart && (
                <Text kind="small" lines={1} style={styles.apart}>
                  {apart}
                </Text>
              )}
              {near && <View style={styles.more} />}
              {status &&
                (status.waiting ? (
                  <View style={styles.sign}>
                    <Icon name="clock" size={15} tone="muted" />
                  </View>
                ) : (
                  <Sign mark="running" />
                ))}
              {shortcut ? (
                <View style={styles.sign} />
              ) : (
                !status &&
                !near &&
                !!age && (
                  <Text kind="small" style={styles.age}>
                    {age}
                  </Text>
                )
              )}
            </View>
          }
          detailEnd={
            delegation && (
              <Text
                testID={delegation.key + "-mark"}
                kind="small"
                lines={1}
                tone={delegation.key === "on" ? undefined : "amber"}
              >
                {delegation.label}
              </Text>
            )
          }
          onPress={() => press(session)}
        />
      </View>
      {shortcut?.notice && (
        <Press
          id={shortcut.key}
          accessibilityRole="button"
          accessibilityLabel={described(shortcut)}
          tip={described(shortcut)}
          onPress={() => press(shortcut)}
          style={[styles.shortcut, low && styles.higher]}
        >
          <Sign mark={shortcut.notice.mark} />
        </Press>
      )}
      {more(11 + 22 * (Number(!!status) + Number(!!shortcut)), low ? 2 : 3)}
    </View>
  );
});

/** A decision, a new message or work in progress. */
function Sign({ mark }: { mark: Mark }) {
  const styles = useStyles();
  return (
    <View style={styles.sign}>
      {mark === "unread" ? (
        <Dot />
      ) : mark === "running" ? (
        <View style={styles.live}>
          <Dot tone="live" />
        </View>
      ) : (
        <Icon name={mark} size={16} tone="amber" />
      )}
    </View>
  );
}

const useStyles = themed((c) => ({
  panel: { flex: 1 },
  tall: { minHeight: headerHeight.desktop },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    borderRadius: 24,
    minHeight: touch,
    paddingHorizontal: 15,
    paddingVertical: 7,
    marginBottom: 10,
  },
  grouped: {
    backgroundColor: c.paper,
    paddingVertical: 1,
    paddingHorizontal: 5,
  },
  first: {
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    paddingTop: 5,
  },
  last: {
    borderBottomLeftRadius: radius.card,
    borderBottomRightRadius: radius.card,
    paddingBottom: 5,
  },
  live: {
    width: 14,
    height: 14,
    borderRadius: 7,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: c.positive,
  },
  separate: { marginTop: 10 },
  paper: {
    backgroundColor: c.paper,
    borderRadius: radius.card,
    paddingHorizontal: 5,
    paddingBottom: 6,
    borderTopWidth: 0,
  },
  brand: {
    minHeight: headerHeight.compact,
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: -6,
  },
  name: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingLeft: 8,
  },
  shrink: { flexShrink: 1 },
  list: { flex: 1, marginTop: 5 },
  above: { marginTop: 8 },
  heading: {
    minHeight: touch,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 11,
    borderRadius: radius.control,
  },
  low: { minHeight: small },
  // What stands at the end of the heading leaves this for its button.
  clear: { paddingRight: 11 + ADD + 12 },
  // The icon is in line with the ends of the rows.
  start: { ...round(touch), position: "absolute", top: 0, bottom: 0 },
  smaller: round(small),
  label: { fontWeight: "600" },
  active: { backgroundColor: c.selected },
  empty: { paddingHorizontal: 11, paddingVertical: 6 },
  summary: {
    minHeight: 46,
    // As in a Row, so that the names of the projects line up with it.
    paddingHorizontal: 11,
    alignItems: "center",
    gap: 11,
    flexDirection: "row",
    borderRadius: radius.control,
  },
  // Over the place that the row leaves for it at the end of its first line.
  shortcut: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    width: touch,
    alignItems: "flex-end",
    paddingTop: 9,
    paddingRight: 11,
    borderRadius: radius.control,
  },
  higher: { paddingTop: 8 },
  sign: {
    width: 16,
    height: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  end: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 6,
    maxWidth: "60%",
  },
  apart: { flexShrink: 1 },
  age: { fontVariant: ["tabular-nums"] },
  foot: { paddingTop: 9, borderTopWidth: 1, borderTopColor: c.line },
  compact: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "center",
    minHeight: touch,
    alignItems: "center",
    gap: 6,
    borderRadius: radius.pill,
  },
  line: { flexDirection: "row", alignItems: "center" },
  // As high as the text beside it, so that the row keeps its height.
  more: { width: MORE },
  grow: { flex: 1 },
}));
