const officialOrigins = ['inspection', 'quote', 'floating', 'footer'] as const
type WhatsAppOrigin = (typeof officialOrigins)[number]

// Hook para QA o futura medición aprobada. No transmite ni almacena datos.
export function recordWhatsAppOrigin(origin: WhatsAppOrigin) {
  if (!officialOrigins.includes(origin)) return
  window.dispatchEvent(new CustomEvent('control-total:whatsapp-click', { detail: { origin } }))
}
