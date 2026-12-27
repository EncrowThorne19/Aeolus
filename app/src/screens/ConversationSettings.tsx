import { useEffect, type ReactNode } from "react";
import { View } from "react-native";
import { archivable } from "../../../client/archive.js";
import { deletable } from "../../../client/deletion.js";
import { renamable } from "../../../client/rename.js";
import {
  configurable,
  facts,
  header,
  rotation,
} from "../../../client/navigation.js";
import { tr } from "../../../client/text.js";
import { useActions, useSession } from "../session";
import {
  AgentMark,
  Button,
  Dot,
  Icon,
  IconButton,
  Sheet,
  Switch,
  Text,
  themed,
} from "../ui";
import { useFirst } from "./ConversationDevice";
import { useDelegation } from "./useDelegation";

/** What a conversation runs with and has done, what it may do, and its end. */
export function ConversationSettings(props: {
  subject: string;
  close: () => void;
}) {
  const { subject, close } = props;
  const styles = useStyles();
  const { archive, perform, show } = useActions();
  const { look, toggle } = useDelegation(subject);
  const view = useSession(({ state, online }) => {
    if (!configurable(state, subject)) return;
    return {
      ...facts(state, subject),
      working: header(state, "chat", subject).working,
      delegation: look(state, online),
      archivable: archivable(state, subject),
      deletable: deletable(state, subject),
      renamable: renamable(state, subject),
    };
  });
  useEffect(() => {
    if (!view) close();
  }, [!view]);
  if (!view) return null;
  const { on, enabled, label, effect, note } = view.delegation;
  const rotate = tr("Rotate session");

  return (
    <Sheet title={tr("Conversation settings")} onClose={close}>
      <View style={styles.intro}>
        <View style={styles.name}>
          <Text kind="heading" selectable>
            {view.title}
          </Text>
          {view.rows
            .filter((row) => row.key === "directory")
            .map((row) => (
              <Text kind="small" key={row.key} selectable>
                {row.label} · {row.text}
              </Text>
            ))}
        </View>
        {view.working && (
          <View style={styles.working}>
            <Dot tone="live" />
            <Text kind="small" tone="green">
              {tr("Running")}
            </Text>
          </View>
        )}
        {view.renamable && (
          <View style={styles.rename}>
            <IconButton
              id="rename"
              icon="pen"
              label={tr("Rename")}
              onPress={() => show("Rename", { subject })}
            />
          </View>
        )}
      </View>
      <View style={styles.facts}>
        {view.rows
          .filter((row) => row.key !== "directory")
          .map((row, i) => (
            <View key={row.key} style={[styles.fact, i > 0 && styles.divider]}>
              {row.key === "architect" ? (
                <AgentMark agent={row.actor} />
              ) : (
                <Icon
                  name={row.key === "model" ? "layers" : "brain"}
                  tone="mid"
                />
              )}
              <Text>{row.label}</Text>
              <Text tone="mid" style={styles.value} selectable>
                {row.text}
              </Text>
            </View>
          ))}
      </View>
      <First>
        <Switch
          id="delegation"
          label={tr("Delegation")}
          detail={tr(label)}
          value={on}
          disabled={!enabled}
          onChange={() => void toggle()}
        />
      </First>
      <Text kind="small">{tr(effect)}</Text>
      {!!note && (
        <Text kind="small" tone="red" accessibilityRole="alert">
          {tr(note)}
        </Text>
      )}
      <View style={styles.end}>
        <Button
          id="history"
          icon="history"
          label={tr("Activity history")}
          onPress={() => show("History", { subject })}
        />
        <Button
          id="rotate"
          icon="rotate"
          label={rotate}
          onPress={() => void perform(rotation(subject), rotate)}
        />
        {view.archivable && (
          <Button
            id="archive"
            icon="archive"
            label={tr("Archive conversation")}
            onPress={() => {
              close();
              void archive(subject);
            }}
          />
        )}
        {view.deletable && (
          <Button
            id="delete"
            kind="danger"
            icon="trash"
            label={tr("Delete conversation")}
            onPress={() => show("DeleteConversation", { subject })}
          />
        )}
      </View>
    </Sheet>
  );
}

// The sheet draws its content by itself, so only a part of it can tell when
// it is there.
const First = ({ children }: { children: ReactNode }) => (
  <View {...useFirst()}>{children}</View>
);

const useStyles = themed((c) => ({
  intro: { flexDirection: "row", alignItems: "center", gap: 10 },
  name: { flex: 1, minWidth: 0 },
  working: {
    backgroundColor: c.positive,
    borderRadius: 18,
    paddingHorizontal: 9,
    paddingVertical: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  // Its icon is below the one that closes the sheet.
  rename: { marginRight: -12 },
  facts: { backgroundColor: c.raised, paddingHorizontal: 16, borderRadius: 20 },
  fact: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 9,
  },
  divider: { borderTopWidth: 1, borderTopColor: c.line },
  value: { flex: 1, minWidth: 0, textAlign: "right" },
  end: {
    gap: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: c.line,
  },
}));
