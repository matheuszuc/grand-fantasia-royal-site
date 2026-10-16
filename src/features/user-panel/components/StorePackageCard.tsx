import Button from '../../../components/ui/Button'
import Card from '../../../components/ui/Card'
import { useTranslation } from '../../../i18n'
import { describeStorePackageAmount } from '../../../data/storePackages'
import type { StorePackage } from '../../store/services/storeApi'

type StorePackageCardProps = {
  disabled?: boolean
  isCreating?: boolean
  storePackage: StorePackage
  onSelect: (storePackage: StorePackage) => void
}

export default function StorePackageCard({
  disabled = false,
  isCreating = false,
  storePackage,
  onSelect,
}: StorePackageCardProps) {
  const { t } = useTranslation()
  const amount = describeStorePackageAmount(
    storePackage.apAmount,
    storePackage.bonusAmount,
    t.store.bonusLabel,
  )

  return (
    <Card className="store-package-card relative overflow-hidden">
      {storePackage.badge && (
        <span className="store-package-badge">{storePackage.badge}</span>
      )}

      <span className="store-package-crown" aria-hidden="true">♛</span>
      <strong className="store-package-amount">{((amount.hasBonus ? amount.baseText : amount.text) ?? '').replace(' Royal Coin', '')}</strong>
      <span className="store-package-unit">Royal Coin</span>
      <span className="store-package-bonus-slot">
        {amount.hasBonus && <span className="store-package-bonus">{amount.bonusText}</span>}
      </span>
      <p className="store-package-price">{storePackage.formattedPrice}</p>

      <Button
        className="store-buy-button w-full"
        disabled={isCreating || disabled}
        onClick={() => onSelect(storePackage)}
        variant="primary"
      >
        <i className="bx bx-cart-add text-xl" aria-hidden="true" />
        {isCreating ? t.store.buying : t.store.buy}
      </Button>
    </Card>
  )
}
