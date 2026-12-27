import { useEffect, useRef, useState } from "react";
import {
  Keyboard,
  View,
  type TextInputInstance,
  type ViewInstance,
} from "react-native";
import { home } from "../../../client/grouping.js";
import {
  createProject,
  OTHER,
  places,
  projectForm,
  projectValues,
  refusedProject,
  type Values,
} from "../../../client/project.js";
import { tr } from "../../../client/text.js";
import { useActions, useSession } from "../session";
import {
  AgentMark,
  Button,
  Field,
  Segments,
  Sheet,
  Text,
  themed,
  usePanels,
} from "../ui";
import { focusFirst } from "../ui/platform";
import { ProjectPlace } from "./ProjectPlace";

const kept = "aeolus.project";

/** Start a conversation with its first message. */
export function NewProject(props: {
  /** The project that is chosen already, as home() in grouping.js has it. */
  place?: string;
  close: () => void;
}) {
  const { close } = props;
  const styles = useStyles();
  const { drafts, foldProject, peek, state, submit } = useActions();
  const { docked } = usePanels().left;
  // Nothing moves under a finger because another conversation goes on.
  const [offer] = useState(() => places(state()));
  const form = useSession((s) => projectForm(s.state));
  const stored = (): Partial<Values> | null =>
    JSON.parse(drafts.get(kept) ?? "null");
  const [typed, setTyped] = useState(() =>
    props.place ? { ...stored(), place: props.place } : stored(),
  );
  useEffect(() => drafts.watch(kept, () => setTyped(stored())), [drafts]);
  const [refused, setRefused] = useState<ReturnType<typeof refusedProject>>();
  const [sending, setSending] = useState(false);
  const [pressed, setPressed] = useState(false);
  const choice = useRef<ViewInstance>(null);
  const fields = {
    cwd: useRef<TextInputInstance>(null),
    text: useRef<TextInputInstance>(null),
  };
  useEffect(() => {
    if (refused?.cwd) fields.cwd.current?.focus();
  }, [refused]);
  const values = projectValues(form, offer, typed);
  const made = createProject(values);
  if (form.notice)
    return (
      <Sheet title={form.title} onClose={close}>
        <Text tone="mid">{form.notice}</Text>
      </Sheet>
    );

  // The form outlives a failure, a closed sheet and the process.
  function change(part: Partial<Values>) {
    const next = { ...values, ...part };
    drafts.set(kept, JSON.stringify(next));
    setTyped(next);
    // It was about what the field held before.
    if ("cwd" in part || "place" in part) setRefused(undefined);
  }
  // What is missing, from the first attempt until it is there.
  const missing = pressed ? made.missing : undefined;
  const text = (key: "title" | "text") => ({
    id: "project-" + key,
    value: values[key],
    error: key === "text" ? missing?.text : undefined,
    busy: sending,
    onChangeText: (value: string) => change({ [key]: value }),
  });
  // Only a typed directory has a field that can say what is wrong with it.
  const other = values.place === OTHER;
  const note =
    missing?.place ?? refused?.form ?? (other ? undefined : refused?.cwd);
  async function create() {
    // Android's back action can leave the focus in a field without a keyboard,
    // and then the same field would not open it again.
    Keyboard.dismiss();
    setPressed(true);
    setRefused(undefined);
    if (made.missing) {
      const { place, cwd } = made.missing;
      if (place) return focusFirst(choice.current);
      return fields[cwd ? "cwd" : "text"].current?.focus();
    }
    setSending(true);
    const { path, body } = made.request;
    let reason: typeof refused;
    const receipt = await submit(path, body, (note) => {
      reason = refusedProject(note);
    });
    setSending(false);
    setRefused(reason);
    if (!receipt?.subjectId) return;
    drafts.remove(kept);
    const begun = state().subjects.find((s) => s.id === receipt.subjectId);
    // It would stand out of sight in a folded one.
    if (begun) foldProject(home(begun), false);
    close();
    peek(receipt.subjectId);
  }
  const architect = form.architects.find((a) => a.value === values.architect);
  return (
    <Sheet
      title={form.title}
      onClose={close}
      footer={
        <View style={[styles.footer, docked && styles.line]}>
          {!!note && (
            <Text
              kind="small"
              tone="red"
              accessibilityRole="alert"
              style={docked && styles.note}
            >
              {note}
            </Text>
          )}
          <Button
            wide={!docked}
            id="create"
            icon="up"
            large
            kind="primary"
            label={tr("Create and send")}
            busy={sending}
            onPress={() => void create()}
          />
        </View>
      }
    >
      <ProjectPlace
        places={offer}
        values={values}
        error={missing?.cwd ?? refused?.cwd}
        busy={sending}
        choice={choice}
        field={fields.cwd}
        onChange={change}
      />
      <Field
        {...text("text")}
        ref={fields.text}
        multiline
        minLines={4}
        label={tr("First message")}
      />
      <Field {...text("title")} large label={tr("Title (optional)")} />
      <View style={styles.group}>
        <Text kind="label">{tr("Architect")}</Text>
        {form.architects.length > 0 && (
          <Segments
            id="architect"
            label={tr("Architect")}
            options={form.architects.map(({ value, label }) => ({
              value,
              label,
              disabled: sending,
            }))}
            value={values.architect}
            onChange={(architect) => {
              if (architect !== values.architect)
                change({ architect, level: "" });
            }}
          />
        )}
        {architect && (
          <View style={styles.model}>
            <AgentMark agent={architect.value} size={15} />
            <Text testID="architect-model" kind="small" style={styles.detail}>
              {architect.detail}
            </Text>
          </View>
        )}
      </View>
      <View style={styles.group}>
        <Text kind="label">{tr("Reasoning")}</Text>
        <Segments
          id="level"
          label={tr("Reasoning")}
          options={(architect?.levels ?? []).map((level) => ({
            ...level,
            disabled: sending,
          }))}
          value={values.level}
          onChange={(level) => change({ level })}
        />
      </View>
    </Sheet>
  );
}

const useStyles = themed(() => ({
  footer: { flex: 1, gap: 8 },
  line: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
  },
  note: { flex: 1 },
  group: { gap: 6 },
  model: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
    gap: 8,
  },
  detail: { flexShrink: 1 },
}));
