import { forwardRef, useEffect, useMemo, useState } from 'react'
import { FlatList, TouchableOpacity, View } from 'react-native'

import Modal, { type ModalType } from '@/components/common/Modal'
import Text from '@/components/common/Text'
import { useSurfaceTheme } from '@/store/theme/SurfaceTextTheme'
import { createStyle } from '@/utils/tools'
import { getList } from '@/core/player/playInfo'
import { playList } from '@/core/player/player'
import listState from '@/store/list/state'
import { usePlayInfo, usePlayMusicInfo } from '@/store/player/hook'
import { LIST_IDS } from '@/config/constant'
import { useI18n } from '@/lang'

// 播放列表弹窗：显示当前播放列表，点击某项即可切换播放（替代原评论按钮）
export type PlayListModalType = ModalType

const styles = createStyle({
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    borderRadius: 12,
    paddingTop: 12,
    maxHeight: '75%',
    overflow: 'hidden',
    borderWidth: 0.5,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 16,
    paddingRight: 16,
    paddingBottom: 10,
  },
  item: {
    paddingLeft: 16,
    paddingRight: 16,
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: 0.5,
  },
})

export default forwardRef<ModalType, {}>((props, ref) => {
  const theme = useSurfaceTheme('content')
  const t = useI18n()

  const playInfo = usePlayInfo()
  const playMusicInfo = usePlayMusicInfo()
  const listId = playInfo.playerListId
  // 订阅列表内容/名称/当前曲目变化：弹窗打开期间增删歌曲、拖拽排序、下载完成或改名都要即时刷新
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const bump = () => { setRevision(v => v + 1) }
    global.state_event.on('mylistUpdated', bump)
    global.state_event.on('mylistToggled', bump)
    global.state_event.on('configUpdated', bump)
    global.state_event.on('downloadListUpdated', bump)
    global.app_event.on('myListMusicUpdate', bump)
    return () => {
      global.state_event.off('mylistUpdated', bump)
      global.state_event.off('mylistToggled', bump)
      global.state_event.off('configUpdated', bump)
      global.state_event.off('downloadListUpdated', bump)
      global.app_event.off('myListMusicUpdate', bump)
    }
  }, [])
  // getList 只是读 Map，代价极低，这里直接每次渲染取最新，彻底消除滞后。
  const rawList = getList(listId) || []
  // 下载列表的 ListItem 只有 metadata.musicInfo.{name,singer}，不能直接按 MusicInfo 读取
  const list = rawList.map((item): { id: string, name: string, singer: string } => {
    if ('metadata' in item) {
      const musicInfo = item.metadata?.musicInfo
      return { id: musicInfo?.id ?? item.id, name: musicInfo?.name ?? '', singer: musicInfo?.singer ?? '' }
    }
    return { id: item.id, name: item.name, singer: item.singer }
  })
  const currentId = playMusicInfo.musicInfo?.id

  const listName = useMemo(() => {
    switch (listId) {
      case LIST_IDS.LOVE: return listState.loveList.name
      case LIST_IDS.TEMP: return listState.tempList.name
      case LIST_IDS.DOWNLOAD: return t('nav_download')
      default: {
        const userList = listState.userList.find(l => l.id == listId)
        return userList?.name ?? t('play_list_empty')
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listId, t, revision])

  return (
    <Modal ref={ref} bgColor="rgba(0,0,0,0.45)" statusBarPadding={false}>
      <View style={styles.container}>
        <View style={{
          ...styles.card,
          borderRadius: Number(theme['skin-card-radius'] ?? 12),
          backgroundColor: theme['c-content-background'],
          borderColor: theme['skin-card-border-color'] ?? theme['c-border-background'],
        }}>
          <View style={styles.header}>
            <Text size={16} color={theme['c-font']}>{listName}</Text>
            <Text size={12} color={theme['c-font-label']}>{t('play_list_song_count', { num: list.length })}</Text>
          </View>
          <FlatList
            data={list}
            keyExtractor={(_, index) => index.toString()}
            renderItem={({ item, index }) => {
              const isCurrent = item.id == currentId
              return (
                <TouchableOpacity
                  style={{ ...styles.item, borderBottomColor: theme['c-border-background'] }}
                  activeOpacity={0.6}
                  onPress={() => {
                    if (listId) void playList(listId, index)
                    ;(ref as React.MutableRefObject<ModalType>).current?.setVisible(false)
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text size={13} color={isCurrent ? theme['c-primary-font'] : theme['c-font']} numberOfLines={1} style={{ flex: 1 }}>
                      {isCurrent ? '▶ ' : ''}{index + 1}. {item.name}
                    </Text>
                    {isCurrent ? <Text size={11} color={theme['c-primary-font']}>{t('playing')}</Text> : null}
                  </View>
                  <Text size={11} color={theme['c-font-label']} numberOfLines={1} style={{ marginTop: 2 }}>{item.singer}</Text>
                </TouchableOpacity>
              )
            }}
          />
        </View>
      </View>
    </Modal>
  )
})
