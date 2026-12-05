// Magpie may restart the service between loading the document and its assets.
(() => {
  let assetFailed = false
  window.addEventListener('error', event => {
    const target = event.target
    if (target instanceof HTMLScriptElement || (target instanceof HTMLLinkElement && target.rel === 'stylesheet')) assetFailed = true
  }, true)
  window.addEventListener('load', () => {
    const url = new URL(location.href)
    const attempts = Number(url.searchParams.get('_vane_retry')) || 0
    if (!assetFailed || attempts >= 4) return
    url.searchParams.set('_vane_retry', attempts + 1)
    setTimeout(() => location.replace(url.href), 600 * 2 ** attempts)
  }, { once: true })
})()
