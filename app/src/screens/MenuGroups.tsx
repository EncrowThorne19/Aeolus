import { View } from "react-native";
import type { MenuGroup, MenuRow } from "../../../client/navigation.js";
import { Icon, Row, Rows, Text, themed, usePanels, useTip } from "../ui";

/** The rows of a menu. A press reports the one that was chosen. */
export function MenuGroups(props: {
  groups: MenuGroup[];
  onChoose: (row: MenuRow) => void;
}) {
  const styles = useStyles();
  const { docked } = usePanels().left;
  return props.groups.map((group, i) => (
    <View key={group.key} style={i > 0 && styles.next}>
      {!!group.title && <Heading group={group} />}
      <Rows>
        {group.rows.map((row, index) => (
          <View key={row.key} style={!docked && index > 0 && styles.line}>
            <Row
              trailing={
                row.value ? (
                  <Text kind="small">{row.value}</Text>
                ) : (
                  !docked && <Icon name="right" size={15} tone="muted" />
                )
              }
              id={"action-" + row.key}
              icon={row.icon}
              title={row.label}
              detail={row.detail}
              detailTone="red"
              lines={3}
              tone={row.danger ? "red" : undefined}
              low={docked}
              disabled={row.disabled}
              onPress={() => props.onChoose(row)}
            />
          </View>
        ))}
      </Rows>
    </View>
  ));
}

/** What the rows below are about. */
function Heading({ group }: { group: MenuGroup }) {
  const styles = useStyles();
  return (
    <View {...useTip(group.hint)} style={styles.heading}>
      <Text kind="label" lines={1} accessibilityRole="header">
        {group.title}
      </Text>
      <Text kind="small" lines={1} accessibilityLabel={group.hint}>
        {group.detail}
      </Text>
    </View>
  );
}

const useStyles = themed((c) => ({
  line: { borderTopColor: c.line, borderTopWidth: 1 },
  heading: { paddingTop: 5, paddingBottom: 6 },
  next: { paddingTop: 6, borderTopWidth: 1, borderTopColor: c.line },
}));
