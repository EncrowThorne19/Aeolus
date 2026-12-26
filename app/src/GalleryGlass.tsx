// The bar of a phone above a list that scrolls, with every way to select.
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  GlassPane,
  GlassSource,
  GlassTabs,
  Icon,
  Press,
  Text,
  themed,
} from "./ui";

const tabs = [
  { id: "projects", icon: "panels", label: "Projects" },
  { id: "console", icon: "chat", label: "Console" },
  { id: "activity", icon: "pulse", label: "Activity" },
];

export function GlassDemo() {
  const styles = useStyles();
  const [selected, setSelected] = useState(1);
  const [picks, setPicks] = useState(0);
  const [presses, setPresses] = useState(0);
  return (
    <View style={styles.fill}>
      <GlassSource style={styles.fill}>
        <ScrollView testID="glass-list" contentContainerStyle={styles.list}>
          {Array.from({ length: 60 }, (_, i) => (
            <View key={i} style={[styles.row, i % 5 === 0 && styles.marked]}>
              <Text tone={i % 5 ? "ink" : "onPrimary"}>
                {i}. A line of text that passes under the glass. 玻璃下的文字
              </Text>
            </View>
          ))}
        </ScrollView>
      </GlassSource>
      <View style={styles.foot} pointerEvents="box-none">
        <Text testID="glass-count" kind="small">
          {`tab ${selected} picks ${picks} action ${presses}`}
        </Text>
        <View style={styles.bar}>
          <GlassTabs
            selected={selected}
            onSelect={(index) => {
              setSelected(index);
              setPicks((n) => n + 1);
            }}
            style={styles.tabs}
          >
            {tabs.map(({ id, icon, label }, index) => (
              <Press
                key={id}
                id={"glass-" + id}
                accessibilityRole="tab"
                accessibilityLabel={label}
                aria-selected={index === selected}
                style={styles.tab}
              >
                <Icon name={icon} size={21} tone="ink" />
                <Text kind="small" tone="ink">
                  {label}
                </Text>
              </Press>
            ))}
          </GlassTabs>
          <GlassPane kind="button" style={styles.action}>
            <Press
              id="glass-action"
              accessibilityRole="button"
              accessibilityLabel="New"
              onPress={() => setPresses((n) => n + 1)}
              style={styles.tab}
            >
              {() => <Icon name="add" size={22} />}
            </Press>
          </GlassPane>
        </View>
      </View>
    </View>
  );
}

const useStyles = themed((c) => ({
  fill: { flex: 1 },
  list: { padding: 12, gap: 8, paddingBottom: 140 },
  row: { padding: 12, borderRadius: 14, backgroundColor: c.paper },
  marked: { backgroundColor: c.primary },
  foot: { position: "absolute", left: 18, right: 18, bottom: 30, gap: 14 },
  bar: { flexDirection: "row", gap: 12 },
  tabs: { flex: 1, height: 66 },
  tab: {
    flex: 1,
    borderRadius: 33,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  action: { width: 66, height: 66 },
}));
