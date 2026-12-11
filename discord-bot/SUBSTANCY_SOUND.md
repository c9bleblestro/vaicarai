# SUBSTANCY SOUND — ListenBrainz
API pública gratuita, nenhuma chave de aplicação no Railway. A rádio /fm continua independente.
1. /sound conectar abre um painel privado de links.
2. Crie conta em https://listenbrainz.org/ (MusicBrainz), configure Spotify em https://listenbrainz.org/settings/ ou outro scrobbler compatível.
3. /sound confirmar abre um modal privado. Copie o User token das configurações para provar a propriedade, usando somente o endpoint oficial GET /1/validate-token. O token não é gravado, não entra no cache e não é utilizado para alterar histórico. Pode ser redefinido após a confirmação. Não envie tokens por mensagens.
4. /sound agora; /sound ajuda lista os comandos. /sound desconectar elimina vínculo, preferências e ranking locais.

O histórico de audição do ListenBrainz é público. Ao vincular, o usuário participa dos rankings; exibição no perfil e notificações são opcionais. Dados antigos de Last.fm precisam de novo vínculo e não são usados nos rankings. Importação de histórico e configuração do Spotify são feitas no ListenBrainz. Evite conectar duas fontes duplicadas.

As estatísticas são pré-calculadas no serviço; podem demorar a aparecer. Música atual usa playing-now, com fallback explícito para a última ouvida. Contagem pessoal da faixa só aparece quando encontrada no top 1000 de todo o histórico. Capas reais do Cover Art Archive quando há MBID mapeado. Sem capa usa arte neutra. Iceberg usa contagem de ouvintes da API de popularidade. Foguinho consulta até 2.000 reproduções recentes. Coroas usam top 200 artistas por membro, snapshots de até 48 h; empate não concede coroa. Discos e conquistas não mexem nos coins. Temas gratuitos graphite/light e estilos animados das coleções VIP existentes. /sound julgar depende de GROQ_API_KEY, separadamente.

Documentação: https://listenbrainz.readthedocs.io/en/latest/users/api/core.html e statistics.html.
