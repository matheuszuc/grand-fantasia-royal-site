-- Atualiza o pacote mais barato da loja (antes: R$ 1,00 / 100 Royal Coin -> code ap_100).
-- Novo valor: R$ 10,00 (1000 centavos) e 1.000 Royal Coin.
-- Preserva id/code do pacote existente e nao altera os demais pacotes.
UPDATE "store_packages"
SET "price_cents" = 1000,
    "up_amount" = 1000,
    "name" = '1.000 Royal Coin',
    "currency" = 'BRL',
    "is_active" = true,
    "updated_at" = CURRENT_TIMESTAMP
WHERE "id" = '00000000-0000-0000-0000-000000000101'::uuid
  AND "code" = 'ap_100';
