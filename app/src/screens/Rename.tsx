import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { problem } from "../../../client/commands.js";
import { left } from "../../../client/menu.js";
import { LONGEST, rename, renaming } from "../../../client/rename.js";
import { tr } from "../../../client/text.js";
import { useActions, useSession } from "../session";
import { Button, Field, Sheet } from "../ui";

/** Another name for a conversation, or an automatic one again. */
export function Rename(props: { subject: string; close: () => void }) {
  const { subject, close } = props;
  const { settle, state, toast } = useActions();
  const [typed, setTyped] = useState<string>();
  const [note, setNote] = useState<string>();
  const [busy, setBusy] = useState<"name" | "automatic">();
  const online = useSession((s) => s.online);
  const form = useSession(({ state }) => renaming(state, subject, typed));
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  useEffect(() => {
    if (form) return;
    if (!state().subjects.some((s) => s.id === subject))
      toast(left(state(), subject));
    close();
  }, [!form]);
  if (!form) return null;
  const { title, automatic, missing } = form;

  async function save(name?: string) {
    if (busy) return;
    if (name !== undefined && missing) return setNote(missing);
    if (!online) return setNote(tr("Offline. Nothing was changed."));
    const { request, done } = rename(subject, name);
    setNote(undefined);
    setBusy(name === undefined ? "automatic" : "name");
    const outcome = await settle(request.path, request.body);
    const failed = problem(outcome);
    if (outcome.result) toast(done);
    else if (failed && !open.current) toast(failed);
    if (!open.current) return;
    if (outcome.result) return close();
    setNote(failed);
    setBusy(undefined);
  }
  return (
    <Sheet
      title={tr("Rename")}
      onClose={close}
      footer={
        <>
          {automatic && (
            <Button
              id="rename-automatic"
              kind="quiet"
              label={tr("Use an automatic name")}
              busy={busy === "automatic"}
              disabled={!!busy}
              onPress={() => void save()}
            />
          )}
          <Button
            id="rename-save"
            kind="primary"
            label={tr("Save")}
            busy={busy === "name"}
            disabled={!!busy}
            onPress={() => void save(title)}
          />
        </>
      }
    >
      <View>
        <Field
          id="rename-title"
          label={tr("Title")}
          autoFocus
          selectTextOnFocus
          maxLength={LONGEST}
          returnKeyType="done"
          blurOnSubmit={false}
          busy={!!busy}
          error={note}
          value={title}
          onChangeText={(text) => {
            setTyped(text);
            setNote(undefined);
          }}
          onSubmitEditing={() => void save(title)}
        />
      </View>
    </Sheet>
  );
}
