import type { ClientSettings, DisplayCurrency } from "@t3tools/contracts";
import { useGT, useLocale } from "gt-react";

import { useUsdCzkRate } from "../../state/usdCzkRate";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

const CURRENCY_LABELS: Record<DisplayCurrency, string> = {
  USD: "USD ($)",
  CZK: "CZK (Kč)",
};
const selectDisplayCurrency = (settings: ClientSettings) => settings.displayCurrency;

export function CurrencySetting() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const locale = useLocale();
  const currency = useScopedSettings(selectDisplayCurrency);
  const updateSettings = useUpdateScopedSettings();
  const rate = useUsdCzkRate(currency === "CZK");
  const description =
    currency !== "CZK"
      ? gt("Display currency only. Provider billing stays in USD.")
      : rate === null
        ? gt("The exchange rate is unavailable. Amounts remain in USD until it loads.")
        : gt("ČNB rate: 1 USD = {rate} CZK ({date}). Provider billing stays in USD.", {
            rate: new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(
              rate.czkPerUsd,
            ),
            date: rate.rateDate,
          });

  return (
    <SettingsRow
      {...setting("display-currency")}
      title={gt("Display currency")}
      description={description}
      control={
        <Select
          value={currency}
          onValueChange={(value) => {
            if (value === "USD" || value === "CZK") updateSettings({ displayCurrency: value });
          }}
        >
          <SelectTrigger size="sm" className="w-full sm:w-40" aria-label={gt("Display currency")}>
            <SelectValue>{CURRENCY_LABELS[currency]}</SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {(["USD", "CZK"] as const).map((value) => (
              <SelectItem key={value} hideIndicator value={value}>
                {CURRENCY_LABELS[value]}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    />
  );
}
