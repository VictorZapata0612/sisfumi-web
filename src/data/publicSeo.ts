export const publicOrigin = 'https://controltotalyph.com'
export const socialImage = publicOrigin + '/images/hero-poster.webp'

export const publicPages: Record<string, { title: string; description: string }> = {
  '/': { title: 'Control Total & P.H. | Control de plagas en Cali', description: 'Manejo integral de plagas, desratización, desinfección y lavado de tanques para hogares y empresas. Solicita una inspección.' },
  '/servicios': { title: 'Servicios de control de plagas | Control Total & P.H.', description: 'Consulta los servicios de control de plagas, desratización, desinfección de ambientes y lavado de tanques de Control Total & P.H.' },
  '/servicios/manejo-integral-de-plagas': { title: 'Manejo integral de plagas | Control Total & P.H.', description: 'Inspección, prevención y seguimiento para identificar y controlar plagas en hogares, comercios y empresas.' },
  '/servicios/desratizacion': { title: 'Desratización y control de roedores | Control Total & P.H.', description: 'Inspección de accesos y señales de roedores, medidas de control y recomendaciones de exclusión.' },
  '/servicios/desinfeccion': { title: 'Desinfección de ambientes | Control Total & P.H.', description: 'Conoce el servicio de desinfección y cómo se define el alcance según el uso del espacio y las superficies.' },
  '/servicios/lavado-de-tanques': { title: 'Lavado de tanques y control de larvas | Control Total & P.H.', description: 'Limpieza y desinfección de tanques de almacenamiento y recomendaciones de mantenimiento.' },
  '/sobre-nosotros': { title: 'Sobre nosotros | Control Total & P.H.', description: 'Conoce a Control Total & P.H. y su trabajo en control de plagas y saneamiento para hogares y empresas.' },
  '/contacto': { title: 'Contacto y cotización | Control Total & P.H.', description: 'Consulta nuestros canales y horarios de atención o prepara una cotización para continuar por WhatsApp.' },
  '/politicas-de-privacidad': { title: 'Política de privacidad | Control Total & P.H.', description: 'Consulta la política de tratamiento de datos y los canales de contacto de Control Total & P.H.' },
  '/terminos-y-condiciones': { title: 'Términos y condiciones | Control Total & P.H.', description: 'Consulta los términos y condiciones del sitio web de Control Total & P.H.' },
}

export function publicPath(path: string) {
  const normalized = path.toLowerCase().replace(/\/+$/, '') || '/'
  return normalized === '/index.html' ? '/' : normalized
}

export function readPublicSeo(rawPath: string) {
  const path = publicPath(rawPath)
  const privatePage = path === '/login' || path === '/dashboard' || path.startsWith('/dashboard/')
  if (Object.prototype.hasOwnProperty.call(publicPages, path)) {
    const page = publicPages[path]!
    return { ...page, canonical: publicOrigin + path, indexable: true, privatePage }
  }
  return {
    title: privatePage ? 'Acceso interno | SisFumi' : 'Página no encontrada | Control Total & P.H.',
    description: privatePage ? 'Acceso al sistema SisFumi.' : 'El enlace no corresponde a una página de Control Total & P.H.',
    canonical: '',
    indexable: false,
    privatePage,
  }
}
