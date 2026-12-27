import { useEffect } from "react";
import { type GestureResponderEvent, type ViewProps } from "react-native";
import { home } from "../../../client/grouping.js";
import {
  conversationMenu,
  left,
  unread,
  type Anchor,
} from "../../../client/menu.js";
import { active, folder } from "../../../client/model.js";
import { stop } from "../../../client/run.js";
import { tr } from "../../../client/text.js";
import { read } from "../../../client/transcript.js";
import { useActions, useSession } from "../session";
import { Icon, Press, Sheet, themed, usePanels } from "../ui";
import { bounds, holds, lifted, summons, useNear } from "../ui/platform";
import { MenuGroups } from "./MenuGroups";
import { useDelegation } from "./useDelegation";

/**
 * What can be done with a conversation where its row stands. Every entry is
 * about the conversation as it is at the press, whatever the row has become.
 */
export function ConversationMenu(props: {
  subject: string;
  entry?: string;
  at?: Anchor;
  close: () => void;
}) {
  const { subject, close } = props;
  const { archive, peek, perform, show, state, submit, toast } = useActions();
  const { docked } = usePanels().left;
  const { look, toggle } = useDelegation(subject);
  const view = useSession(({ state, online }) =>
    state.subjects.some((s) => s.id === subject)
      ? conversationMenu(state, subject, look(state, online))
      : undefined,
  );
  useEffect(() => {
    if (view) return;
    toast(left(state(), subject));
    close();
  }, [!view]);
  if (!view) return null;

  /** One after the other. The first refusal says why, and the rest waits. */
  async function markRead() {
    for (const { id } of unread(state(), subject)) {
      const { path, body } = read(id);
      if (!(await submit(path, body))) return;
    }
  }
  function end() {
    // It can have ended since the menu was drawn.
    const action = stop(state(), active(state(), subject));
    if (!action) return;
    const { confirm, danger, label, request } = action;
    void perform({ ...request, confirm }, label, danger);
  }
  const open: Record<string, () => void> = {
    open: () => peek(subject, props.entry),
    rename: () => show("Rename", { subject }),
    configure: () => show("ConversationSettings", { subject }),
    new: () => {
      const now = state().subjects.find((s) => s.id === subject);
      if (now) show("NewProject", { place: home(now) });
    },
    read: () => void markRead(),
    stop: end,
    archive: () => void archive(subject),
    delete: () => show("DeleteConversation", { subject }),
  };
  const { directory, groups, title } = view;
  const [first, ...others] = groups;
  return (
    <Sheet menu at={props.at} title={title} onClose={close}>
      <MenuGroups
        // A sheet has the title in its heading.
        groups={
          docked
            ? [
                { ...first, title, detail: folder(directory), hint: directory },
                ...others,
              ]
            : groups
        }
        onChoose={({ key }) => {
          // It answers where it is, also when it could not change.
          if (key === "delegation") return void toggle();
          // What opens comes first, so that the list in a drawer stays below.
          open[key]?.();
          close();
        }}
      />
    </Sheet>
  );
}

/** The room that a row leaves for its button, beside its last mark or time. */
export const MORE = 28;

/**
 * The ways to the menu of a conversation from a row: a long press, the right
 * button, the menu key and a button that shows while a mouse or the focus of a
 * key is on the row. Spread `around` on the View around the row, give `ways` to
 * what is pressed, and draw `more` in that View where the row leaves room for
 * it while it is `near`. The console has no menu. An archived conversation has
 * no button, because a press on its row already shows what can be done with it.
 */
export function useConversationMenu(
  /** The ID of the row, which its button gets with a prefix. */
  row: string,
  title: string,
  place: { id: string; entry?: string },
  archived = false,
) {
  const styles = useStyles();
  const { over } = useActions();
  const [near, nearby] = useNear();
  const { id: subject, entry } = place;
  if (subject === "main")
    return {
      near: false,
      around: undefined,
      ways: undefined,
      more: () => null,
    };
  const open = (at?: Anchor) => over({ subject, entry, at });
  const label = tr("Actions") + " · " + title;
  return {
    near: near && !archived,
    around: { ...nearby, ...summons(open) } as ViewProps,
    ways: holds
      ? {
          onLongPress({
            nativeEvent: { pageX, pageY },
          }: GestureResponderEvent) {
            lifted();
            open({ x: pageX, y: pageY });
          },
          accessibilityActions: [{ name: "menu", label: tr("Actions") }],
          onAccessibilityAction: () => open(),
        }
      : undefined,
    /** In the middle of that View without a `top`. */
    more: (right: number, top?: number) =>
      near &&
      !archived && (
        <Press
          id={"more-" + row}
          tip={label}
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={(event) => open(bounds(event))}
          style={[
            styles.more,
            top === undefined ? styles.middle : { top },
            { right },
          ]}
        >
          <Icon name="more" size={18} tone="mid" />
        </Press>
      ),
  };
}

const useStyles = themed(() => ({
  more: {
    position: "absolute",
    width: MORE,
    height: MORE,
    borderRadius: MORE / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  middle: { top: 0, bottom: 0, marginVertical: "auto" },
}));
