import { memo, useEffect, useRef, useState } from "react";
import {
  ScrollView,
  View,
  type ScrollViewInstance,
  type TextInputInstance,
} from "react-native";
import { search, type Excerpt, type Result } from "../../../client/search.js";
import { number, stamp, tr } from "../../../client/text.js";
import { useActions, useSession } from "../session";
import {
  Field,
  Icon,
  IconButton,
  Segments,
  radius,
  Row,
  Rows,
  Sheet,
  side,
  Span,
  Text,
  themed,
} from "../ui";
import { resultKeys, unselectable } from "../ui/platform";
import { MORE, useConversationMenu } from "./ConversationMenu";

/** Projects and messages that contain a text, or the last projects. */
export function Search({ close }: { close: () => void }) {
  const styles = useStyles();
  const { state } = useActions();
  const [query, setQuery] = useState("");
  const input = useRef<TextInputInstance>(null);
  const [scope, select] = useState<"all" | "projects" | "messages">("all");
  const [{ groups, empty }, setFound] = useState(() => search(state(), ""));
  const list = useRef<ScrollViewInstance>(null);
  const looked = useRef({ query, scope });
  // The menu of a result can change what stands here.
  const names = useSession(({ state: { subjects, archived = [] } }) =>
    [...subjects, ...archived].map(({ id, title }) => ({ id, title })),
  );
  const named = useRef(names);
  useEffect(() => {
    if (named.current === names) return;
    named.current = names;
    const { query, scope } = looked.current;
    setFound(search(state(), query, scope));
  }, [names, state]);
  // Look through all messages once for a frame, however fast the input is,
  // and never because a message arrived.
  useEffect(() => {
    if (looked.current.query === query && looked.current.scope === scope)
      return;
    const frame = requestAnimationFrame(() => {
      looked.current = { query, scope };
      setFound(search(state(), query, scope));
      list.current?.scrollTo({ y: 0, animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [query, scope, state]);
  return (
    <Sheet fixed title={tr("Search")} onClose={close}>
      <View {...resultKeys} style={styles.body}>
        <View style={styles.field}>
          <Icon name="search" tone="muted" />
          <View style={styles.input}>
            <Field
              bare
              autoFocus
              id="search"
              ref={input}
              label={tr("Search")}
              placeholder={tr("Search conversations and messages")}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              value={query}
              onChangeText={(next) => {
                setQuery(next);
                if (!next.trim()) select("all");
              }}
            />
          </View>
          {!!query && (
            <IconButton
              id="clear-search"
              icon="close"
              kind="default"
              small
              label={tr("Clear search")}
              onPress={() => {
                setQuery("");
                select("all");
                input.current?.focus();
              }}
            />
          )}
        </View>
        {!!query.trim() && (
          <View style={styles.scope}>
            <Segments
              id="scope"
              label={tr("Search in")}
              value={scope}
              onChange={select}
              options={[
                { label: tr("All"), value: "all" },
                { label: tr("Conversations"), value: "projects" },
                { label: tr("Messages"), value: "messages" },
              ]}
            />
          </View>
        )}
        <ScrollView
          accessibilityRole="list"
          ref={list}
          testID="results"
          style={styles.list}
          contentContainerStyle={styles.groups}
          keyboardShouldPersistTaps="handled"
        >
          {groups.map(({ key, label, rows }) => (
            <View key={key}>
              <View style={styles.section}>
                <Text
                  kind="small"
                  accessibilityRole="header"
                  style={styles.heading}
                >
                  {label}
                </Text>
                {key !== "recent" && (
                  <Text kind="small">{number(rows.length)}</Text>
                )}
              </View>
              <Rows>
                {rows.map((result) => (
                  <ResultRow key={result.key} result={result} />
                ))}
              </Rows>
            </View>
          ))}
          {empty && (
            <View accessibilityLiveRegion="polite" style={styles.empty}>
              <Text kind="label" style={styles.middle}>
                {empty.title}
              </Text>
              <Text kind="small" style={styles.middle}>
                {empty.hint}
              </Text>
            </View>
          )}
        </ScrollView>
      </View>
    </Sheet>
  );
}

const ResultRow = memo(function ResultRow({ result }: { result: Result }) {
  const { peek, show } = useActions();
  const { key, kind, title, text, at, open: place } = result;
  const styles = useStyles();
  const { near, around, ways, more } = useConversationMenu(
    "result-" + key,
    title.before + title.match + title.after,
    place,
    kind === "archived",
  );
  return (
    <View style={[styles.row, unselectable]} {...around}>
      <Rows>
        <Row
          id={"result-" + key}
          ways={ways}
          trailing={
            <View style={styles.trailing}>
              {near ? (
                <View style={styles.more} />
              ) : (
                !!at && <Text kind="small">{stamp(at)}</Text>
              )}
              <Icon name="right" tone="muted" size={15} />
            </View>
          }
          title={<Found in={title} />}
          detail={<Found in={text} />}
          lines={kind === "message" ? 2 : 1}
          onPress={() =>
            kind === "archived"
              ? show("ArchivedConversation", { subject: place.id })
              : peek(place.id, place.entry)
          }
        />
        {more(11 + 15 + 8)}
      </Rows>
    </View>
  );
});

function Found({ in: { before, match, after } }: { in: Excerpt }) {
  const styles = useStyles();
  return (
    <>
      {before}
      {!!match && <Span style={styles.match}>{match}</Span>}
      {after}
    </>
  );
}

const useStyles = themed((c) => ({
  body: { flex: 1 },
  field: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginHorizontal: side + 2,
    marginBottom: 12,
    paddingLeft: 12,
    paddingRight: 6,
    borderWidth: 1,
    borderColor: c.line,
    borderRadius: radius.control,
    backgroundColor: c.raised,
  },
  input: { flex: 1, minWidth: 0 },
  scope: { paddingHorizontal: side + 2, paddingBottom: 8 },
  section: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 5,
  },
  row: {
    borderBottomColor: c.line,
    borderBottomWidth: 1,
    marginHorizontal: 11,
    paddingVertical: 4,
  },
  trailing: { flexDirection: "row", alignItems: "center", gap: 8 },
  more: { width: MORE },
  list: { flex: 1 },
  groups: { gap: 10, paddingHorizontal: side + 2, paddingBottom: 14 },
  heading: { paddingTop: 6, paddingBottom: 4, fontWeight: "500" },
  match: { backgroundColor: c.caution, color: c.amber, fontWeight: "600" },
  empty: { gap: 4, paddingTop: 56, paddingHorizontal: 12 },
  middle: { textAlign: "center" },
}));
