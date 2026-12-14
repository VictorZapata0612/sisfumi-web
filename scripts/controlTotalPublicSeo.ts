import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Plugin, ResolvedConfig } from 'vite'
import { publicOrigin, publicPages, publicPath, readPublicSeo, socialImage } from '../src/data/publicSeo'

const directory = '_ct-public'
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (match) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[match] ?? match)
const snapshotName = (path: string) => path.slice(1).replaceAll('/', '--') + '.html'

function snapshot(html: string, path: string) {
  const seo = readPublicSeo(path)
  const tags = [
    '<title>' + escapeHtml(seo.title) + '</title>',
    '<meta name="description" content="' + escapeHtml(seo.description) + '">',
    '<meta name="robots" content="' + (seo.indexable ? 'index, follow' : 'noindex, follow') + '">',
  ]
  if (seo.indexable) {
    tags.push('<link rel="canonical" href="' + escapeHtml(seo.canonical) + '">')
    const openGraph = { title: seo.title, description: seo.description, type: 'website', image: socialImage, url: seo.canonical }
    for (const [key, value] of Object.entries(openGraph)) tags.push('<meta property="og:' + key + '" content="' + escapeHtml(value) + '">')
  }
  const marker = '<!-- CT_PUBLIC_SEO -->'
  if (!html.includes(marker)) throw new Error('Falta el marcador de SEO público en index.html')
  return html.replace(marker, tags.join('\n    '))
}

export function controlTotalPublicSeo(): Plugin {
  let config: ResolvedConfig
  const outputDir = () => resolve(config.root, config.build.outDir)
  return {
    name: 'control-total-public-seo',
    configResolved(resolved) { config = resolved },
    async writeBundle() {
      const out = outputDir()
      const html = await readFile(resolve(out, 'index.html'), 'utf8')
      const pages = Object.keys(publicPages).filter((path) => path !== '/')
      await mkdir(resolve(out, directory), { recursive: true })
      await Promise.all([
        writeFile(resolve(out, 'index.html'), snapshot(html, '/')),
        writeFile(resolve(out, directory, 'private.html'), snapshot(html, '/login')),
        writeFile(resolve(out, directory, '404.html'), snapshot(html, '/__not-found')),
        ...pages.map((path) => writeFile(resolve(out, directory, snapshotName(path)), snapshot(html, path))),
        writeFile(resolve(out, 'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n'
          + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
          + Object.keys(publicPages).map((path) => '  <url><loc>' + escapeHtml(publicOrigin + path) + '</loc></url>').join('\n')
          + '\n</urlset>\n'),
        writeFile(resolve(out, 'robots.txt'), 'User-agent: *\nAllow: /\nSitemap: ' + publicOrigin + '/sitemap.xml\n'),
      ])
      const htaccess = resolve(out, '.htaccess')
      const rules = pages.map((path) => '  RewriteRule ^' + path.slice(1) + '/?$ ' + directory + '/' + snapshotName(path) + ' [NC,L]')
      const template = await readFile(htaccess, 'utf8')
      if (!template.includes('# CT_PUBLIC_ROUTES')) throw new Error('Falta el marcador de rutas públicas en .htaccess')
      await writeFile(htaccess, template.replace('  # CT_PUBLIC_ROUTES', rules.join('\n')))
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        if ((req.method !== 'GET' && req.method !== 'HEAD') || !req.url || !req.headers.accept?.includes('text/html')) return next()
        const path = publicPath(new URL(req.url, 'http://localhost').pathname)
        if (path === '/' || path.startsWith('/' + directory + '/') || /\.[a-z0-9]+$/i.test(path)) return next()
        const seo = readPublicSeo(path)
        if (seo.indexable || seo.privatePage) {
          req.url = '/' + directory + '/' + (seo.privatePage ? 'private.html' : snapshotName(path))
          res.setHeader('Cache-Control', 'no-store')
          return next()
        }
        void readFile(resolve(outputDir(), directory, '404.html'), 'utf8').then((html) => {
          res.statusCode = 404
          res.setHeader('Content-Type', 'text/html; charset=utf-8')
          res.end(req.method === 'HEAD' ? undefined : html)
        }, next)
      })
    },
  }
}
