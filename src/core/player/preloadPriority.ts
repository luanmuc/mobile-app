/**
 * R180：下一首预热与当前歌后台升级的优先级协调。
 *
 * 规则：一次只允许一个“下一首预热”在飞；当前歌后台升级在发起源仓请求前若发现预热在飞，
 * 必须等预热结束（成功/失败/无下一首）再开始，避免后台升级抢占源仓单源并发与限流窗口，
 * 导致用户真正要听的下一首拿不到预热高音质。
 */
let preloadInFlight = 0
let preloadCycle = 0
const idleWaiters = new Set<() => void>()

export const beginNextTrackPreload = (): void => {
  preloadInFlight++
}

export const finishNextTrackPreload = (): void => {
  if (preloadInFlight > 0) preloadInFlight--
  preloadCycle++
  if (preloadInFlight === 0 && idleWaiters.size) {
    const waiters = Array.from(idleWaiters)
    idleWaiters.clear()
    for (const resolve of waiters) {
      try { resolve() } catch {}
    }
  }
}

export const isNextTrackPreloadBusy = (): boolean => preloadInFlight > 0
export const getNextTrackPreloadCycle = (): number => preloadCycle

export const waitForNextTrackPreloadIdle = async(): Promise<void> => {
  if (preloadInFlight === 0) return
  await new Promise<void>((resolve) => {
    idleWaiters.add(resolve)
  })
}
