# IP do cliente: Cloudflare → Nginx → Fastify

Esta é a configuração proposta para `gfroyal.com` e `www.gfroyal.com`. Prepare-a enquanto o backend estiver desligado; a ativação e os testes operacionais ficam para uma janela controlada no lançamento. Não aplique este exemplo sem conferir todos os `server` e `location` efetivos da VPS.

## Fronteiras de confiança

- Cloudflare fornece o IP observado do visitante. O Nginx só interpreta `CF-Connecting-IP` quando o **par TCP** pertence a uma faixa oficial Cloudflare definida por `set_real_ip_from`.
- Nginx substitui `X-Forwarded-For` por `$remote_addr` **após** o módulo realip ter validado a Cloudflare. Não use `$proxy_add_x_forwarded_for`: ele preserva valores anteriores, inclusive os enviados pelo visitante.
- Fastify confia somente no par local Nginx → backend: `TRUSTED_PROXY_CIDRS=127.0.0.1/32,::1/128`. O Fastify não deve confiar diretamente em faixas Cloudflare quando a conexão chega do Nginx local. `trustProxy: true` não é aceitável.
- A porta 3333 deve escutar somente em loopback e não estar publicada na internet. Processos locais com acesso à porta podem apresentar `X-Forwarded-For` ao Fastify; revise isolamento e permissões da VPS se houver usuários ou serviços locais não confiáveis.

## Modelo de Nginx

No contexto `http`, crie um arquivo incluído com **somente** `set_real_ip_from` para as faixas oficiais IPv4 e IPv6 da Cloudflare. Compare as listas com [ips-v4](https://www.cloudflare.com/ips-v4) e [ips-v6](https://www.cloudflare.com/ips-v6) antes de cada atualização; faça uma atualização revisada e atômica, com `nginx -t` antes do reload. Não inclua `0.0.0.0/0`, `::/0`, redes privadas genéricas nem loopback. Não confie em cabeçalhos Cloudflare vindos de conexões diretas.

```nginx
# Contexto http; o arquivo deve conter apenas set_real_ip_from das faixas Cloudflare.
include /etc/nginx/snippets/cloudflare-real-ip-ranges.conf;
real_ip_header CF-Connecting-IP;
real_ip_recursive off;
```

Em **cada** `location` que tenha `proxy_pass http://127.0.0.1:3333`, aplique o mesmo snippet de cabeçalhos. Uma inclusão compartilhada reduz divergências entre `/api/`, `/auth/`, `/admin/`, `/webhooks/` e qualquer outra rota real. A diretiva `proxy_set_header` herdada de um nível superior deixa de ser herdada se houver outra `proxy_set_header` no `location`; confira a configuração efetiva com `nginx -T`.

```nginx
# Exemplo de snippet incluído dentro de todos os locations do backend.
proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $remote_addr;
proxy_set_header X-Forwarded-Proto $scheme;
# Nao encaminhar um CF-Connecting-IP bruto ao backend.
proxy_set_header CF-Connecting-IP "";
```

Preserve as regras existentes de TLS, roteamento, timeout e demais cabeçalhos necessários. Se uma requisição alcançar o Nginx diretamente, fora das faixas Cloudflare, o módulo realip mantém o endereço TCP do visitante em `$remote_addr`; cabeçalhos `CF-Connecting-IP`, `X-Real-IP` e `X-Forwarded-For` fornecidos por ele não alteram o IP encaminhado ao Fastify. O ideal é restringir 80/443 às faixas Cloudflare no firewall **sem tocar SSH ou portas administrativas**, mas isso requer uma decisão operacional separada. Se outros intermediários forem descobertos, revise a cadeia antes de incluí-los.

## Preparação, validação e rollback

1. Enquanto o backend permanece desligado: identifique os arquivos ativos e todos os `proxy_pass` para a porta 3333; faça backup da configuração Nginx; confirme a lista oficial IPv4/IPv6, o modo Proxied dos dois domínios, o `HOST` do backend e o bind de 3333. Inspecione `nginx -T` com acesso restrito, pois a saída integral pode conter dados privados.
2. Prepare os snippets, sua inclusão em todos os `location` relevantes e a variável `TRUSTED_PROXY_CIDRS=127.0.0.1/32,::1/128`. Não ligue o backend ainda. Verifique sintaxe com `nginx -t`. Planeje aplicação e testes em conjunto: habilitar a confiança em loopback antes de o Nginx sobrescrever XFF permitiria IP falsificado.
3. Na janela controlada, aplique o Nginx com reload, publique o backend validado e confirme por `ss -ltnp` que 3333 permanece em loopback. Teste os dois domínios, IPv4, IPv6, acesso direto à origem se permitido, múltiplos saltos e cabeçalhos XFF/X-Real-IP/CF-Connecting-IP falsificados. Valide a identificação por telemetria temporária e restrita, sem registrar nem divulgar IPs completos; compare identificadores derivados localmente e depois remova a telemetria. Não crie contas, pagamentos ou eventos reais para testar.
4. Se qualquer verificação falhar, desligue o backend, restaure o backup do Nginx e da variável de ambiente anterior, execute `nginx -t` e recarregue o Nginx. Investigue antes de uma nova ativação.

Os contadores persistentes de rate limit podem conter buckets antigos do IP de loopback. A correção passa a usar chaves baseadas no IP validado; os buckets antigos expiram por sua política normal. Não os apague automaticamente nem altere limites como parte desta correção.

Os `ip_hash` históricos do beta não são corrigidos retroativamente. Não os use para agrupar pessoas para premiação.
