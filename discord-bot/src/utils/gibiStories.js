import {randomInt} from 'node:crypto';
const story=(id,title,scene,lines)=>({id,title,scene,lines});
export const STORIES=[
story('curso','Visão de mercado','office',['Descobri como ficar milionário.','Trabalhando?','Vendendo curso pra quem trabalha.','Finalmente um vagabundo com visão.']),
story('lanche','Só um lanchinho','food',['Bora comer? Só gastar vinte reais.','Fechou. Hoje eu tô economizando.','Deu cento e oitenta e seis.','Economizamos a vergonha de passar fome.']),
story('rank','Só mais uma','game',['Hoje eu vou subir de rank.','Você perdeu oito seguidas.','É tudo culpa do meu time.','Você é o único membro fixo dele.']),
story('call','A call produtiva','game',['Entrei na call pra estudar.','Já faz três horas que você tá aqui.','Tô estudando o comportamento humano.','Então fecha o Roblox, pesquisador.']),
story('academia','Projeto verão','gym',['Comecei meu projeto verão.','Já foi treinar?','Comprei a roupa de academia.','Parabéns. O cabide tá gigante.']),
story('trabalho','O profissional','office',['Eu trabalho melhor sob pressão.','O prazo era ontem.','Então hoje eu vou trabalhar perfeito.','O desemprego também vem com pressão.']),
story('pix','Investidor do ano','street',['Meu dinheiro tá todo investido.','Em quê? Tesouro direto?','Em delivery, skin e boleto atrasado.','A carteira tá diversificada em tragédias.']),
story('sono','Rotina saudável','room',['Hoje eu vou dormir cedo.','São quatro da manhã.','Cedo pra quem acorda às seis.','Você é uma falha no calendário.']),
story('tutorial','Especialista','game',['Eu sei exatamente como faz.','Você viu um tutorial de quinze segundos.','Já é experiência profissional.','O YouTube devia emitir diploma.']),
story('chef','O chef','food',['Fiz uma receita gourmet.','Isso é miojo?','Com uma técnica francesa.','Queimou até a água, desgraça.']),
story('onibus','Mobilidade urbana','street',['Relaxa, conheço um atalho.','A gente tá andando há quarenta minutos.','É pra evitar o trânsito.','Somos pedestres, seu animal.']),
story('grupo','O trabalho em grupo','office',['Deixa que eu faço a minha parte.','Você falou isso semana passada.','Tô no planejamento estratégico.','Planejando como sumir do grupo.']),
story('dieta','Nutrição avançada','food',['Hoje eu começo a dieta.','E esse hambúrguer triplo?','É a despedida da vida antiga.','Sua vida antiga tem funeral todo dia.']),
story('loja','Economia inteligente','room',['Comprei porque tava com desconto.','Você precisava disso?','Não, mas economizei cinquenta reais.','Gastou duzentos pra economizar cinquenta.']),
story('internet','O técnico','room',['Minha internet tá horrível.','Já reiniciou o roteador?','Reiniciei o jogo dez vezes.','O roteador agradece a sua contribuição.']),
story('staff','A promoção','office',['Vou virar staff, tenho muita moral.','Você tomou timeout ontem.','É experiência prática de moderação.','Currículo diretamente da cadeia do chat.']),
story('cafe','A bateria humana','food',['Tomei café pra ter energia.','Esse é o seu quinto copo.','Agora consigo ouvir as cores.','Parabéns, você virou um modem.']),
story('corrida','Atleta de elite','gym',['Corri cinco quilômetros hoje.','Sério? Em quanto tempo?','No GTA.','Seu personagem merece um personal.']),
];
export function pickStory(previous){const pool=STORIES.filter(s=>s.id!==previous);return pool[randomInt(pool.length)];}
