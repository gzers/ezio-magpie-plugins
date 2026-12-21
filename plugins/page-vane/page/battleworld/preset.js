'use strict'

const vaneWorldPreset = (() => {
  const id = 'builtin-battleworld'
  const effect = { name: '斗界.svg', svg: '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="240" viewBox="0 0 480 240"><defs><radialGradient id="mantle" cx=".37" cy=".32" r=".62"><stop stop-color="#86e6be"/><stop offset=".67" stop-color="#207b55"/><stop offset="1" stop-color="#041f1d"/></radialGradient><linearGradient id="crust" x2=".52" y2=".87"><stop stop-color="#eef8ff"/><stop offset=".27" stop-color="#58abbe"/><stop offset=".6" stop-color="#304747"/><stop offset="1" stop-color="#081323"/></linearGradient></defs><rect width="480" height="240" fill="#050d15"/><circle cx="240" cy="120" r="82" fill="url(#mantle)"/><path fill="url(#crust)" d="M156 140 158 99 172 71 198 48 212 43 215 66 201 89 219 120 231 128 255 158 268 200 245 206 206 199 174 177ZM220 39 252 34 282 46 314 79 322 110 315 164 280 194 267 156 250 137 273 111 258 78 229 75ZM145 86l-7 8 6 5 6-12ZM329 153l8-2-7 9Z"/></svg>' }
  const matches = fx => fx?.svg === effect.svg && !fx.response && !fx.lightSvg
  return {id,effect,matches}
})()
