import { GTProvider } from "gt-react";
import { useSyncExternalStore, type ReactNode } from "react";

import { getI18nSnapshot, persistGTLocale, subscribeI18n } from "./runtime";

const reloadToSetting = (state: { readonly locale: string }) => persistGTLocale(state.locale);

/**
 * Upstream's GT provider for the strings upstream translates with gt-react. It lives apart from
 * I18nProvider so the fork's translator stays free of settings imports.
 */
export function GTI18nProvider({ children }: { readonly children: ReactNode }) {
  const { locale, translations } = useSyncExternalStore(subscribeI18n, getI18nSnapshot);
  return (
    <GTProvider locale={locale} translations={translations} _reload={reloadToSetting}>
      {children}
    </GTProvider>
  );
}
