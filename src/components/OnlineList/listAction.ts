import { LIST_IDS } from '@/config/constant'
import { setTempList } from '@/core/list'
import { playList } from '@/core/player/player'
import settingState from '@/store/setting/state'
import { shareMusic, toast } from '@/utils/tools'

export const handlePlay = (musicInfo: LX.Music.MusicInfoOnline) => {
  // 试听列表已下线：单曲播放改走播放列表（TEMP），不再向持久化列表写入
  void setTempList(`single__${Date.now()}`, [musicInfo]).then(async() => {
    await playList(LIST_IDS.TEMP, 0)
  }).catch(() => {
    toast(global.i18n.t('list_edit_action_tip_move_failed'))
  })
}

export const handleShare = (musicInfo: LX.Music.MusicInfoOnline) => {
  shareMusic(settingState.setting['common.shareType'], settingState.setting['download.fileName'], musicInfo)
}
