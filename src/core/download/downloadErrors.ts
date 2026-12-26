export const classifyDownloadFailure = (errorMsg: string, errCode: string): LX.Download.DownloadErrorReason => {
  const isLicenseError = errCode === 'LICENSE'
  const isPermissionError = errCode === 'PERMISSION' || /EACCES|EPERM|EROFS|Permission denied|Operation not permitted/i.test(`${errCode} ${errorMsg}`)
  const isNoSpaceError = errCode === 'NO_SPACE' || errCode === 'ENOSPC' || /No space left on device/i.test(errorMsg)
  return isLicenseError ? 'license'
    : isPermissionError || errCode === 'SAVE_FAILED' ? 'noWrite'
      : isNoSpaceError ? 'noSpace'
        : errCode === 'NO_SOURCE' || errCode === 'NO_URL' || /HTTP 4\d\d/.test(errorMsg) ? 'noSource'
          : ['NETWORK', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ENETUNREACH', 'EHOSTUNREACH', 'EPIPE'].includes(errCode) || /ERR_NETWORK|Network request failed/i.test(`${errCode} ${errorMsg}`) || /HTTP \d\d\d/.test(errorMsg) || errorMsg.includes('URL获取超时') ? 'network'
              : 'unknown'
}
