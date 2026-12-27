import type { ReactNode } from "react";
import { View, type PressableProps } from "react-native";
import { Icon, type IconId } from "./Icon";
import { currentRow, line, link } from "./platform";
import { Press } from "./Press";
import { radius, touch } from "./sizes";
import { Text } from "./Text";
import { themed, type Tone } from "./theme";

/**
 * One line of a list or a menu. `leading` and `trailing` take any small
 * component, `icon` is the usual leading one. It is text without `onPress` or
 * the address `href`, which opens in the system browser.
 */
export function Row(props: {
  id?: string;
  /** A Span emphasizes a part of it or of the detail. */
  title: ReactNode;
  detail?: ReactNode;
  /** Lines of the detail, 1 by default. */
  lines?: number;
  detailTone?: Tone;
  icon?: IconId;
  leading?: ReactNode;
  trailing?: ReactNode;
  /** At the end of the first line, and of the line of the detail. */
  end?: ReactNode;
  detailEnd?: ReactNode;
  tone?: Tone;
  selected?: boolean;
  /** Where a mouse can hit a lower line, in a docked panel or a menu. */
  low?: boolean;
  /** Keep compact project names on one line and expose the complete tip. */
  oneLine?: boolean;
  disabled?: boolean;
  /** Announced instead of the title and the detail. */
  label?: string;
  onPress?: () => void;
  /** Its other ways, such as a long press. */
  ways?: Pick<
    PressableProps,
    "onLongPress" | "accessibilityActions" | "onAccessibilityAction"
  >;
  href?: string;
}) {
  const styles = useStyles();
  const { tone, detail, selected, end, detailEnd } = props;
  const title = (
    <Text
      kind="label"
      tone={tone}
      lines={detail === undefined && !props.oneLine ? 2 : 1}
      style={[!selected && styles.plain, !!end && styles.grow]}
    >
      {props.title}
    </Text>
  );
  const below = !!detail && (
    <Text
      kind="small"
      tone={props.detailTone}
      lines={props.lines ?? 1}
      style={!!detailEnd && styles.grow}
    >
      {detail}
    </Text>
  );
  const content = (
    <>
      {props.leading ??
        (props.icon && <Icon name={props.icon} tone={tone ?? "mid"} />)}
      <View style={styles.text}>
        {end ? (
          <View style={styles.line}>
            {title}
            {end}
          </View>
        ) : (
          title
        )}
        {detailEnd ? (
          <View style={styles.line}>
            {below || <View style={styles.grow} />}
            {detailEnd}
          </View>
        ) : (
          below
        )}
      </View>
      {props.trailing}
    </>
  );
  if (!props.onPress && !props.href)
    return (
      <View testID={props.id} style={styles.row}>
        {content}
      </View>
    );
  return (
    <Press
      id={props.id}
      tip={props.label}
      accessibilityRole="button"
      accessibilityLabel={props.label}
      {...currentRow(selected)}
      aria-disabled={props.disabled}
      disabled={props.disabled}
      onPress={props.onPress}
      {...props.ways}
      {...(props.href && link(props.href))}
      fill={selected ? "selected" : "none"}
      style={[
        styles.row,
        props.low && styles.low,
        selected && styles.active,
        props.disabled && styles.disabled,
      ]}
    >
      {content}
    </Press>
  );
}

/** Rows below each other. Their text lines up with the text around them. */
export function Rows({ children }: { children: ReactNode }) {
  return <View style={{ marginHorizontal: -11 }}>{children}</View>;
}

/** A name on the left and its value on the right. A string value is muted. */
export function Fact(props: { label: string; children: ReactNode }) {
  const styles = useStyles();
  const { children } = props;
  return (
    <View style={styles.fact}>
      <Text>{props.label}</Text>
      <View style={styles.value}>
        {typeof children === "string" || typeof children === "number" ? (
          <Text kind="small" selectable style={styles.right}>
            {children}
          </Text>
        ) : (
          children
        )}
      </View>
    </View>
  );
}

const useStyles = themed((c) => ({
  row: {
    minHeight: touch,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.control,
  },
  low: { minHeight: Math.max(44, line), paddingVertical: 6 },
  text: { flex: 1, minWidth: 0 },
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  grow: { flex: 1 },
  plain: { fontWeight: "400" },
  active: { backgroundColor: c.selected, boxShadow: "0 3px 10px " + c.lift },
  disabled: { opacity: 0.45 },
  fact: {
    minHeight: 30,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 18,
  },
  value: {
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 6,
  },
  right: { flexShrink: 1, textAlign: "right" },
}));
