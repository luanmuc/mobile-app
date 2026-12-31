// import musicSdk from '@/utils/musicSdk'
// import commonActions from '@/store/common/action'
import playerState from '@/store/player/state'
import { prefetch } from '@/components/common/ImageBackground'
import { setBgPic } from '@/core/common'

// const handleUpdateSourceNmaes = () => {
//   const prefix = settingState.setting['common.sourceNameType'] == 'real' ? 'source_' : 'source_alias_'
//   const sourceNames: Record<LX.OnlineSource | 'all', string> = {
//     kw: 'kw',
//     tx: 'tx',
//     kg: 'kg',
//     mg: 'mg',
//     wy: 'wy',
//     // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
//     all: global.i18n.t(prefix + 'all' as any),
//   }
//   for (const { id } of musicSdk.sources) {
//     // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
//     sourceNames[id as LX.OnlineSource] = global.i18n.t(prefix + id as any)
//   }
//   commonActions.setSourceNames(sourceNames)
// }
const formatUri = <T extends string | null>(url: T) => {
  return (typeof url == 'string' && url.startsWith('/')) ? `file://${url}` : url
}

export default async(setting: LX.AppSetting) => {
  // const handleConfigUpdated = (keys: Array<keyof LX.AppSetting>, setting: Partial<LX.AppSetting>) => {
  //   // if (keys.includes('common.sourceNameType')) handleUpdateSourceNmaes()
  //   handleConfigUpdate(keys, setting)
  // }

  const isUsablePic = (url: string | null | undefined): url is string => {
    return typeof url === 'string' && url.length > 0 && url !== playerState.loadErrorPicUrl
  }
  let pic: string | null = isUsablePic(playerState.musicInfo.pic) ? playerState.musicInfo.pic : null
  let isDynamicBg = !!setting['theme.dynamicBg']
  let picRequestId = 0
  const handleUpdatePic = (targetPic: string | null) => {
    const requestId = ++picRequestId
    if (!targetPic) {
      setBgPic(null)
      return
    }
    const picUrl = formatUri(targetPic)
    void prefetch(picUrl).then(() => {
      if (requestId !== picRequestId || targetPic != pic || !isDynamicBg) return
      setBgPic(picUrl)
    }).catch(() => {
      if (requestId !== picRequestId || targetPic != pic || !isDynamicBg) return
      setBgPic(null)
    })
  }
  const handlePicUpdate = () => {
    // 无封面或封面加载失败时必须清掉上一首缓存，否则动态背景会残留旧封面
    pic = isUsablePic(playerState.musicInfo.pic) ? playerState.musicInfo.pic : null
    if (!isDynamicBg) return
    if (pic) handleUpdatePic(pic)
    else {
      picRequestId += 1
      setBgPic(null)
    }
  }
  const handleConfigUpdate = (keys: Array<keyof LX.AppSetting>, setting: Partial<LX.AppSetting>) => {
    if (!keys.includes('theme.dynamicBg')) return
    isDynamicBg = !!setting['theme.dynamicBg']!
    if (isDynamicBg) {
      handlePicUpdate()
    } else {
      picRequestId += 1
      setBgPic(null)
    }
  }
  handlePicUpdate()
  global.state_event.on('playerMusicInfoChanged', handlePicUpdate)
  global.state_event.on('configUpdated', handleConfigUpdate)
}
