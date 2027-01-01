import { isActive } from '@/utils/tools'
import { useEffect, useState } from 'react'
import state, { type InitState } from './state'

export const usePlayerMusicInfo = () => {
  const [value, update] = useState(state.musicInfo)

  useEffect(() => {
    global.state_event.on('playerMusicInfoChanged', update)
    return () => {
      global.state_event.off('playerMusicInfoChanged', update)
    }
  }, [])

  return value
}

export const usePlayMusicInfo = () => {
  const [value, update] = useState(state.playMusicInfo)

  useEffect(() => {
    global.state_event.on('playMusicInfoChanged', update)
    return () => {
      global.state_event.off('playMusicInfoChanged', update)
    }
  }, [])

  return value
}

export const usePlayInfo = () => {
  const [value, update] = useState(state.playInfo)

  useEffect(() => {
    global.state_event.on('playInfoChanged', update)
    return () => {
      global.state_event.off('playInfoChanged', update)
    }
  }, [])

  return value
}

export const useStatusText = () => {
  const [value, update] = useState(state.statusText)

  useEffect(() => {
    global.state_event.on('playStateTextChanged', update)
    return () => {
      global.state_event.off('playStateTextChanged', update)
    }
  }, [])

  return value
}

export const usePlayQuality = () => {
  const [value, update] = useState(state.playQuality)

  useEffect(() => {
    global.state_event.on('playQualityChanged', update)
    return () => {
      global.state_event.off('playQualityChanged', update)
    }
  }, [])

  return value
}

export const usePlayQualityConfidence = () => {
  const [value, update] = useState(state.playQualityConfidence)

  useEffect(() => {
    global.state_event.on('playQualityConfidenceChanged', update)
    return () => {
      global.state_event.off('playQualityConfidenceChanged', update)
    }
  }, [])

  return value
}

export const usePlayLowBitrate = () => {
  const [value, update] = useState(state.playLowBitrate)

  useEffect(() => {
    global.state_event.on('playLowBitrateChanged', update)
    return () => {
      global.state_event.off('playLowBitrateChanged', update)
    }
  }, [])

  return value
}

// v6.0：当前播放歌曲实际交付链接的子源（id + 中文名；null=未知/未请求）
export const usePlaySource = () => {
  const [value, update] = useState(state.playSource)

  useEffect(() => {
    global.state_event.on('playSourceChanged', update)
    return () => {
      global.state_event.off('playSourceChanged', update)
    }
  }, [])

  return value
}

export const useIsPlay = () => {
  const [value, update] = useState(state.isPlay)

  useEffect(() => {
    global.state_event.on('playStateChanged', update)
    return () => {
      global.state_event.off('playStateChanged', update)
    }
  }, [])

  return value
}

export const useProgress = (autoUpdate = true) => {
  const [value, update] = useState(state.progress)

  useEffect(() => {
    if (!autoUpdate) return
    const handleUpdate = (progress: InitState['progress']) => {
      if (isActive()) update(progress)
    }
    update(state.progress)
    global.state_event.on('playProgressChanged', handleUpdate)
    return () => {
      global.state_event.off('playProgressChanged', handleUpdate)
    }
  }, [autoUpdate])

  return value
}
