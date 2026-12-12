/** Account settings are grouped by what people come here to change. */
export const SETTINGS_SECTIONS = [
  {
    id: "account",
    label: "Profile",
    hint: "Your profile and identity",
    icon: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  },
  {
    id: "prefs",
    label: "Preferences",
    hint: "Appearance and shortcuts",
    icon: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6",
  },
  {
    id: "finance",
    label: "Wallet & payouts",
    hint: "Wallet and payouts",
    icon: "M3 7h18v12H3zM3 7l2-3h14l2 3M16 13h.01",
  },
  {
    id: "security",
    label: "Security",
    hint: "Sign-in and privacy",
    icon: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
  },
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]["id"];
