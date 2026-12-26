import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Animated,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { header, panelButton } from "../../../client/navigation.js";
import { tr } from "../../../client/text.js";
import { useActions, useSession } from "../session";
import {
  ButtonBadge,
  Dot,
  GlassPane,
  GlassTabs,
  Icon,
  Presence,
  Press,
  radius,
  store,
  tabKeys,
  tabStop,
  Text,
  themed,
  useDock,
  useKeyboard,
} from "../ui";
import type { IconId } from "../ui/Icon";
import { travel } from "../ui/motion";
import { display } from "../ui/platform";

/** What the composer of a phone leaves to the bar while it is out of sight. */
type Desk = {
  /** It is there to write, and the bar makes room. */
  open: boolean;
  draft: boolean;
};
const desk = store<(Desk & { write: () => void }) | undefined>(undefined);

/** Lend the composer to the bar. Without `now` it is not the bar's. */
export function useDesk(now: Desk | undefined, write: () => void) {
  const latest = useRef(write);
  latest.current = write;
  useLayoutEffect(() => {
    if (!now) return;
    const own = { ...now, write: () => latest.current() };
    desk.set(own);
    return () => {
      if (desk.get() === own) desk.set(undefined);
    };
  }, [!now, now?.open, now?.draft]);
}

/** How far up the bar covers the end of a conversation. */
export function useCoverage(docked: boolean) {
  const { top } = useDock();
  const read = () => docked && !desk.get()?.open;
  return useSyncExternalStore(desk.subscribe, read, read) ? top : 0;
}

const side = 20;
const gap = 12;
/** The largest text for which each name still fits on a narrow phone. */
const largest = 1.45;

/**
 * The bar of a phone, above every view and always at the same place: Projects,
 * Console and Activity, and beside them what there is to do. On a page it folds
 * into the way back. It makes room for a keyboard and for the composer.
 */
export function PhoneDock() {
  const styles = useStyles();
  const { back, open, place, show, tab: choose } = useActions();
  const { below, height, top } = useDock();
  const { left, right } = useSafeAreaInsets();
  const { width: window } = useWindowDimensions();
  const keyboard = useKeyboard();
  const writer = useSyncExternalStore(desk.subscribe, desk.get, desk.get);
  const page = useSession((s) => s.page !== "chat");
  const tab = useSession((s) => s.tab);
  const working = useSession(
    ({ state, subject }) => header(state, "chat", subject).working,
  );
  const projects = useSession((s) => panelButton(s.state));

  const away = keyboard || (!page && !tab && !!writer?.open);
  // It comes back from below. Whatever took its place is there at once.
  const sunk = useRef(new Animated.Value(0)).current;
  const was = useRef(away);
  useLayoutEffect(() => {
    if (was.current && !away) {
      sunk.setValue(top);
      travel(sunk, 0);
    }
    was.current = away;
  }, [away]);

  // 0 for the tabs and 1 for the way back.
  const fold = useRef(new Animated.Value(page ? 1 : 0)).current;
  const [folds, setFolds] = useState({ page, moving: false });
  if (folds.page !== page) setFolds({ page, moving: true });
  useLayoutEffect(() => {
    if (folds.moving)
      travel(fold, page ? 1 : 0, () => setFolds({ page, moving: false }));
  }, [page]);
  const between = (from: number, to: number, range = [0, 1]) =>
    fold.interpolate({
      inputRange: range,
      outputRange: [from, to],
      extrapolate: "clamp",
    });
  const bar = window - left - right - 2 * side - gap - height;
  const drop: ViewStyle = { width: height, height, borderRadius: height / 2 };
  // The glass itself never turns pale. It would lose what is behind it.
  const pale = { opacity: between(1, 0, [0, 0.5]) };

  const views = [
    {
      id: "projects",
      icon: "panels",
      name: tr("Projects"),
      label: projects.label,
      to: "left",
    },
    { id: "to-console", icon: "chat", name: tr("Console") },
    {
      id: "activity",
      icon: "pulse",
      name: tr("Activity"),
      label: tr("Show activity") + (working ? " · " + tr("Running") : ""),
      to: "right",
    },
  ] as const;
  const selected = tab === "left" ? 0 : tab === "right" ? 2 : 1;
  const select = useCallback(
    (index: number) => {
      const to = (["left", undefined, "right"] as const)[index];
      // The console itself, not a project that has its place.
      if (!to && place().subject !== "main") open("main");
      else choose(to);
    },
    [choose, open, place],
  );
  const actions = [
    {
      id: "new-project",
      icon: "add",
      name: tr("New"),
      label: tr("New project"),
      onPress: () => show("NewProject"),
    },
    {
      id: "write",
      icon: "new",
      name: writer?.draft ? tr("Draft") : tr("Write"),
      label: writer?.draft ? tr("Continue draft") : tr("Write a message"),
      // A browser opens its keyboard only within the press.
      onPress: () => writer?.write(),
    },
    {
      id: "activity-history",
      icon: "history",
      name: tr("History"),
      label: tr("Activity history"),
      onPress: () => show("History"),
    },
  ] as const;

  return (
    <Animated.View
      testID="dock"
      pointerEvents="box-none"
      style={[
        styles.dock,
        { left: left + side, right: right + side, bottom: below, height },
        { transform: [{ translateY: sunk }] },
        away && styles.away,
      ]}
    >
      {(!page || folds.moving) && (
        <View
          pointerEvents={page ? "none" : "box-none"}
          aria-hidden={page}
          style={styles.row}
        >
          <Animated.View
            style={[
              styles.bar,
              { transform: [{ scaleX: between(1, height / bar) }] },
            ]}
          >
            <View {...tabKeys} accessibilityRole="tablist" style={styles.fill}>
              <GlassTabs
                selected={selected}
                onSelect={select}
                style={{ height }}
              >
                {views.map(({ id, icon, name, ...view }, index) => (
                  <Press
                    key={id}
                    id={id}
                    accessibilityRole="tab"
                    accessibilityLabel={"label" in view ? view.label : name}
                    aria-selected={index === selected}
                    {...tabStop(index === selected)}
                    style={styles.tab}
                  >
                    <Animated.View style={[styles.face, pale]}>
                      <View>
                        <Icon name={icon} size={24} />
                        {index === 2 && working && (
                          <View style={styles.dot}>
                            <Dot tone="live" />
                          </View>
                        )}
                        {index === 0 &&
                          index !== selected &&
                          projects.badge && (
                            <ButtonBadge
                              id={id}
                              text={projects.badge.text}
                              tone={projects.badge.urgent ? "amber" : "muted"}
                              style={styles.badge}
                            />
                          )}
                      </View>
                      <Name>{name}</Name>
                    </Animated.View>
                  </Press>
                ))}
              </GlassTabs>
            </View>
          </Animated.View>
          <Animated.View
            style={{
              transform: [
                { translateX: between(0, height - bar - gap - height) },
                { scale: between(1, 0.6) },
              ],
            }}
          >
            <GlassPane kind="button" style={drop}>
              {actions.map(({ id, icon, name, label, onPress }, index) => (
                <Presence
                  key={id}
                  shown={index === selected}
                  from={0}
                  style={StyleSheet.absoluteFill}
                >
                  <Press
                    id={id}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    onPress={onPress}
                    style={styles.action}
                  >
                    <Animated.View style={[styles.face, pale]}>
                      <Icon name={icon} size={24} />
                      <Name>{name}</Name>
                    </Animated.View>
                  </Press>
                </Presence>
              ))}
            </GlassPane>
          </Animated.View>
        </View>
      )}
      {(page || folds.moving) && (
        <View
          pointerEvents={page ? "auto" : "none"}
          aria-hidden={!page}
          style={styles.back}
        >
          <GlassPane kind="button" style={drop}>
            <Press
              id="back"
              tip={tr("Back")}
              accessibilityRole="button"
              accessibilityLabel={tr("Back")}
              onPress={back}
              style={styles.action}
            >
              <Animated.View style={{ opacity: between(0, 1, [0.5, 1]) }}>
                <Icon name="back" size={24} />
              </Animated.View>
            </Press>
          </GlassPane>
        </View>
      )}
    </Animated.View>
  );
}

const Name = ({ children }: { children: string }) => (
  <Text
    kind="small"
    tone="ink"
    numberOfLines={1}
    maxFontSizeMultiplier={largest}
    style={name}
  >
    {children}
  </Text>
);
const name = [
  display,
  { fontSize: 12, lineHeight: 15, fontWeight: "600" as const },
];

const useStyles = themed(() => ({
  fill: { flex: 1 },
  dock: { position: "absolute" },
  away: { display: "none" },
  row: { flex: 1, flexDirection: "row", gap },
  bar: { flex: 1, minWidth: 0, transformOrigin: "left" },
  tab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
  },
  face: { alignItems: "center", gap: 1 },
  dot: { position: "absolute", top: 0, right: -7 },
  badge: { top: -7, left: 21, right: "auto" },
  action: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
  },
  back: { position: "absolute", left: 0, top: 0 },
}));
