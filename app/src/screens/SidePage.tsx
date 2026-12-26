import type { ReactNode } from "react";
import { View } from "react-native";
import { tr } from "../../../client/text.js";
import { useSession } from "../session";
import { Dot, Page, Text, themed, useDock, usePanels } from "../ui";

/** A page beside the conversation. On a phone the way back in the bar floats
 * above its end, so the last row can scroll clear of it. */
export function SidePage(props: {
  id: string;
  width?: number;
  children: ReactNode;
}) {
  const { phone } = usePanels();
  const { room } = useDock();
  return <Page {...props} room={phone ? room : undefined} />;
}

/** The connection below the activity of a wide window. */
export function WorkspaceStatus() {
  const styles = useStyles();
  const online = useSession((s) => s.online);
  const host = useSession((s) => s.connection?.host);
  return (
    <View style={styles.connection}>
      <Dot tone={online ? "green" : "red"} />
      <Text
        testID="status"
        kind="small"
        tone={online ? "mid" : "red"}
        accessibilityLiveRegion="polite"
        lines={1}
      >
        {online ? tr("Connected") : tr("Offline")}
      </Text>
      {!!host && (
        <Text kind="small" style={styles.host} lines={1}>
          {host}
        </Text>
      )}
    </View>
  );
}

const useStyles = themed(() => ({
  connection: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  host: { flexShrink: 1, minWidth: 0, fontSize: 11.5 },
}));
