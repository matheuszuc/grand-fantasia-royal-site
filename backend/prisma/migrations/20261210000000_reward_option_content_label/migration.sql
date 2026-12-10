-- Nome livre opcional no conteudo exibido da caixa da Escala. Permite listar um item
-- que ainda nao existe no jogo: item_id = 0 com label preenchido. Sem efeito nos dados atuais.
ALTER TABLE "reward_option_contents" ADD COLUMN IF NOT EXISTS "label" TEXT;

-- Antes: item_id > 0. Agora: item_id > 0, ou item_id = 0 somente com nome livre.
ALTER TABLE "reward_option_contents" DROP CONSTRAINT IF EXISTS "reward_option_contents_item_id_check";
ALTER TABLE "reward_option_contents" ADD CONSTRAINT "reward_option_contents_item_id_check"
  CHECK ("item_id" > 0 OR ("item_id" = 0 AND "label" IS NOT NULL AND btrim("label") <> ''));
