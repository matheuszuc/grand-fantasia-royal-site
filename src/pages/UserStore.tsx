import { useEffect, useState, type FormEvent, type MouseEvent } from 'react'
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

function onlyDigits(value: string) {
  return value.replace(/\D/g, '')
}

type CpfModalProps = {
  storePackage: StorePackage
  isCreating: boolean
  errorMessage?: string
  onConfirm: (cpf: string) => void
  onClose: () => void
}

// Pede o CPF antes de gerar o Pix conforme a politica de cobranca do projeto.
// O valor nao e armazenado no banco (pendencia futura de LGPD).
function CpfModal({ storePackage, isCreating, errorMessage, onConfirm, onClose }: CpfModalProps) {
  const { t } = useTranslation()
  const [cpf, setCpf] = useState('')
  const [cpfError, setCpfError] = useState<string>()
  const isCpfReady = onlyDigits(cpf).length === 11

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

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const digits = onlyDigits(cpf)

    if (digits.length !== 11) {
      setCpfError(t.store.cpfInvalid)
      return
    }

    setCpfError(undefined)
    onConfirm(digits)
  }

  return (
    <div className="panel-modal-backdrop" onMouseDown={handleBackdropClick} role="presentation">
      <div
        aria-labelledby="cpf-modal-title"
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
        <h2 id="cpf-modal-title">{t.store.cpfTitle}</h2>
        <p>{t.store.cpfDescription}</p>

        <form onSubmit={handleSubmit}>
          <div className="store-pix-copy">
            <label htmlFor="cpf-input">{t.store.cpfLabel}</label>
            <input
              autoFocus
              className="w-full rounded-lg border border-white/20 bg-white px-3 py-3 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-cyan-300"
              id="cpf-input"
              inputMode="numeric"
              maxLength={14}
              onChange={(event) => setCpf(event.target.value)}
              placeholder={t.store.cpfPlaceholder}
              style={{ color: '#0f172a' }}
              type="text"
              value={cpf}
            />
          </div>

          {cpfError && (
            <div className="store-order-status-note store-order-status-error">{cpfError}</div>
          )}

          {!cpfError && errorMessage && (
            <div className="store-order-status-note store-order-status-error">{errorMessage}</div>
          )}

          <div className="store-order-actions">
            <Button onClick={onClose} type="button" variant="secondary">{t.store.cancel}</Button>
            <Button
              className="purchase-cpf-continue"
              disabled={isCreating || !isCpfReady}
              type="submit"
              variant="primary"
            >
              {isCreating ? t.store.generatingPix : t.store.continue}
            </Button>
          </div>
        </form>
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
    <PixPaymentModal
      kicker={t.store.orderCreated}
      onClose={onClose}
      order={order}
      summaryRows={[
        { label: t.store.packageLabel, value: order.order.packageName || storePackage.name },
        { label: t.store.royalCoinLabel, value: `${formatApAmount(apAmount)} Royal Coin` },
        { label: t.store.valueLabel, value: amount },
      ]}
    />
  )
}

function UserStoreContent() {
  const { isAuthenticated, isLoading: isAuthLoading, user } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [packages, setPackages] = useState<StorePackage[]>([])
  const [createdOrderDetails, setCreatedOrderDetails] = useState<CreatedOrderDetails | null>(null)
  const [cpfPackage, setCpfPackage] = useState<StorePackage | null>(null)
  const [creatingPackageCode, setCreatingPackageCode] = useState<string>()
  const [errorMessage, setErrorMessage] = useState<string>()
  // Erro da criacao do pedido, exibido DENTRO do modal de CPF para o usuario poder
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

  // Abre o modal de CPF antes de criar o pedido Pix.
  function handleSelectPackage(storePackage: StorePackage) {
    if (isAuthLoading) return
    if (!isAuthenticated) {
      navigate('/login')
      return
    }
    if (emailNotVerified) return

    setErrorMessage(undefined)
    setCpfPackage(storePackage)
  }

  async function handleCreateOrder(storePackage: StorePackage, cpfCnpj: string) {
    if (emailNotVerified) return

    setCreatedOrderDetails(null)
    setErrorMessage(undefined)
    setOrderErrorMessage(undefined)
    setCreatingPackageCode(storePackage.code)

    try {
      const order = await createPendingOrder(storePackage.code, cpfCnpj)
      setCpfPackage(null)
      setCreatedOrderDetails({ order, storePackage })
    } catch (error) {
      if (error instanceof ApiError && error.code === 'EMAIL_NOT_VERIFIED') {
        setErrorMessage(t.store.emailNotVerified)
        setCpfPackage(null)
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

        {cpfPackage && (
          <CpfModal
            errorMessage={orderErrorMessage}
            isCreating={creatingPackageCode === cpfPackage.code}
            onClose={() => {
              setCpfPackage(null)
              setOrderErrorMessage(undefined)
            }}
            onConfirm={(cpf) => handleCreateOrder(cpfPackage, cpf)}
            storePackage={cpfPackage}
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
