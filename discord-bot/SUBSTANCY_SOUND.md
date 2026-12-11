# SUBSTANCY SOUND
Módulo social independente de /fm (rádio). Para ativar, crie uma aplicação Last.fm em https://www.last.fm/api/account/create e configure LASTFM_API_KEY e LASTFM_API_SECRET como variáveis privadas no serviço web do Railway. Para /sound julgar, configure também GROQ_API_KEY. Não coloque credenciais em Git.

Fluxo: /sound conectar → botão de autorização oficial → /sound confirmar. A autorização confirma a conta real; nenhum token de sessão ou senha é persistido. Dados públicos entram no ranking do servidor; /sound desconectar remove dados locais. /sound notificacoes e /sound exibir são opt-in. Usuários podem revogar o acesso também no Last.fm.

Comandos: /sound ajuda, agora, dominador, coroas, artistas, faixas, albuns, mosaico, sintonia, recibo, iceberg, replay, perfil, julgar, discos, soulmate, streak, estilo. Prefixo s sound [subcomando] e aliases próprios, com autorização e preferências via slash privada.

Rankings: top 200 artistas por conta, sincronização de até 25 contas a cada 15 minutos; snapshots de até 48 horas, sem coroas em empates. Avisos privados dependem de opt-in. Compatibilidade usa similaridade de cosseno ponderada. Foguinho considera até 2.000 scrobbles recentes. Discos e conquistas são calculados a partir de reproduções, sem alterar a economia. Temas graphite/light gratuitos; Fallen/Heart/Midnight desbloqueados pela posse de um item da coleção VIP existente. GIF especial no comando agora. Capas ausentes usam ícone neutro, nunca imagem inventada. Visualizador decorativo, não representa posição de reprodução.

Testar em produção: vincular dois membros, consultar /sound agora, confirmar a origem das capas e números no Last.fm, comparar rankings e afinidade, equipar tema VIP, desligar exibição, desvincular e verificar remoção do ranking. Não confundir a presença Spotify com scrobbles: o membro deve configurar o scrobbling no Last.fm.
