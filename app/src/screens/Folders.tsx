import {
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { FlatList, View, type ViewInstance } from "react-native";
import { folderBrowser, type View as Listed } from "../../../client/folders.js";
import { tr } from "../../../client/text.js";
import { useActions } from "../session";
import {
  Button,
  CompactButton,
  Empty,
  Field,
  Icon,
  Row,
  Sheet,
  side,
  Spinner,
  Text,
  themed,
  touch,
  usePanels,
} from "../ui";
import { focusFirst, resultKeys } from "../ui/platform";

/** Find a folder on the daemon's computer, or make a new one. */
export function Folders(props: {
  /** Where to begin, else in the home directory. */
  at?: string;
  choose: (path: string) => void;
  close: () => void;
}) {
  const { close } = props;
  const styles = useStyles();
  const { api, settle } = useActions();
  const [, changed] = useReducer((n: number) => n + 1, 0);
  const [browser] = useState(() => folderBrowser({ api, settle, changed }));
  useEffect(() => {
    void browser.open(props.at);
    return browser.close;
  }, [browser]);
  const view = browser.view();
  const { path, crumbs, busy, note } = view;
  // Most answers are here at once. Nothing blinks for those.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) return setSlow(false);
    const timer = setTimeout(() => setSlow(true), 150);
    return () => clearTimeout(timer);
  }, [busy]);

  /** The name of the new folder while it is typed. */
  const [name, setName] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [making, setMaking] = useState(false);
  async function create() {
    if (making || name === undefined) return;
    if (!name.trim()) return setProblem(tr("Type a name."));
    setMaking(true);
    setProblem(undefined);
    const problem = await browser.create(name);
    setMaking(false);
    if (problem) setProblem(problem);
    else setName(undefined);
  }
  const cancel = () => {
    setName(undefined);
    setProblem(undefined);
  };
  return (
    <Sheet
      fixed
      title={tr("Choose a folder")}
      onClose={close}
      footer={
        name === undefined ? (
          <>
            <Button
              id="folder-new"
              kind="quiet"
              label={tr("New folder")}
              disabled={!path}
              onPress={() => setName("")}
            />
            <Button
              id="folder-use"
              kind="primary"
              label={tr("Use this folder")}
              disabled={!path || slow}
              onPress={() => {
                // It would be the folder before the one that was pressed.
                if (busy) return;
                props.choose(path!);
                close();
              }}
            />
          </>
        ) : (
          // A keyboard would push it out of sight in the content.
          <View style={styles.maker}>
            <Field
              autoFocus
              id="folder-name"
              label={tr("New folder")}
              placeholder={tr("Name")}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              returnKeyType="done"
              blurOnSubmit={false}
              value={name}
              busy={making}
              error={problem}
              onChangeText={(name) => {
                setName(name);
                setProblem(undefined);
              }}
              onSubmitEditing={() => void create()}
            />
            <View style={styles.actions}>
              <Button
                id="folder-cancel"
                kind="quiet"
                label={tr("Cancel")}
                disabled={making}
                onPress={cancel}
              />
              <Button
                id="folder-create"
                kind="primary"
                label={tr("Create")}
                busy={making}
                onPress={() => void create()}
              />
            </View>
          </View>
        )
      }
    >
      <View style={styles.crumbs}>
        {crumbs.map((crumb, i) => (
          <View key={crumb.path} style={styles.crumb}>
            {i > 0 && <Icon name="right" size={12} tone="muted" />}
            {crumb.path === path ? (
              <Text testID="here" kind="label" style={styles.here}>
                {crumb.label}
              </Text>
            ) : (
              <CompactButton
                id={"crumb-" + crumb.path}
                kind="quiet"
                label={crumb.label}
                hint={crumb.path}
                onPress={() => void browser.open(crumb.path)}
              />
            )}
          </View>
        ))}
        {slow && !!path && (
          <View style={styles.busy}>
            <Spinner tone="muted" />
          </View>
        )}
      </View>
      {!!note && (
        <Text
          kind="small"
          tone="red"
          accessibilityRole="alert"
          style={styles.note}
        >
          {note}
        </Text>
      )}
      {path ? (
        <Listing key={path} view={view} open={browser.open} />
      ) : busy ? (
        <View style={styles.wait}>{slow && <Spinner />}</View>
      ) : (
        <Empty
          icon="project"
          title={tr("No folders to show")}
          action={{
            label: tr("Retry"),
            icon: "refresh",
            onPress: () => void browser.open(props.at),
          }}
        />
      )}
    </Sheet>
  );
}

/** What is in one folder. Another one begins at its top. */
function Listing(props: { view: Listed; open: (path: string) => unknown }) {
  const styles = useStyles();
  const { docked } = usePanels().left;
  const { folders, empty, more } = props.view;
  // The row that led here is gone, and the focus of a key with it.
  const list = useRef<ViewInstance>(null);
  useLayoutEffect(() => focusFirst(list.current, true), []);
  return (
    <View {...resultKeys} ref={list} style={styles.body}>
      <FlatList
        testID="folders"
        accessibilityRole="list"
        contentContainerStyle={styles.list}
        data={folders}
        keyExtractor={(folder) => folder.path}
        initialNumToRender={20}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <Row
            id={"folder-" + item.label}
            icon="project"
            title={item.label}
            oneLine
            low={docked}
            trailing={<Icon name="right" size={15} tone="muted" />}
            onPress={() => props.open(item.path)}
          />
        )}
        ListFooterComponent={
          empty || more ? (
            <Text kind="small" style={styles.end}>
              {empty ?? more}
            </Text>
          ) : undefined
        }
      />
    </View>
  );
}

const useStyles = themed(() => ({
  crumbs: {
    minHeight: touch,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    // The first of them, a slash in the middle of its button, is in line with
    // the title.
    paddingLeft: side - 16,
    paddingRight: side,
  },
  crumb: { flexDirection: "row", alignItems: "center", maxWidth: "100%" },
  here: {
    flexShrink: 1,
    minWidth: touch,
    paddingHorizontal: 11,
    paddingVertical: 8,
    textAlign: "center",
  },
  busy: { width: touch, alignItems: "center" },
  note: { paddingHorizontal: side + 2, paddingBottom: 6 },
  body: { flex: 1 },
  list: { paddingHorizontal: side - 9, paddingBottom: 14 },
  end: { paddingHorizontal: 11, paddingVertical: 8 },
  wait: { flex: 1, alignItems: "center", justifyContent: "center" },
  maker: { flex: 1, gap: 8 },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: 8 },
}));
