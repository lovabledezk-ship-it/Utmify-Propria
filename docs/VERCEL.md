# Trackfy na Vercel
Backend Node.js 22, PostgreSQL Supabase, frontend estático. Não usa SQLite em produção.
- Configure DATABASE_URL somente no ambiente do servidor: role dedicada com acesso apenas ao schema trackfy, pooler transacional (6543), TLS.
- TRACKFY_SETUP_KEY: código inicial aleatório com pelo menos 20 caracteres, usado apenas na primeira criação de conta.
- CRON_SECRET: valor aleatório para proteger /api/cron/sync.
- Nunca publique os valores dessas variáveis no GitHub.
- Configure a URL pública em Configurações. Em Integrações, conecte as contas Meta com seu token. Não ative CAPI antes de testar a deduplicação com o Pixel existente.
- Sincronização: manual no painel; cron diário por padrão. Se o plano comercial permitir, ajuste a expressão cron para */15 * * * *.
- O endpoint POST /api/v1/orders exige x-api-token, order_id estável, status pending/approved/refused/refunded/chargeback, amount_cents inteiro. O status pendente nunca sobrescreve um aprovado. Envie a confirmação apenas após verificar o evento do gateway no servidor.
- Para UpGamer, use platform upgamer; taxa estimada padrão 4% + R$ 0,80, substituída pela taxa efetivamente enviada.
- O script UTMs só propaga parâmetros para o próprio domínio ou os domínios permitidos em window.TRACKFY_CHECKOUT_DOMAINS. A aplicação de checkout SPA precisa ler window.Rastreio.params e persistir os campos no pedido.
- Para ambiente local: npm ci, configure as mesmas variáveis de ambiente apontando para banco de teste e npm start.
- Testes: npm run verificar && npm test. /api/health informa a disponibilidade do banco.
- Não use o script antigo de reset de senha SQLite com esta branch.
