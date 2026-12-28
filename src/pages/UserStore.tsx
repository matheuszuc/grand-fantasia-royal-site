import { useSeason } from '../components/seasonal/SeasonProvider'
import { useRewardScale } from '../contexts/RewardScaleContext'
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
  previewCoupon,
  type CouponPreview,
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
  onConfirm: (couponCode?: string) => void
  onClose: () => void
}

type StoreTranslations = ReturnType<typeof useTranslation>['t']['store']

// Traduz os codigos de erro de cupom do backend; nenhum valor e calculado aqui.
export function getCouponErrorMessage(error: unknown, t: StoreTranslations): string | undefined {
  if (!(error instanceof ApiError)) return undefined
  switch (error.code) {
    case 'COUPON_INVALID': return t.couponInvalid
    case 'COUPON_EXPIRED': return t.couponExpired
    case 'COUPON_INACTIVE': return t.couponInactive
    case 'COUPON_ALREADY_USED': return t.couponAlreadyUsed
    case 'COUPON_IN_USE': return t.couponInUse
    case 'COUPON_NOT_APPLICABLE': return t.couponNotApplicable
    case 'RATE_LIMITED': return t.couponRateLimited
    default: return undefined
  }
}

// Mantem a confirmacao de pacote e valor antes de gerar o Pix, sem dados pessoais.
function PurchaseConfirmationModal({ storePackage, isCreating, errorMessage, onConfirm, onClose }: PurchaseConfirmationModalProps) {
  const { t } = useTranslation()
  const [couponInput, setCouponInput] = useState('')
  const [coupon, setCoupon] = useState<CouponPreview | null>(null)
  const [couponError, setCouponError] = useState<string>()
  const [isApplyingCoupon, setIsApplyingCoupon] = useState(false)

  async function handleApplyCoupon() {
    const code = couponInput.trim()
    if (!code || isApplyingCoupon) return
    setIsApplyingCoupon(true)
    setCouponError(undefined)
    setCoupon(null)
    try {
      setCoupon(await previewCoupon(storePackage.code, code))
    } catch (error) {
      setCouponError(getCouponErrorMessage(error, t.store) ?? t.store.couponError)
    } finally {
      setIsApplyingCoupon(false)
    }
  }

  function handleRemoveCoupon() {
    setCoupon(null)
    setCouponInput('')
    setCouponError(undefined)
  }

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

        <div className="store-coupon">
          <label className="store-coupon-label" htmlFor="store-coupon-input">{t.store.couponLabel}</label>
          <div className="store-coupon-row">
            <input
              autoComplete="off"
              className="store-coupon-input"
              disabled={Boolean(coupon) || isApplyingCoupon || isCreating}
              id="store-coupon-input"
              maxLength={40}
              onChange={(event) => { setCouponInput(event.target.value); setCouponError(undefined) }}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void handleApplyCoupon() } }}
              placeholder={t.store.couponPlaceholder}
              value={couponInput}
            />
            {coupon ? (
              <Button disabled={isCreating} onClick={handleRemoveCoupon} type="button" variant="secondary">{t.store.couponRemove}</Button>
            ) : (
              <Button disabled={!couponInput.trim() || isApplyingCoupon || isCreating} onClick={() => void handleApplyCoupon()} type="button" variant="secondary">
                {isApplyingCoupon ? t.store.couponApplying : t.store.couponApply}
              </Button>
            )}
          </div>
          {couponError && <div className="store-order-status-note store-order-status-error" role="alert">{couponError}</div>}
        </div>

        <dl className="store-coupon-summary">
          {coupon ? (
            <>
              <div><dt>{t.store.couponOriginalPrice}</dt><dd><s>{formatCurrencyFromCents(coupon.originalAmountCents, coupon.currency)}</s></dd></div>
              <div><dt>{`${t.store.couponDiscount} (${coupon.couponCode} -${coupon.discountPercent}%)`}</dt><dd>{`- ${formatCurrencyFromCents(coupon.discountCents, coupon.currency)}`}</dd></div>
              <div className="store-coupon-final"><dt>{t.store.couponFinalPrice}</dt><dd>{formatCurrencyFromCents(coupon.amountCents, coupon.currency)}</dd></div>
            </>
          ) : (
            <div className="store-coupon-final"><dt>{t.store.valueLabel}</dt><dd>{storePackage.formattedPrice}</dd></div>
          )}
        </dl>

        <div>
          {errorMessage && (
            <div className="store-order-status-note store-order-status-error">{errorMessage}</div>
          )}

          <div className="store-order-actions">
            <Button onClick={onClose} type="button" variant="secondary">{t.store.cancel}</Button>
            <Button
              className="purchase-confirmation-continue"
              disabled={isCreating}
              onClick={() => onConfirm(coupon?.couponCode)}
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
  const discountCents = order.order.discountCents ?? 0
  const originalAmountCents = order.order.originalAmountCents ?? null

  return (
    <>{order.reusedExistingCharge === true && <div className="mb-3">{t.store.reusedExistingCharge}</div>}<PixPaymentModal
      kicker={t.store.orderCreated}
      onClose={onClose}
      order={order}
      summaryRows={[
        { label: t.store.packageLabel, value: order.order.packageName || storePackage.name },
        { label: t.store.royalCoinLabel, value: `${formatApAmount(apAmount)} Royal Coin` },
        ...(discountCents > 0 && originalAmountCents
          ? [
              { label: t.store.couponOriginalPrice, value: formatCurrencyFromCents(originalAmountCents, order.order.currency) },
              { label: t.store.couponDiscount, value: `- ${formatCurrencyFromCents(discountCents, order.order.currency)}` },
            ]
          : []),
        { label: t.store.valueLabel, value: amount },
      ]}
    /></>
  )
}

function UserStoreContent() {
  const royal = useSeason() === 'royal-2027'
  const { isEnabled: scaleEnabled } = useRewardScale()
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

  async function handleCreateOrder(storePackage: StorePackage, couponCode?: string) {
    if (emailNotVerified) return

    setCreatedOrderDetails(null)
    setErrorMessage(undefined)
    setOrderErrorMessage(undefined)
    setCreatingPackageCode(storePackage.code)

    try {
      const order = await createPendingOrder(storePackage.code, couponCode)
      setSelectedPackage(null)
      setCreatedOrderDetails({ order, storePackage })
    } catch (error) {
      if (error instanceof ApiError && error.code === 'EMAIL_NOT_VERIFIED') {
        setErrorMessage(t.store.emailNotVerified)
        setSelectedPackage(null)
      } else if (couponCode && getCouponErrorMessage(error, t.store)) {
        // Cupom recusado na criacao: nenhum pedido foi criado e o preco cheio nao e aplicado.
        setOrderErrorMessage(getCouponErrorMessage(error, t.store))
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

        {royal && isPanelRoute && <p className="mb-4">{t.panel.dashboard.storeDescription}</p>}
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

        {royal && scaleEnabled && packages.length > 0 && (
          <Link className="r27-scale-link" to="/painel/escala">
            <i className="bx bx-gift" aria-hidden="true" />{t.rewards.scaleTitle}
            <i className="bx bx-right-arrow-alt" aria-hidden="true" />
          </Link>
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
            onConfirm={(couponCode) => handleCreateOrder(selectedPackage, couponCode)}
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
