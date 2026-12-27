import { useState, type Ref } from "react";
import { View, type TextInputInstance, type ViewInstance } from "react-native";
import { GENERAL } from "../../../client/grouping.js";
import {
  offered,
  OTHER,
  type places,
  type Values,
} from "../../../client/project.js";
import { number, tr } from "../../../client/text.js";
import { useActions } from "../session";
import { CompactButton, Field, Text, themed } from "../ui";

/**
 * Where a new conversation works: in General, in a project of the list or in
 * another folder, which the user finds in a browser or types.
 */
export function ProjectPlace(props: {
  places: ReturnType<typeof places>;
  values: Values;
  /** What is wrong with the directory in the field. */
  error?: string;
  busy: boolean;
  /** Around the choice, and the field of a typed directory. */
  choice: Ref<ViewInstance>;
  field: Ref<TextInputInstance>;
  onChange: (part: Partial<Values>) => void;
}) {
  const styles = useStyles();
  const { show } = useActions();
  const { busy, places, onChange } = props;
  const { place, cwd } = props.values;
  const [all, setAll] = useState(false);
  const { options, more } = offered(places, place, all);
  const browse = () =>
    show("Folders", {
      at: cwd.trim(),
      choose: (cwd) => onChange({ place: OTHER, cwd }),
    });
  const chip = ({ value, label }: (typeof options)[number]) => (
    <CompactButton
      key={value}
      id={"place-" + value}
      label={label}
      hint={value.startsWith("/") ? value : undefined}
      icon={value === OTHER ? "project" : undefined}
      pressed={value === place}
      disabled={busy}
      onPress={() => choose(value)}
    />
  );
  function choose(place: string) {
    onChange({ place });
    // The field below keeps what was typed for whoever closes the browser.
    if (place === OTHER && places.browses) browse();
  }
  return (
    <View style={styles.section}>
      {options.length > 0 && (
        <View>
          <Text kind="label">{tr("Project")}</Text>
          <View ref={props.choice} style={styles.places}>
            {options.map(chip)}
            {more !== undefined && (
              <CompactButton
                id="place-all"
                kind="quiet"
                label={tr("Show all") + " " + number(more)}
                disabled={busy}
                onPress={() => setAll(true)}
              />
            )}
            {chip({ value: OTHER, label: tr("Another folder") })}
          </View>
        </View>
      )}
      {place === OTHER ? (
        <Field
          id="project-cwd"
          ref={props.field}
          icon="project"
          label={tr("Directory")}
          placeholder="~/project"
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          value={cwd}
          error={props.error}
          busy={busy}
          onChangeText={(cwd) => onChange({ cwd })}
          action={
            places.browses && (
              <CompactButton
                id="browse"
                kind="quiet"
                label={tr("Browse")}
                disabled={busy}
                onPress={browse}
              />
            )
          }
        />
      ) : (
        !!place && (
          <Text kind="small" lines={1} testID="place-detail">
            {place === GENERAL
              ? tr("For work that needs no project files")
              : place}
          </Text>
        )
      )}
    </View>
  );
}

const useStyles = themed(() => ({
  section: { gap: 4 },
  places: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 6,
  },
}));
