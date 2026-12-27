import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { store } from "./store";

const Cover = createContext(store(false));

/**
 * Whether something lies above the part of the app that asks: a sheet, a
 * floating project or a drawer. A sheet that closes counts as covered. `get`
 * it in an event or `subscribe` in an effect, and nothing is drawn for it. The
 * page has already changed when a listener is called.
 */
export const useCover = () => useContext(Cover);

/** The same for what looks different below something. It is drawn again. */
export function useCovered() {
  const { get, subscribe } = useCover();
  return useSyncExternalStore(subscribe, get, get);
}

/** A part that something can lie above. Only who asks about it is drawn. */
export function Covered(props: { by: boolean; children: ReactNode }) {
  const { by, children } = props;
  const around = useCover();
  const [own] = useState(() => store(by || around.get()));
  useLayoutEffect(() => {
    const pass = () => own.set(by || around.get());
    pass();
    return around.subscribe(pass);
  }, [by, around, own]);
  return <Cover.Provider value={own}>{children}</Cover.Provider>;
}
