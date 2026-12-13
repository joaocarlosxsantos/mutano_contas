export const SETTINGS_SECTION_IDS = ["geral", "conexoes", "contas", "dados"] as const;
export type SettingsSectionId = (typeof SETTINGS_SECTION_IDS)[number];

export function resolveSettingsSection(value: string | null | undefined): SettingsSectionId {
  return SETTINGS_SECTION_IDS.includes(value as SettingsSectionId) ? (value as SettingsSectionId) : "geral";
}
