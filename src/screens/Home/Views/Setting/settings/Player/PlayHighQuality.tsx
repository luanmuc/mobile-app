import { memo, useMemo } from 'react'

import { StyleSheet, View } from 'react-native'

import SubTitle from '../../components/SubTitle'
import CheckBox from '@/components/common/CheckBox'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { setMusicUrl } from '@/core/player/player'
import { useI18n } from '@/lang'
import { TRY_QUALITYS_LIST } from '@/core/music/utils'

const useActive = (id: LX.Quality) => {
  const q = useSettingValue('player.playQuality')
  const isActive = useMemo(() => q == id, [q, id])
  return isActive
}

const Item = ({ id, name }: {
  id: LX.Quality
  name: string
}) => {
  const isActive = useActive(id)
  // R165：切换音质后立即按新档位重取当前在线歌曲（保留播放进度；
  // 刷新前在播放则继续播，暂停态保持暂停），本地/下载歌曲不受影响。
  const handleChange = () => {
    if (settingState.setting['player.playQuality'] === id) return
    const wasPlaying = playerState.isPlay
    const current = playerState.playMusicInfo.musicInfo
    updateSetting({ 'player.playQuality': id })
    if (!current || !('source' in current) || current.source === 'local') return
    setMusicUrl(current, true, wasPlaying)
  }
  return <CheckBox marginRight={8} check={isActive} label={name} onChange={handleChange} need />
}

export default memo(() => {
  const t = useI18n()
  const playQualityList = useMemo(() => {
    // flac24bit 只有部分源支持；当前自定义源通常只上报到 flac，避免选了却永远降档。
    const hasFlac24bit = Object.values(global.lx.qualityList).some((list) => list?.includes('flac24bit'))
    const list = [...TRY_QUALITYS_LIST, '128k'].reverse() as LX.Quality[]
    return list.filter(q => q !== 'flac24bit' || hasFlac24bit)
  }, [])

  return (
    <SubTitle title={t('setting_play_play_quality')}>
      <View style={styles.list}>
        {
          playQualityList.map((q) => <Item name={q} id={q} key={q} />)
        }
      </View>
    </SubTitle>
  )
})

const styles = StyleSheet.create({
  list: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
})


// export default memo(() => {
//   const t = useI18n()
//   const isPlayHighQuality = useSettingValue('player.isPlayHighQuality')
//   const setPlayHighQuality = (isPlayHighQuality: boolean) => {
//     updateSetting({ 'player.isPlayHighQuality': isPlayHighQuality })
//   }

//   return (
//     <View style={styles.content}>
//       <CheckBoxItem check={isPlayHighQuality} onChange={setPlayHighQuality} label={t('setting_play_quality')} />
//     </View>
//   )
// })


// const styles = createStyle({
//   content: {
//     marginTop: 5,
//   },
// })

