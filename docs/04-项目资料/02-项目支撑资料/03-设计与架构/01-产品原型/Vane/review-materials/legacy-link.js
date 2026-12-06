'use strict'

const params = new URLSearchParams(location.search)
const target = new URL(params.has('channel') ? '../review-materials/krill.html' : 'settings.html', location.href)
target.search = location.search
location.replace(target.href)
