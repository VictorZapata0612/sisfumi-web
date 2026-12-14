export interface PublicCaseEvidence {
  id: string
  title: string
  situation: string
  intervention: string
  outcome: string
  approvedForPublic: boolean
  photo: { src: string; alt: string; width: number; height: number }
  report?: { src: string; approvedAnonymizedCopy: boolean }
}

// Mantener vacío hasta contar con permiso de publicación, foto real y respaldo del resultado.
// Nunca guardar informes privados en public/. Incorporar únicamente la copia ya anonimizada
// y autorizada (incluyendo metadatos, fotos, nombres, direcciones y referencias).
const evidence: readonly PublicCaseEvidence[] = []

const publicPhoto = /^\/evidencia-publica\/[a-z0-9-]+\.(?:webp|jpg|png)$/i
const publicPdf = /^\/evidencia-publica\/[a-z0-9-]+\.pdf$/i

export function publishedEvidence(items: readonly PublicCaseEvidence[] = evidence) {
  return items
    .filter((item) => item.approvedForPublic && publicPhoto.test(item.photo.src)
      && item.photo.width > 0 && item.photo.height > 0
      && [item.id, item.title, item.situation, item.intervention, item.outcome, item.photo.alt]
        .every((part) => part.trim().length > 0))
    .map((item) => ({
      ...item,
      reportUrl: item.report?.approvedAnonymizedCopy && publicPdf.test(item.report.src)
        ? item.report.src
        : undefined,
    }))
}
