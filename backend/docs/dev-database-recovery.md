# Banco local de desenvolvimento

`prisma migrate reset` apaga todos os dados do banco apontado por `DATABASE_URL`.
As migrations recriam o schema, mas configuracoes administrativas e catalogos
importados so voltam se os seeds/importadores forem executados novamente.

Antes de qualquer operacao destrutiva, crie um backup:

```powershell
npm.cmd run db:backup:dev
```

O comando usa `DATABASE_URL` do ambiente/backend `.env` e grava um arquivo
timestampado em `backend/backups/`. Ele nao hardcoda senha. Se preferir chamar o
PostgreSQL diretamente, use o mesmo cuidado:

```powershell
pg_dump --format=custom --file .\backups\grand_fantasia_royal_dev.dump $env:DATABASE_URL
```

Para restaurar um dump custom:

```powershell
pg_restore --clean --if-exists --dbname $env:DATABASE_URL .\backups\grand_fantasia_royal_dev.dump
```

Depois de resetar um ambiente local, restaure os dados de apoio:

```powershell
npm.cmd run items:import
npm.cmd run daily-login:seed
```

O importador da Wiki usa os arquivos oficiais em `game-data/ini`:
`C_Item.ini`, `C_ItemMall.ini`, `T_Item.ini` e `T_ItemMall.ini`. Ele e
idempotente e atualiza registros existentes.

O seed do Login Diario cria a temporada mensal e os 30 dias, usando o item
oficial atual `48906`. Ele nao altera claims ou entregas historicas.

O Passe de Batalha nao recria itemIds administrativos automaticamente. Se
`battle_pass_rewards` estiver vazio depois de um reset e nao houver backup, a
A Life Admin Tool Royal em Node/Electron deve exibir a temporada vazia para recadastro manual dos 25
niveis FREE e 25 PREMIUM. Nao use IDs de preview como dados reais.
