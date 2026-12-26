// The glass of the phone's bar above a list that scrolls below it.
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { currentRow, Icon, Press, Text, themed, useBottom } from "./ui";
import { GlassPane, GlassSource, GlassTabs } from "./ui/Glass.web";

const tabs = [
  { id: "projects", icon: "panels", label: "Projects" },
  { id: "console", icon: "chat", label: "Console" },
  { id: "activity", icon: "pulse", label: "Activity" },
];

export function Bar() {
  const styles = useStyles();
  const [selected, setSelected] = useState(0);
  const [picks, setPicks] = useState<number[]>([]);
  const bottom = useBottom();
  return (
    <View style={styles.fill}>
      <GlassSource style={styles.fill}>
        <ScrollView testID="bar-list" contentContainerStyle={styles.list}>
          {Array.from({ length: 40 }, (_, i) => (
            <View
              key={i}
              style={[styles.row, i % 2 > 0 && hues(styles)[i % 3]]}
            >
              <Text kind="reading" tone={i % 2 ? "white" : "ink"}>
                {i % 2
                  ? `Tile ${i}`
                  : `${i}. The lines of a text pass below the glass and bend at its rim.`}
              </Text>
            </View>
          ))}
        </ScrollView>
      </GlassSource>
      <View style={[styles.foot, { bottom: bottom + 20 }]}>
        <GlassTabs
          selected={selected}
          onSelect={(index) => {
            setSelected(index);
            setPicks((all) => [...all, index]);
          }}
          style={styles.tabs}
        >
          {tabs.map(({ id, icon, label }, index) => (
            <Press
              key={id}
              id={"bar-" + id}
              accessibilityRole="button"
              accessibilityLabel={label}
              {...currentRow(index === selected)}
              style={styles.tab}
            >
              <Face icon={icon} label={label} />
            </Press>
          ))}
        </GlassTabs>
        <GlassPane id="bar-action" kind="button" style={styles.action}>
          <Press
            accessibilityRole="button"
            accessibilityLabel="New"
            onPress={() => setPicks([])}
            style={styles.tab}
          >
            {() => <Face icon="add" label="New" />}
          </Press>
        </GlassPane>
      </View>
      <Text testID="bar-picks" kind="small" style={styles.picks}>
        {picks.join()}
      </Text>
    </View>
  );
}

function Face({ icon, label }: { icon: string; label: string }) {
  const styles = useStyles();
  return (
    <>
      <Icon name={icon} size={22} />
      <Text tone="ink" lines={1} style={styles.label}>
        {label}
      </Text>
    </>
  );
}

const hues = (styles: ReturnType<typeof useStyles>) => [
  styles.green,
  styles.violet,
  styles.orange,
];
const useStyles = themed((c) => ({
  fill: { flex: 1 },
  list: { padding: 18, paddingBottom: 120, gap: 12 },
  row: { padding: 18, borderRadius: 26, backgroundColor: c.paper },
  green: { backgroundColor: c.primary },
  violet: { backgroundColor: c.violet },
  orange: { backgroundColor: c.orange },
  foot: {
    position: "absolute",
    left: 18,
    right: 18,
    flexDirection: "row",
    gap: 12,
  },
  tabs: { flex: 1, minHeight: 64 },
  tab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 32,
    paddingVertical: 8,
    gap: 1,
  },
  action: { width: 64 },
  label: { fontSize: 12, lineHeight: 16, fontWeight: "600" },
  picks: { position: "absolute", top: 0, right: 18 },
}));
