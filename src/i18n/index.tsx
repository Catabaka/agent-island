// Minimal typed i18n: a dictionary per language, a context, and helpers.
//
// Adding a language:
//   1. create `src/i18n/<code>.ts` exporting a `Messages` object;
//   2. register it in `DICTS` and `LANGS` in `core.ts`;
//   3. add the native-side strings in `src-tauri/src/i18n.rs`.

import { createContext, useContext, type ReactNode } from "react";
import en from "./en";
import { messages, type Lang } from "./core";
import type { Messages } from "./en";

export * from "./core";

interface I18n {
  lang: Lang;
  t: Messages;
}

const I18nContext = createContext<I18n>({ lang: "en", t: en });

export function I18nProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <I18nContext.Provider value={{ lang, t: messages(lang) }}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);
