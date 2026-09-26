import { useEffect, useState, type MouseEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import { ContextBackLink } from '../components/navigation'
import { useAuth } from '../contexts/AuthContext'
import { useTranslation } from '../i18n'
import { formatApAmount, formatCurrencyFromCents } from '../data/storePackages'
import {
  createPendingOrder,
  listStorePackages,
  type CreateOrderResponse,
  type StorePackage,
} from '../features/store/services/storeApi'
import { authApi } from '../features/auth/services/authApi'
import StorePackageCard from '../features/user-panel/components/StorePackageCard'
import PixPaymentModal from '../features/store/components/PixPaymentModal'
import PurchaseErrorBoundary from '../features/store/components/PurchaseErrorBoundary'
import { createOrderResponseSchema, invalidOrderMessage } from '../features/store/services/orderResponse'
import AuthenticatedLayout from '../layouts/AuthenticatedLayout'
import { ApiError, ApiTimeoutError, getApiErrorMessage } from '../services/api'

type CreatedOrderDetails = {
  order: CreateOrderResponse
  storePackage: StorePackage
}

type PurchaseConfirmationModalProps = {
  storePackage: StorePackage
  isCreating: boolean
  errorMessage?: string
  onConfirm: () => void
  onClose: () => void
}

// Mantem a confirmacao de pacote e valor antes de gerar o Pix, sem dados pessoais.
function PurchaseConfirmationModal({ storePackage, isCreating, errorMessage, onConfirm, onClose }: PurchaseConfirmationModalProps) {
  const { t } = useTranslation()

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  function handleBackdropClick(event: MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) {
      onClose()
    }
  }

  return (
    <div className="panel-modal-backdrop" onMouseDown={handleBackdropClick} role="presentation">
      <div
        aria-labelledby="purchase-confirmation-title"
        aria-modal="true"
        className="panel-modal store-order-modal"
        role="dialog"
      >
        <button
          aria-label="Fechar"
          className="panel-modal-close"
          onClick={onClose}
          type="button"
        >
          <i className="bx bx-x" aria-hidden="true" />
        </button>

        <p className="panel-card-kicker">{`${formatApAmount(storePackage.apAmount)} Royal Coin`}</p>
        <h2 id="purchase-confirmation-title">{t.store.purchaseConfirmationTitle}</h2>
        <p>{t.store.purchaseConfirmationDescription}</p>

        <div>
          {errorMessage && (
            <div className="store-order-status-note store-order-status-error">{errorMessage}</div>
          )}

          <div className="store-order-actions">
            <Button onClick={onClose} type="button" variant="secondary">{t.store.cancel}</Button>
            <Button
              className="purchase-confirmation-continue"
              disabled={isCreating}
              onClick={onConfirm}
              type="button"
              variant="primary"
            >
              {isCreating ? t.store.generatingPix : t.store.continue}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

type PendingOrderModalProps = {
  details: CreatedOrderDetails
  onClose: () => void
}

export function PendingOrderModal({ details, onClose }: PendingOrderModalProps) {
  const { t } = useTranslation()
  const { order, storePackage } = details
  if (!createOrderResponseSchema.safeParse(order).success) {
    return <Alert tone="error">{invalidOrderMessage}<Button onClick={onClose}>Fechar</Button></Alert>
  }
  const apAmount = order.order?.rewardAmount ?? storePackage.apAmount
  const amount = formatCurrencyFromCents(order.order.amountCents, order.order.currency)

  return (
    <><div className="mb-3">{order.reusedExistingCharge ? 'Você já possui uma cobrança Pix ativa para este pacote. Reabrimos a cobrança existente.' : ''}</div><PixPaymentModal
      kicker={t.store.orderCreated}
      onClose={onClose}
      order={order}
      summaryRows={[
        { label: t.store.packageLabel, value: order.order.packageName || storePackage.name },
        { label: t.store.royalCoinLabel, value: `${formatApAmount(apAmount)} Royal Coin` },
        { label: t.store.valueLabel, value: amount },
      ]}
    /></>
  )
}

function UserStoreContent() {
  const { isAuthenticated, isLoading: isAuthLoading, user } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [packages, setPackages] = useState<StorePackage[]>([])
  const [createdOrderDetails, setCreatedOrderDetails] = useState<CreatedOrderDetails | null>(null)
  const [selectedPackage, setSelectedPackage] = useState<StorePackage | null>(null)
  const [creatingPackageCode, setCreatingPackageCode] = useState<string>()
  const [errorMessage, setErrorMessage] = useState<string>()
  // Erro da criacao do pedido, exibido dentro da confirmacao para o usuario poder
  // tentar de novo no mesmo lugar (o errorMessage da pagina fica atras do modal).
  const [orderErrorMessage, setOrderErrorMessage] = useState<string>()
  const [isLoading, setIsLoading] = useState(true)
  const [isResendingVerification, setIsResendingVerification] = useState(false)
  const [resendMessage, setResendMessage] = useState<string>()

  const isPanelRoute = location.pathname.startsWith('/painel') || location.pathname.startsWith('/dashboard')
  const emailNotVerified = isAuthenticated && user !== null && user.emailVerified === false

  async function loadPackages() {
    setErrorMessage(undefined)
    setIsLoading(true)

    try {
      const nextPackages = await listStorePackages()
      setPackages(nextPackages)
    } catch {
      setErrorMessage(t.store.loadError)
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    loadPackages()
  }, [])

  async function handleResendVerification() {
    if (!user?.email) return
    setIsResendingVerification(true)
    setResendMessage(undefined)

    try {
      const result = await authApi.resendVerification(user.email)
      setResendMessage(result.message)
      navigate('/verify-email', { state: { email: user.email, retryAfterSeconds: result.retryAfterSeconds } })
    } catch (error) {
      if (error instanceof ApiError) {
        setResendMessage(getApiErrorMessage(error))
      }
    } finally {
      setIsResendingVerification(false)
    }
  }

  // Confirma pacote e valor antes de criar o pedido Pix, sem coletar dados pessoais.
  function handleSelectPackage(storePackage: StorePackage) {
    if (isAuthLoading) return
    if (!isAuthenticated) {
      navigate('/login')
      return
    }
    if (emailNotVerified) return

    setErrorMessage(undefined)
    setSelectedPackage(storePackage)
  }

  async function handleCreateOrder(storePackage: StorePackage) {
    if (emailNotVerified) return

    setCreatedOrderDetails(null)
    setErrorMessage(undefined)
    setOrderErrorMessage(undefined)
    setCreatingPackageCode(storePackage.code)

    try {
      const order = await createPendingOrder(storePackage.code)
      setSelectedPackage(null)
      setCreatedOrderDetails({ order, storePackage })
    } catch (error) {
      if (error instanceof ApiError && error.code === 'EMAIL_NOT_VERIFIED') {
        setErrorMessage(t.store.emailNotVerified)
        setSelectedPackage(null)
      } else if (error instanceof ApiError && error.code === 'INVALID_ORDER_RESPONSE') {
        setOrderErrorMessage(error.message)
      } else if (error instanceof ApiTimeoutError) {
        // Timeout do frontend: mantem o modal aberto com mensagem clara para retry.
        // Um novo clique reaproveita o pedido pendente sem cobranca (Opcao B no backend).
        setOrderErrorMessage(error.message)
      } else {
        setOrderErrorMessage(t.store.createError)
      }
    } finally {
      setCreatingPackageCode(undefined)
    }
  }

  const content = (
    <main className={isPanelRoute ? 'panel-main' : 'panel-main public-panel-page'}>
      {!isPanelRoute && (
        <section className="panel-hero">
          <ContextBackLink />
          <p className="panel-hero-kicker">{t.store.kicker}</p>
          <h1>{t.store.title}</h1>
          <p>{t.store.subtitle}</p>
        </section>
      )}

        {emailNotVerified && (
          <div className="mb-5">
            <Alert tone="error">
              <span>{t.store.emailNotVerified}</span>
              <Link className="underline ml-2" to="/verify-email" state={{ email: user?.email }}>Digitar código de verificação</Link>
              {' '}
              <button
                className="underline font-semibold hover:opacity-80 ml-2"
                disabled={isResendingVerification}
                onClick={handleResendVerification}
                type="button"
              >
                {isResendingVerification ? '...' : t.store.resendVerification}
              </button>
            </Alert>
            {resendMessage && (
              <div className="mt-2">
                <Alert tone="success">{resendMessage}</Alert>
              </div>
            )}
          </div>
        )}

        {errorMessage && (
          <div className="mb-5">
            <Alert tone="error">{errorMessage}</Alert>
          </div>
        )}

        {isLoading ? (
          <div className="panel-state" role="status">
            {t.store.loading}
          </div>
        ) : packages.length > 0 ? (
          <section className="store-grid" aria-label={t.store.kicker}>
            {packages.map((storePackage) => (
              <StorePackageCard
                disabled={emailNotVerified || isAuthLoading}
                isCreating={creatingPackageCode === storePackage.code}
                key={storePackage.code}
                onSelect={handleSelectPackage}
                storePackage={storePackage}
              />
            ))}
          </section>
        ) : (
          <div className="panel-state">
            {t.store.noPackages}
          </div>
        )}

        {!isLoading && errorMessage && (
          <Button className="mt-5" onClick={loadPackages} variant="secondary">
            {t.store.retry}
          </Button>
        )}

        {selectedPackage && (
          <PurchaseConfirmationModal
            errorMessage={orderErrorMessage}
            isCreating={creatingPackageCode === selectedPackage.code}
            onClose={() => {
              setSelectedPackage(null)
              setOrderErrorMessage(undefined)
            }}
            onConfirm={() => handleCreateOrder(selectedPackage)}
            storePackage={selectedPackage}
          />
        )}

        {createdOrderDetails && (
          <PendingOrderModal
            details={createdOrderDetails}
            onClose={() => setCreatedOrderDetails(null)}
          />
        )}
    </main>
  )

  if (isPanelRoute) {
    return <AuthenticatedLayout subtitle="">{content}</AuthenticatedLayout>
  }

  return content
}

export default function UserStore() {
  return <PurchaseErrorBoundary><UserStoreContent /></PurchaseErrorBoundary>
}
