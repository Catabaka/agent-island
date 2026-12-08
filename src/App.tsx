import { useEffect } from "react";
import { Island } from "./components/Island";
import { useIsland } from "./hooks/useIsland";
import { I18nProvider } from "./i18n";

export default function App() {
  const { view, settings, nativeHover, now, webhook, lang } = useIsland();
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return (
    <I18nProvider lang={lang}>
      <main className="h-screen w-screen overflow-hidden">
        <Island view={view} settings={settings} nativeHover={nativeHover} now={now} webhook={webhook} />
      </main>
    </I18nProvider>
  );
}
