import { menu } from "../../../client/navigation.js";
import { tr } from "../../../client/text.js";
import { inFull, useActions, useSession } from "../session";
import { Sheet } from "../ui";
import { MenuGroups } from "./MenuGroups";

/** The menu behind the header's last button. */
export function Actions({ close }: { close: () => void }) {
  const { archive, fold, go, perform, show } = useActions();
  const subject = useSession((s) => s.subject);
  const project = useSession(inFull);
  const groups = useSession((s) => menu(s.state, s.page, s.subject));
  const open: Record<string, () => void> = {
    new: () => show("NewProject"),
    search: () => show("Search"),
    inbox: () => go("inbox"),
    history: () => show("History", { subject: project }),
    configure: () => show("ConversationSettings", { subject }),
    archive: () => void archive(subject),
    delete: () => show("DeleteConversation", { subject }),
    settings: () => go("settings"),
    fold: () => fold(true),
    unfold: () => fold(false),
  };
  return (
    <Sheet menu title={tr("Actions")} onClose={close}>
      <MenuGroups
        groups={groups}
        onChoose={({ key, label, request }) => {
          close();
          if (request) void perform(request, label);
          else open[key]?.();
        }}
      />
    </Sheet>
  );
}
