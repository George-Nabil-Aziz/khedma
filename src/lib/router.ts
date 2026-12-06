import { useSyncExternalStore } from 'react'

// Hash routes (#/sync, #/child/<id>) work on any static host and inside the installed PWA.
export type Route =
  | { name: 'list' }
  | { name: 'new' }
  | { name: 'child'; id: string } // #/child/<id>: read only
  | { name: 'edit'; id: string } // #/child/<id>/edit
  | { name: 'sync' }
  | { name: 'fields' }
  | { name: 'attendance' }
  | { name: 'audit' }
  | { name: 'share' }
  | { name: 'users' }
  | { name: 'classes' }
  | { name: 'profile' }
  | { name: 'settings' }
  | { name: 'trips' }
  | { name: 'install' }
  | { name: 'help' }
  | { name: 'notifications' }
  | { name: 'days' }
  | { name: 'export' }
  | { name: 'trip'; id: string }
  | { name: 'masses' }
  | { name: 'mass-names' }
  | { name: 'mass-servants' }
  | { name: 'mass-children' }
  | { name: 'outings' }
  | { name: 'outing'; id: string } // #/outing/<id>: one day
  | { name: 'outings-stats' }
  | { name: 'outings-tags' }
  | { name: 'outings-periods' }
  | { name: 'outings-import' }
  | { name: 'mass-services' }
  | { name: 'mass-kinds' }
  | { name: 'mass'; id: string } // #/mass/<id>

const STATIC = ['new', 'sync', 'fields', 'attendance', 'audit', 'share', 'users', 'classes', 'profile', 'settings', 'trips', 'install', 'help', 'notifications', 'days', 'export', 'masses', 'mass-names', 'mass-servants', 'mass-children', 'outings', 'outings-stats', 'outings-tags', 'outings-periods', 'outings-import', 'mass-services', 'mass-kinds'] as const

export type Path = '/' | `/${(typeof STATIC)[number]}` | `/child/${string}` | `/trip/${string}` | `/mass/${string}` | `/outing/${string}`

function parse(hash: string): Route {
  const path = hash.replace(/^#\/?/, '')
  const fixed = STATIC.find(s => s === path)
  if (fixed) return { name: fixed } as Route // (a union this long is too big for TS to check)
  const m = path.match(/^child\/([\w-]+)(\/edit)?$/)
  if (m) return { name: m[2] ? 'edit' : 'child', id: m[1] }
  const trip = path.match(/^trip\/([\w-]+)$/)
  if (trip) return { name: 'trip', id: trip[1] }
  const mass = path.match(/^mass\/([\w-]+)$/)
  if (mass) return { name: 'mass', id: mass[1] }
  return { name: 'list' }
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(
    l => {
      window.addEventListener('hashchange', l)
      return () => window.removeEventListener('hashchange', l)
    },
    () => location.hash,
  )
  return parse(hash)
}

export function go(path: Path) {
  location.hash = path
}
