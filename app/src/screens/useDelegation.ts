import { useEffect, useRef } from "react";
import { delegationSwitch } from "../../../client/delegation.js";
import type { State } from "../../../client/snapshot.js";
import { tr } from "../../../client/text.js";
import { useActions } from "../session";

type Described = ReturnType<ReturnType<typeof delegationSwitch>["describe"]>;

/**
 * The switch of a conversation, for the menu and the settings. Both have the
 * same one. `look` belongs into a selector of useSession(), once that knows the
 * conversation. A failure that comes after both have closed becomes a toast.
 */
export function useDelegation(subject: string) {
  const { delegate, delegation, toast, undelegate } = useActions();
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      undelegate(subject);
    };
  }, [subject]);
  return {
    look(state: State, online: boolean): Described {
      const change = delegation(subject);
      // Settles only what this snapshot already contains. It may run again.
      change.observe(state);
      return change.describe(state, online);
    },
    async toggle() {
      const note = await delegate(subject);
      if (note && !open.current) toast(tr(note));
    },
  };
}
