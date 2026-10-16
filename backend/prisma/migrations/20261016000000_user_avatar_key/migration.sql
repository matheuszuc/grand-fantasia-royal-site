-- Avatar escolhido pelo jogador no painel (CAP 70). Nulo = sem avatar (exibe iniciais).
ALTER TABLE "users" ADD COLUMN "avatar_key" TEXT;
