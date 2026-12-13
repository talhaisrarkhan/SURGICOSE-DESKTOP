import { useEffect, useState } from "react";
import { applyAppearanceAttrs, DEFAULT_APPEARANCE, type Appearance } from "@shared/appearance";
import type { AppearanceState as State } from "@shared/api";

const apply = (s: State) => applyAppearanceAttrs(document.documentElement, s.appearance, s.dark);

let current: State = { appearance: DEFAULT_APPEARANCE, dark: false };
const subs = new Set<(s: State) => void>();
const publish = (s: State) => {
  current = s;
  apply(s);
  subs.forEach((f) => f(s));
};

void window.api.appearance.get().then(publish);
window.api.on.appearance(publish); // Windows switched light/dark in "System" mode

/** The saved appearance and a setter that saves it on this PC and applies it at once. */
export function useAppearance(): [Appearance, (patch: Partial<Appearance>) => void] {
  const [s, setS] = useState(current);
  useEffect(() => {
    subs.add(setS);
    return () => void subs.delete(setS);
  }, []);
  const set = (patch: Partial<Appearance>) => {
    const next = { ...current.appearance, ...patch };
    publish({ ...current, appearance: next }); // instant feedback
    void window.api.appearance.set(next).then(publish);
  };
  return [s.appearance, set];
}
