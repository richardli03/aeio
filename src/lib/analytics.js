import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { collections, findEntry } from './content'

const SITE = 'richard is aeio'

// count.js loads async and may arrive after the first render, or never if it is
// blocked. Hold the hit until it is there.
function count(vars) {
  if (window.goatcounter?.count) {
    window.goatcounter.count(vars)
    return
  }
  document
    .querySelector('script[data-goatcounter]')
    ?.addEventListener('load', () => window.goatcounter.count(vars), { once: true })
}

// A tab opened in the background is not a view until someone looks at it.
function countWhenVisible(vars) {
  if (document.visibilityState === 'visible') {
    count(vars)
    return undefined
  }
  const onChange = () => {
    if (document.visibilityState !== 'visible') return
    document.removeEventListener('visibilitychange', onChange)
    count(vars)
  }
  document.addEventListener('visibilitychange', onChange)
  return () => document.removeEventListener('visibilitychange', onChange)
}

// Titles the tab and counts one pageview per real page. '/' and unknown paths
// redirect, so only the page they land on is counted.
export function usePageviews() {
  const { pathname } = useLocation()
  useEffect(() => {
    const [section, slug] = pathname.split('/').filter(Boolean)
    const entry = slug && findEntry(section, slug)
    if (!collections[section] || (slug && !entry)) return undefined

    const title = entry ? entry.title : section
    document.title = `${title} | ${SITE}`
    return countWhenVisible({
      path: entry ? `/${section}/${slug}` : `/${section}`,
      title,
    })
  }, [pathname])
}

// GoatCounter event names must not start with '/'.
export function countEvent(action, entry) {
  count({ path: `${action}-${entry.slug}`, title: `${action}: ${entry.title}`, event: true })
}
