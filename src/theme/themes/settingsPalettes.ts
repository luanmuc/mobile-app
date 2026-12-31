export interface SettingsTextPalette {
  main: string
  label: string
  accent: string
  button: string
  success: string
  warning: string
  danger: string
}

/**
 * 20 套定制主题设置页专用文字色板。
 * 每套颜色按该主题设置页背景图（叠 skin-bg-tint 与默认 settingsBgOpacity=100 的 c-main-background）
 * 的中位亮度计算，并取该主题主色相近色相中满足中位对比度目标的最亮（最接近原主题色）值；
 * 7 个 token 对各自背景的中位对比度均 >= 4.80:1，切换主题时随主题切换。
 */
export const SETTINGS_TEXT_PALETTES: Record<string, SettingsTextPalette> = {
  peach_summer: { main: '#533744', label: '#604652', accent: '#a31959', button: '#a31959', success: '#0d6833', warning: '#894c06', danger: '#b51414' },
  milk_room: { main: '#3b4159', label: '#494f65', accent: '#2847bd', button: '#2847bd', success: '#0d6d35', warning: '#8e4e06', danger: '#bc1515' },
  straw_hat: { main: '#263239', label: '#344148', accent: '#124d6e', button: '#124d6e', success: '#0b592b', warning: '#764105', danger: '#9c1111' },
  silver_lace: { main: '#262f39', label: '#343f48', accent: '#194976', button: '#194976', success: '#0b562a', warning: '#713e05', danger: '#971111' },
  cream_wolf: { main: '#634d42', label: '#705c51', accent: '#a85024', button: '#a85024', success: '#107f3e', warning: '#a65c07', danger: '#cf1717' },
  twin_tide: { main: '#533740', label: '#60464e', accent: '#a2224c', button: '#a2224c', success: '#0d6833', warning: '#894c06', danger: '#b51414' },
  snow_cat: { main: '#543845', label: '#604652', accent: '#a0225e', button: '#a0225e', success: '#0d6b34', warning: '#894c06', danger: '#b81414' },
  violet_night: { main: '#24202f', label: '#342f41', accent: '#422097', button: '#422097', success: '#094b25', warning: '#623604', danger: '#830f0f' },
  sakura_bunny: { main: '#462f3a', label: '#563e49', accent: '#911f54', button: '#911f54', success: '#0c5f2f', warning: '#7d4505', danger: '#a51212' },
  azure_noir: { main: '#2f3f46', label: '#3d4d54', accent: '#175b78', button: '#175b78', success: '#0d6632', warning: '#874a06', danger: '#b31414' },
  violet_beach: { main: '#3a324b', label: '#484059', accent: '#5a28bd', button: '#5a28bd', success: '#0c5f2f', warning: '#7d4505', danger: '#a51212' },
  peach_candy: { main: '#5a3c48', label: '#664a55', accent: '#aa245a', button: '#aa245a', success: '#0e6f36', warning: '#905006', danger: '#c11515' },
  sea_maid: { main: '#242f36', label: '#313e44', accent: '#154965', button: '#154965', success: '#0b562a', warning: '#713e05', danger: '#971111' },
  night_aqua: { main: '#090c0e', label: '#0e1113', accent: '#051319', button: '#051319', success: '#03170b', warning: '#1d1001', danger: '#2e0505' },
  dusk_pink: { main: '#1c1219', label: '#32242f', accent: '#5a134a', button: '#5a134a', success: '#08401f', warning: '#532e03', danger: '#730d0d' },
  pool_silver: { main: '#1e2b2c', label: '#2c3b3d', accent: '#0f474c', button: '#0f474c', success: '#0a5228', warning: '#693a04', danger: '#8e1010' },
  starlight_cat: { main: '#0b0c11', label: '#20212c', accent: '#192274', button: '#192274', success: '#073b1d', warning: '#4c2a03', danger: '#670b0b' },
  moon_velvet: { main: '#353f50', label: '#434d5d', accent: '#2353a6', button: '#2353a6', success: '#0d6833', warning: '#894c06', danger: '#b51414' },
  twin_pearl: { main: '#493d5c', label: '#574c69', accent: '#6128bd', button: '#6128bd', success: '#0d6d35', warning: '#8e4e06', danger: '#be1515' },
  candy_ribbon: { main: '#513641', label: '#5f454f', accent: '#a02253', button: '#a02253', success: '#0d6833', warning: '#874a06', danger: '#b51414' },
}

const LIGHT_FALLBACK: SettingsTextPalette = {
  main: '#242424',
  label: '#454545',
  accent: '#0b57d0',
  button: '#0b57d0',
  success: '#0b5c2b',
  warning: '#7a4300',
  danger: '#a31212',
}

const DARK_FALLBACK: SettingsTextPalette = {
  main: '#f7f7f7',
  label: '#dcdcdc',
  accent: '#9ecbff',
  button: '#9ecbff',
  success: '#9be6ad',
  warning: '#ffd58a',
  danger: '#ffb4ab',
}

const BUILTIN_PALETTES: Record<string, SettingsTextPalette> = {
  green: { main: '#22352c', label: '#344a3f', accent: '#146c45', button: '#146c45', success: '#0b5c2b', warning: '#7a4300', danger: '#a31212' },
  china_ink: { main: '#202020', label: '#333333', accent: '#2f2f2f', button: '#2f2f2f', success: '#0b5c2b', warning: '#7a4300', danger: '#a31212' },
}

export const getSettingsTextPalette = (id: string, isDark: boolean): SettingsTextPalette => {
  return SETTINGS_TEXT_PALETTES[id] ?? BUILTIN_PALETTES[id] ?? (isDark ? DARK_FALLBACK : LIGHT_FALLBACK)
}
