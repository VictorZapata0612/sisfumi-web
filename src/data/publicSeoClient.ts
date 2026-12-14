import { readPublicSeo, socialImage } from './publicSeo'

function applyMeta(attribute: 'name' | 'property', key: string, value?: string) {
  let tag = document.head.querySelector<HTMLMetaElement>('meta[' + attribute + '="' + key + '"]')
  if (value === undefined) {
    tag?.remove()
    return
  }
  if (!tag) {
    tag = document.createElement('meta')
    tag.setAttribute(attribute, key)
    document.head.append(tag)
  }
  tag.content = value
}

export function syncPageSeo(path: string) {
  const seo = readPublicSeo(path)
  document.title = seo.title
  applyMeta('name', 'description', seo.description)
  applyMeta('name', 'robots', seo.indexable ? 'index, follow' : 'noindex, follow')
  let canonical = document.head.querySelector<HTMLLinkElement>('[rel="canonical"]')
  if (seo.canonical) {
    if (!canonical) {
      canonical = document.createElement('link')
      canonical.rel = 'canonical'
      document.head.append(canonical)
    }
    canonical.href = seo.canonical
  } else {
    canonical?.remove()
  }
  const graph = { title: seo.title, description: seo.description, type: 'website', image: socialImage, url: seo.canonical }
  for (const [key, value] of Object.entries(graph)) {
    applyMeta('property', 'og:' + key, seo.indexable ? value : undefined)
  }
}
