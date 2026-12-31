export interface ThemeTextPalette {
  main: string
  label: string
  accent: string
  button: string
  success: string
  warning: string
  danger: string
}

/**
 * 20 套定制主题的全局文字色板。
 * 每套颜色取该主题五个界面背景（主界面 / 设置页 / 播放页 / 侧边栏 / 底部播放栏，
 * 按各自真实背景图与默认遮罩参数合成）中位亮度的最小值，并取该主题主色相近色相中
 * 满足中位对比度目标的最亮（最接近原主题色）值；7 个 token 对最暗界面的中位对比度
 * 均 >= 4.9:1，切换主题时全局文字颜色随主题切换，不铺底板、不改背景图与遮罩透明度。
 */
export const THEME_TEXT_PALETTES: Record<string, ThemeTextPalette> = {
  peach_summer: { main: '#533744', label: '#563e49', accent: '#851448', button: '#851448', success: '#0a4f27', warning: '#673904', danger: '#8c0f0f' },
  milk_room: { main: '#3b4159', label: '#494f65', accent: '#2847bd', button: '#2847bd', success: '#0c6933', warning: '#894b06', danger: '#b51414' },
  straw_hat: { main: '#263239', label: '#344148', accent: '#124d6e', button: '#124d6e', success: '#0b562a', warning: '#713e05', danger: '#951010' },
  silver_lace: { main: '#262f39', label: '#343f48', accent: '#164169', button: '#164169', success: '#094823', warning: '#5f3404', danger: '#800e0e' },
  cream_wolf: { main: '#634d42', label: '#625047', accent: '#843f1c', button: '#843f1c', success: '#0c5f2e', warning: '#7d4505', danger: '#a81313' },
  twin_tide: { main: '#533740', label: '#60464e', accent: '#a2224c', button: '#a2224c', success: '#0d6632', warning: '#844906', danger: '#b11414' },
  snow_cat: { main: '#543845', label: '#604652', accent: '#a0225e', button: '#a0225e', success: '#0c6431', warning: '#844906', danger: '#af1313' },
  violet_night: { main: '#24202f', label: '#342f41', accent: '#422097', button: '#422097', success: '#084422', warning: '#5b3204', danger: '#790e0e' },
  sakura_bunny: { main: '#462f3a', label: '#563e49', accent: '#911f54', button: '#911f54', success: '#0c5f2f', warning: '#7b4405', danger: '#a51212' },
  azure_noir: { main: '#2f3f46', label: '#3d4d54', accent: '#165671', button: '#165671', success: '#0c5d2d', warning: '#7a4305', danger: '#a31212' },
  violet_beach: { main: '#3a324b', label: '#484059', accent: '#5a28bd', button: '#5a28bd', success: '#0c5d2e', warning: '#784205', danger: '#a11212' },
  peach_candy: { main: '#5a3c48', label: '#664a55', accent: '#a02255', button: '#a02255', success: '#0d6430', warning: '#824805', danger: '#ac1313' },
  sea_maid: { main: '#242f36', label: '#313e44', accent: '#154965', button: '#154965', success: '#0a5128', warning: '#6b3b05', danger: '#8e1010' },
  night_aqua: { main: '#090c0e', label: '#0e1113', accent: '#051319', button: '#051319', success: '#03140a', warning: '#1b0f01', danger: '#290505' },
  dusk_pink: { main: '#1c1219', label: '#32242f', accent: '#5a134a', button: '#5a134a', success: '#08401f', warning: '#532e03', danger: '#700d0d' },
  pool_silver: { main: '#1e2b2c', label: '#2c3b3d', accent: '#0f474c', button: '#0f474c', success: '#094923', warning: '#603504', danger: '#830f0f' },
  starlight_cat: { main: '#0b0c11', label: '#20212c', accent: '#192274', button: '#192274', success: '#07391c', warning: '#4a2903', danger: '#670b0b' },
  moon_velvet: { main: '#353f50', label: '#434d5d', accent: '#2353a6', button: '#2353a6', success: '#0d6833', warning: '#864b06', danger: '#b31414' },
  twin_pearl: { main: '#493d5c', label: '#574c69', accent: '#6128bd', button: '#6128bd', success: '#0c6732', warning: '#874a06', danger: '#b11414' },
  candy_ribbon: { main: '#513641', label: '#5f454f', accent: '#8f1e4a', button: '#8f1e4a', success: '#0b582b', warning: '#733f05', danger: '#9a1111' },
}

const LIGHT_FALLBACK: ThemeTextPalette = {
  main: '#242424',
  label: '#454545',
  accent: '#0b57d0',
  button: '#0b57d0',
  success: '#0b5c2b',
  warning: '#7a4300',
  danger: '#a31212',
}

const DARK_FALLBACK: ThemeTextPalette = {
  main: '#f7f7f7',
  label: '#dcdcdc',
  accent: '#9ecbff',
  button: '#9ecbff',
  success: '#9be6ad',
  warning: '#ffd58a',
  danger: '#ffb4ab',
}

const BUILTIN_PALETTES: Record<string, ThemeTextPalette> = {
  green: { main: '#22352c', label: '#344a3f', accent: '#146c45', button: '#146c45', success: '#0b5c2b', warning: '#7a4300', danger: '#a31212' },
  china_ink: { main: '#202020', label: '#333333', accent: '#2f2f2f', button: '#2f2f2f', success: '#0b5c2b', warning: '#7a4300', danger: '#a31212' },
}

export const getThemeTextPalette = (id: string, isDark: boolean): ThemeTextPalette => {
  return THEME_TEXT_PALETTES[id] ?? BUILTIN_PALETTES[id] ?? (isDark ? DARK_FALLBACK : LIGHT_FALLBACK)
}
