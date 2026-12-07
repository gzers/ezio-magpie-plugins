"use strict"

// Older preview bookmarks forward their fixture and filter to the shared board.
const current = new URL('board.html', location.href)
current.search = location.search
current.searchParams.delete('detail')
current.searchParams.delete('design')
current.searchParams.delete('v')
location.replace(current.href)
