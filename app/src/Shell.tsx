import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
} from "react";
import { Animated, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { header, panelButton, windowTitle } from "../../client/navigation.js";
import { tr } from "../../client/text.js";
import { exists, same } from "../../client/trail.js";
import { useHint } from "./keys";
import { Shown } from "./place";
import { Actions } from "./screens/Actions";
import { Activity } from "./screens/Activity";
import { ArchivedConversation } from "./screens/ArchivedConversation";
import { AttemptDetail } from "./screens/AttemptDetail";
import { Conversation } from "./screens/Conversation";
import { ConversationMenu } from "./screens/ConversationMenu";
import { ConversationName } from "./screens/ConversationName";
import { ConversationSettings } from "./screens/ConversationSettings";
import { Decision } from "./screens/Decision";
import { DeleteConversation } from "./screens/DeleteConversation";
import { Float } from "./screens/Float";
import { Folders } from "./screens/Folders";
import { History } from "./screens/History";
import { Offline } from "./screens/Offline";
import { Inbox } from "./screens/Inbox";
import { JobMessage } from "./screens/JobMessage";
import { Navigator, SearchButton } from "./screens/Navigator";
import { NewProject } from "./screens/NewProject";
import { PhoneDock } from "./screens/PhoneDock";
import { Rename } from "./screens/Rename";
import { Search } from "./screens/Search";
import { Settings } from "./screens/Settings";
import { Shortcuts, useEverywhere } from "./screens/Shortcuts";
import { Usage } from "./screens/Usage";
import { UsageStrip } from "./screens/UsageStrip";
import {
  inFull,
  Still,
  useActions,
  useSession,
  type OpenSheet,
  type Page,
  type Sheets,
  type View as Session,
} from "./session";
import {
  headerHeight,
  touch,
  fold,
  GlassSource,
  IconButton,
  MenuPlace,
  PanelButton,
  Panels,
  Resumed,
  themed,
  useBack,
  useCover,
  useFloating,
  useFloats,
  usePanels,
  useReducedMotion,
} from "./ui";
import { move, stands } from "./ui/motion";
import { useWindowTitle } from "./trail";

const pages: Record<Exclude<Page, "chat">, ComponentType> = {
  inbox: Inbox,
  settings: Settings,
};
const sheets: {
  [Name in keyof Sheets]: ComponentType<Sheets[Name] & { close: () => void }>;
} = {
  Actions,
  ArchivedConversation,
  Decision,
  ConversationMenu,
  DeleteConversation,
  ConversationSettings,
  Folders,
  NewProject,
  Rename,
  Search,
  AttemptDetail,
  History,
  JobMessage,
  Usage,
  Shortcuts,
};

/**
 * Header, side panels, the current page, what floats and the open sheets. Each
 * part follows only what it shows. A press that opens or closes something above
 * the page draws neither the page nor the panels again, so the movement begins
 * at once.
 */
export function Shell() {
  const { phone } = usePanels();
  return (
    <>
      <Everywhere />
      <GlassSource style={styles.fill}>
        <Workspace />
      </GlassSource>
      {phone && <PhoneDock />}
      <Floating />
      <OpenedSheets />
    </>
  );
}

/** The way back, the keys that work everywhere and where a project goes. */
function Everywhere() {
  const { back, raise } = useActions();
  const rises = useRising();
  useLayoutEffect(() => {
    if (rises) raise();
  }, [rises, raise]);
  useBack(
    useSession((s) => s.returns),
    back,
  );
  useEverywhere();
  return null;
}

/**
 * On a phone every project floats. An address, the way back and a window that
 * becomes narrow can still give one the place. It leaves it before anyone sees
 * it there, or once the sheet above it is closed.
 */
function useRising() {
  const { phone } = usePanels();
  const { get, subscribe } = useCover();
  const project = useSession((s) => !!inFull(s));
  const read = () => phone && project && !get();
  return useSyncExternalStore(subscribe, read, read);
}

function Workspace() {
  const { drawer, tab } = useActions();
  const { phone } = usePanels();
  // A page lies above the tab that it was opened from.
  const open = useSession((s) =>
    !phone ? s.drawer : s.page === "chat" ? s.tab : undefined,
  );
  return (
    <Panels
      left={navigator}
      right={activity}
      names={{ left: tr("Projects"), right: tr("Activity") }}
      open={open}
      onOpen={phone ? tab : drawer}
    >
      {content}
    </Panels>
  );
}

function Content() {
  return (
    <Held>
      <Main>
        <Header />
        <Offline />
        {screen}
      </Main>
    </Held>
  );
}

/** By then a view that gives way to another one is out of sight. */
const AWAY = 260;

/**
 * A page of a phone that leads back to the projects or the activity keeps its
 * look until it is out of sight. Only then the console is drawn in its place.
 */
function Held({ children }: { children: ReactNode }) {
  const { phone } = usePanels();
  const hidden = useSession((s) => phone && s.page === "chat" && !!s.tab);
  const [gone, setGone] = useState(hidden);
  if (!hidden && gone) setGone(false);
  useEffect(() => {
    if (!hidden) return;
    const timer = setTimeout(() => setGone(true), stands() ? 0 : AWAY);
    return () => clearTimeout(timer);
  }, [hidden]);
  const still = useCallback(
    (next: Session) => phone && !gone && next.page === "chat" && !!next.tab,
    [phone, gone],
  );
  return <Still still={still}>{children}</Still>;
}

function CurrentScreen() {
  const { docked } = usePanels().left;
  const place = useShown(!docked);
  const rises = useRising();
  const Screen = place.page === "chat" ? Conversation : pages[place.page];
  // Nothing of it changes with a drawer or a sheet that useShown() waits for.
  const screen = useMemo(
    () => (
      <Below>
        <Screen />
      </Below>
    ),
    [Screen],
  );
  // Drawing it here first would be for nothing.
  if (rises) return null;
  return (
    <Shown.Provider value={place}>
      <Resumed.Provider value={place.returned}>
        <Entering
          key={place.page === "chat" ? "chat/" + place.subject : place.page}
          aside={docked ? 0 : place.returned ? -SHIFT : SHIFT}
          leaving={place.leaving}
        >
          {screen}
        </Entering>
      </Resumed.Provider>
    </Shown.Provider>
  );
}

function Floating() {
  const float = useSession((s) => s.float);
  return float && <Float {...float} />;
}

function OpenedSheets() {
  return useSession((s) => s.sheets).map((sheet) => (
    <OpenedSheet key={sheet.key} sheet={sheet} />
  ));
}

/**
 * What is below a floating project stands still until that is out of sight.
 * Otherwise each snapshot would lay out a long console that nobody can use,
 * and closing would wait for it. A link to one of its messages ends this at
 * once.
 */
function Below({ children }: { children: ReactNode }) {
  const floating = useFloating();
  const still = useCallback(
    (next: Session, shown: Session) =>
      !!next.float ||
      (floating &&
        next.subject === shown.subject &&
        next.entry === shown.entry),
    [floating],
  );
  return <Still still={still}>{children}</Still>;
}

// The same elements each time, so that a part draws again only for itself.
const navigator = <Navigator />;
const activity = (
  <Below>
    <Activity />
  </Below>
);
const content = <Content />;
const screen = <CurrentScreen />;

/** How far a new screen slides in, towards the way back or away from it. */
const SHIFT = 18;
// How long to wait for what closes above the screen. The drawer is out of
// sight some time before it stands still.
const DRAWER = 165;
const SHEET = 185;
/** How much of a screen is seen while it waits to be replaced or starts. */
const DIM = 0.35;

/**
 * The place on the screen. Drawing a conversation keeps a phone busy, and
 * then a drawer or a sheet that closes at the same time would not move but
 * vanish. So it closes first, while the header already names the next place.
 */
function useShown(waits: boolean): Shown {
  const next = useSession(({ page, subject, entry, returned }) => ({
    page,
    subject,
    entry,
    returned,
  }));
  const cover = useSession((s) =>
    s.drawer ? DRAWER : s.sheets.length ? SHEET : 0,
  );
  const before = useRef(0);
  const still = useReducedMotion();
  const [turn, setTurn] = useState({ next, shown: next, wait: 0 });
  // An archived or deleted conversation has nothing left to show. It leaves
  // at once, while its reader's place can still be written down.
  const gone = useSession((s) => !exists(s.state, turn.shown));
  if (turn.next !== next || (gone && turn.shown !== next)) {
    const stays = !gone && !still && waits && !same(turn.shown, next);
    const wait = stays ? before.current : 0;
    setTurn({ next, shown: wait ? turn.shown : next, wait });
  }
  useEffect(() => {
    before.current = cover;
  });
  useEffect(() => {
    if (turn.shown === turn.next) return;
    const timer = setTimeout(
      () => setTurn({ ...turn, shown: turn.next }),
      turn.wait,
    );
    return () => clearTimeout(timer);
  }, [turn]);
  return useMemo(
    () => ({ ...turn.shown, leaving: turn.shown !== turn.next }),
    [turn],
  );
}

/**
 * Brings a screen in, except the first one, one that floated until now and one
 * that comes with the whole view of a phone. One
 * that leaves only turns pale, so that there is always something behind the
 * drawer that closes.
 */
function Entering(props: {
  /** Where it comes from, in points to the right. */
  aside: number;
  leaving: boolean;
  children: ReactNode;
}) {
  const { aside, leaving } = props;
  const floats = useFloats();
  const cover = useCover();
  const { phone } = usePanels();
  const [rest] = useState(
    () => !started || floats.get() || (phone && cover.get()) || stands(),
  );
  const place = useRef(new Animated.Value(rest ? 0 : aside)).current;
  const opacity = useRef(new Animated.Value(rest ? 1 : DIM)).current;
  useEffect(() => {
    started = true;
    move(place, 0, "settle");
  }, [place]);
  useEffect(
    () => move(opacity, leaving ? DIM : 1, "appear"),
    [leaving, opacity],
  );
  return (
    <Animated.View
      testID={leaving ? "leaving" : undefined}
      pointerEvents={leaving ? "none" : "auto"}
      style={[styles.fill, { opacity, transform: [{ translateX: place }] }]}
    >
      {props.children}
    </Animated.View>
  );
}
// Whether the app has shown a screen.
let started = false;

function OpenedSheet({ sheet }: { sheet: OpenSheet }) {
  const { hide } = useActions();
  const Content = sheets[sheet.name] as ComponentType<object>;
  return <Content {...sheet.params} {...{ close: () => hide(sheet.key) }} />;
}

// The panels keep clear of the sides themselves while they are docked.
function Main({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { left, right } = usePanels();
  return (
    <View
      style={{
        flex: 1,
        paddingLeft: left.shown ? 0 : insets.left,
        paddingRight: right.shown ? 0 : insets.right,
      }}
    >
      {children}
    </View>
  );
}

const headerGap = 4;

function Header() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const panels = usePanels();
  const actions = useActions();
  const page = useSession((s) => s.page);
  const subject = useSession((s) => s.subject);
  const working = useSession((s) => header(s.state, s.page, s.subject).working);
  const away = page !== "chat" || subject !== "main";
  const projects = useSession((s) => panelButton(s.state, away));
  const hint = useHint("projects");
  // What waits elsewhere. A page of its own says it itself.
  const badge =
    page === "chat" && projects.badge
      ? {
          text: projects.badge.text,
          tone: projects.badge.urgent ? ("amber" as const) : ("muted" as const),
        }
      : undefined;
  useWindowTitle(useSession((s) => windowTitle(s.state, s.page, s.subject)));
  const phone = panels.phone;
  const secondary = page !== "chat";
  const large = panels.left.docked;
  const search = fold && large && !panels.left.shown;
  const edge = phone ? 10 : 6;
  // Let the title and the usage share what is left after the menu, the
  // panel buttons and search. The bar of a phone has the panels.
  const { width } = useWindowDimensions();
  const { left, right } = panels;
  const buttons =
    1 +
    Number(!phone && !left.shown) +
    Number(!phone && !right.shown) +
    Number(!!search);
  const room =
    width -
    (left.shown ? left.width : insets.left) -
    (right.shown ? right.width : insets.right) -
    2 * edge -
    buttons * (touch + headerGap) -
    headerGap;
  return (
    <View
      style={[
        styles.header,
        {
          paddingHorizontal: edge,
          paddingTop: insets.top,
          minHeight:
            insets.top + (large ? headerHeight.desktop : headerHeight.compact),
        },
      ]}
    >
      {/* All else is a step from the console. Beside the list of projects
          nothing has gone away. The bar of a phone has both. */}
      {!phone &&
        (away && !panels.left.docked ? (
          <IconButton
            id="back"
            glass
            label={page === "chat" ? projects.label : tr("Back")}
            icon="back"
            badge={badge}
            onPress={actions.back}
          />
        ) : (
          <PanelButton
            side="left"
            id="projects"
            label={projects.label}
            shortcut={hint}
            icon="menu"
            badge={badge}
            onDrawer={() => actions.drawer("left")}
          />
        ))}
      <View style={[styles.names, panels.left.shown && styles.aside]}>
        <ConversationName page={page} subject={subject} />
      </View>
      {page === "chat" && subject === "main" && <UsageStrip room={room} />}
      {/* The panel has it while it is a drawer, and always in the app. */}
      {search && <SearchButton compact />}
      {page === "inbox" && !panels.right.shown && (
        <IconButton
          glass
          id="header-history"
          label={tr("Activity history")}
          icon="history"
          onPress={() => actions.show("History")}
        />
      )}
      <MenuPlace>
        <IconButton
          glass
          id="more"
          label={tr("Actions")}
          icon="more"
          onPress={() => actions.show("Actions")}
        />
      </MenuPlace>
      {secondary && large && (
        <IconButton
          glass
          id="close-page"
          icon="close"
          label={tr("Back")}
          onPress={actions.back}
        />
      )}
      {!phone && (!secondary || panels.right.docked) && (
        <PanelButton
          side="right"
          id="activity"
          label={
            working
              ? tr("Show activity") + " · " + tr("Running")
              : tr("Show activity")
          }
          icon="pulse"
          mark={working ? "green" : undefined}
          onDrawer={() => actions.drawer("right")}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
const useStyles = themed(() => ({
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: headerGap,
  },
  names: { flex: 1, minWidth: 0, alignItems: "flex-start" },
  aside: { paddingLeft: 1 },
}));
