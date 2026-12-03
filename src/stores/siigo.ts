import { ref } from 'vue'
import { defineStore } from 'pinia'
import { httpsCallable } from 'firebase/functions'
import { functions } from '@/firebase/config'

export interface SiigoPortfolioClient {
  clientName: string
  clientNames?: string[]
  identification: string
  branchOffice: number
  openBalance: number
  overdueBalance: number
}

export interface SiigoPortfolioSummary {
  zone: string
  linkedCustomers: number
  processedCustomers: number
  invoiceCount: number
  openInvoiceCount: number
  overdueInvoiceCount: number
  paidInvoiceCount: number
  unknownBalanceInvoiceCount: number
  unknownOverdueInvoiceCount?: number
  totalOpenBalance: number
  totalOverdueBalance: number
  clientsWithOverdueBalance: number
  topOverdueClients: SiigoPortfolioClient[]
  updatedAt: string
  cached: boolean
  complete: boolean
  finished: boolean
  nextOffset: number
  partial: boolean
  truncatedCustomers: number
  multiPageCustomers: number
  failedCustomers: number
}

export const useSiigoStore = defineStore('siigo', () => {
  const portfolio = ref<SiigoPortfolioSummary | null>(null)
  const portfolioLoading = ref(false)
  const portfolioError = ref('')
  let portfolioScope = ''
  let portfolioLoadedAt = 0
  let activeScope = ''
  let activeRequest: Promise<void> | undefined

  async function fetchPortfolio(options: { zone?: string; forceRefresh?: boolean } = {}) {
    const zone = options.zone || ''
    const scope = zone || 'Todos'
    if (activeRequest) {
      if (activeScope === scope) return activeRequest
      const pending = activeRequest
      await pending
      return fetchPortfolio(options)
    }
    if (!options.forceRefresh && portfolio.value?.complete && portfolio.value?.zone === scope && portfolioScope === scope && Date.now() - portfolioLoadedAt < 10 * 60 * 1000) return
    portfolioLoading.value = true
    portfolioError.value = ''
    activeScope = scope
    const request = (async () => {
      try {
        const call = httpsCallable<{ zone?: string; forceRefresh?: boolean }, SiigoPortfolioSummary>(functions, 'getSiigoPortfolioSummary')
        let refresh = options.forceRefresh
        let result: Awaited<ReturnType<typeof call>>
        do {
          result = await call({ zone: zone || undefined, forceRefresh: refresh })
          portfolio.value = result.data
          refresh = false
        } while (!(result.data.finished ?? result.data.complete))
        portfolioScope = scope
        portfolioLoadedAt = Date.now()
      } catch (error) {
        portfolioError.value = error instanceof Error ? error.message : 'No se pudo consultar la cartera de Siigo.'
      }
    })()
    activeRequest = request
    void request.then(() => {
      if (activeRequest === request) {
        portfolioLoading.value = false
        activeRequest = undefined
        activeScope = ''
      }
    })
    return request
  }

  return { portfolio, portfolioLoading, portfolioError, fetchPortfolio }
})
