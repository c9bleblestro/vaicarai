# GAMESTANCY — RPC na nuvem (beta fechado)

Este módulo complementa o Modo local dentro de /rpc e preserva Presenced. Usa o mesmo servidor HTTP, PostgreSQL e processo do bot. Não usa token pessoal do Discord, selfbot, gateway de usuário ou endpoints de amizades.

## Limitação importante
O OAuth2 Social SDK é oficial, mas a rota REST de headless sessions é documentada pela comunidade, não como API pública estável. A aceitação de cada tipo de atividade, nome, imagem e a renovação precisam ser testadas com uma conta autorizada antes de liberar o recurso. O scope sdk.social_layer_presence também concede permissões de relacionamentos; este módulo não as utiliza. Não habilite publicamente até confirmar que o uso é permitido para a aplicação.

## Configuração
O beta fica indisponível por padrão. Não alterar DISCORD_TOKEN, DATABASE_URL, recuperação ou configuração dos sistemas atuais.
1. No Discord Developer Portal, habilite a integração Social SDK da aplicação autorizada, confira os termos e cadastre a redirect URI exata: https://web-production-c3780bb2.up.railway.app/rpc/callback
2. Defina variáveis apenas nos segredos da Railway: RPC_CLIENT_ID, RPC_CLIENT_SECRET, RPC_REDIRECT_URI (URL acima), RPC_ENCRYPTION_KEY (32 bytes aleatórios codificados em base64), RPC_TEST_USERS (IDs de 1 a 20 contas de teste, separados por vírgulas), RPC_ENABLED=true.
3. Nunca publique os segredos no GitHub ou Discord. Mantenha uma cópia segura da chave de criptografia; sem ela as credenciais não podem ser lidas.
4. Abra /rpc e teste Vincular Discord em uma conta de teste, negue a autorização uma vez, verifique que o callback não permite vincular outra conta, depois autorize corretamente. Use os formulários do painel, escolha o tipo, salve e publique com Ativar RPC e verifique o perfil externamente.
5. Confira renovação após 20 minutos, reinício do bot e revogação via Desvincular no painel /rpc e Discord > Aplicativos autorizados. Se a revogação falhar, remova a autorização manualmente no Discord.
6. Para desligar o beta, primeiro desative/desvincule as contas de teste e só depois retire RPC_ENABLED. Sessões headless expiram segundo a documentação comunitária. Não promova antes de concluir testes.

A tabela gamestancy_rpc.accounts e a tabela de estados OAuth ficam em schema separado. Tokens são criptografados com AES-256-GCM; estado OAuth de uso único, expiração de 10 minutos e validação do ID da conta. O painel é efêmero. Apenas uma réplica do serviço é suportada nesta versão.

O painel usa Components V2, formulário nativo para nome e duas linhas, formulário de imagem, seletor de tipo e alternância de cronômetro. A prévia representa textos e chave de imagem, não é uma renderização do perfil real. Rascunhos em memória expiram após 20 minutos; apenas Salvar ou Ativar RPC persistem o modelo. Sem credenciais, é possível testar o editor, mas não publicar.

Nesta versão: um modelo por conta, tipos 0/2/3/5, duas linhas, chave de asset cadastrada e cronômetro. Botões clicáveis, múltiplos presets e imagens arbitrárias ainda não implementados. O envio bem-sucedido não garante que a atividade será exibida publicamente; respeita as configurações de privacidade do usuário.

Referências:
- https://discord.com/developers/docs/social-sdk/index.html
- https://github.com/discord/discord-api-docs/discussions/8064
- https://docs.discord.foundation/resources/presence
