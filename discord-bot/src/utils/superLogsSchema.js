import prisma from '../database/client.js';
// Transactional row-change auditing. Only allowlisted fields are recorded;
// no credentials, ticket answers, raw payloads, profile biographies or message contents.
export async function ensureSuperLogsSchema(){
 await prisma.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS "SuperLogConfig" ("guildId" TEXT PRIMARY KEY,"settings" JSONB NOT NULL)');
 await prisma.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS "SuperLogEntry" ("id" TEXT PRIMARY KEY,"guildId" TEXT NOT NULL,"category" TEXT NOT NULL,"event" TEXT NOT NULL,"title" TEXT NOT NULL,"targetId" TEXT,"actorId" TEXT,"channelId" TEXT,"details" JSONB NOT NULL,"delivery" TEXT NOT NULL DEFAULT \'pending\',"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)');
 for(const [name,cols] of [['guildId_createdAt','"guildId","createdAt"'],['guildId_category_createdAt','"guildId","category","createdAt"'],['guildId_targetId_createdAt','"guildId","targetId","createdAt"'],['guildId_actorId_createdAt','"guildId","actorId","createdAt"'],['delivery_createdAt','"delivery","createdAt"']])await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "SuperLogEntry_'+name+'_idx" ON "SuperLogEntry" ('+cols+')');
 await prisma.$executeRawUnsafe(FUNCTION_SQL);
 for(const table of ['Ticket','StaffRating','StaffCase','Economy','UserPurchase','CardTransaction','VipGrant','VipCustomRole','GuildConfig','AutomationRule','TicketHoursConfig']){
  // Fixed allowlist identifiers. Existing bot tables are never created or modified here.
  await prisma.$executeRawUnsafe('DO $do$ BEGIN IF to_regclass('+"'\""+table+"\"'"+') IS NOT NULL THEN DROP TRIGGER IF EXISTS substancy_superlogs ON "'+table+'"; CREATE TRIGGER substancy_superlogs AFTER INSERT OR UPDATE OR DELETE ON "'+table+'" FOR EACH ROW EXECUTE FUNCTION substancy_superlogs_capture(); END IF; END $do$');
 }
}
const FUNCTION_SQL = 
`CREATE OR REPLACE FUNCTION substancy_superlogs_capture() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE
 a jsonb := '{}'::jsonb; b jsonb := '{}'::jsonb; r jsonb; cfg jsonb; cat text; evt text; ttl text;
 gid text; uid text; actor text; ch text; d jsonb := '[]'::jsonb; fields text[]; field text; diff text[];
BEGIN
 IF TG_OP <> 'INSERT' THEN a:=to_jsonb(OLD); END IF;
 IF TG_OP <> 'DELETE' THEN b:=to_jsonb(NEW); END IF;
 r:=CASE WHEN TG_OP='DELETE' THEN a ELSE b END;
 gid:=r->>'guildId'; IF gid IS NULL THEN RETURN NULL; END IF;
 IF TG_TABLE_NAME='Economy' THEN
  IF TG_OP='UPDATE' AND a->'balance' IS NOT DISTINCT FROM b->'balance' AND a->'bank' IS NOT DISTINCT FROM b->'bank' THEN RETURN NULL; END IF;
  IF TG_OP='INSERT' AND COALESCE((b->>'balance')::int,0)=0 AND COALESCE((b->>'bank')::int,0)=0 THEN RETURN NULL; END IF;
  cat:='economy';evt:='balance';ttl:='Movimentação de saldo';fields:=ARRAY['balance','bank'];
 ELSIF TG_TABLE_NAME='Ticket' THEN
  cat:='tickets';evt:=lower(TG_OP);ttl:='Ticket · '||CASE TG_OP WHEN 'INSERT' THEN 'abertura' WHEN 'DELETE' THEN 'remoção' ELSE 'alteração' END;
  IF evt='insert' THEN evt:='create'; END IF;
  ch:=r->>'channelId';fields:=ARRAY['status','claimedBy'];
 ELSIF TG_TABLE_NAME='StaffRating' THEN
  cat:='tickets';evt:='rating';ttl:='Avaliação de atendimento';uid:=r->>'staffId';actor:=r->>'reviewerId';fields:=ARRAY['stars'];
 ELSIF TG_TABLE_NAME='StaffCase' THEN
  IF r->>'action'='note' THEN RETURN NULL; END IF;
  cat:='moderation';evt:='case';ttl:='Moderação · '||COALESCE(r->>'action','ação');uid:=r->>'targetId';actor:=r->>'moderatorId';fields:=ARRAY['action','outcome'];
 ELSIF TG_TABLE_NAME='UserPurchase' THEN
  cat:='economy';evt:='purchase';ttl:='Compra registrada';fields:=ARRAY['itemType','itemRef'];
 ELSIF TG_TABLE_NAME='CardTransaction' THEN
  cat:='economy';evt:='card';ttl:='Transação de cartas';fields:=ARRAY['type','cardKey','quantity','fragments','coins'];
 ELSIF TG_TABLE_NAME IN ('VipGrant','VipCustomRole') THEN
  cat:='benefits';evt:=CASE WHEN TG_TABLE_NAME='VipGrant' THEN 'vip' ELSE 'custom' END;ttl:='Benefício VIP · '||lower(TG_OP);fields:=ARRAY['roleId','expiresAt'];
 ELSIF TG_TABLE_NAME IN ('GuildConfig','AutomationRule','TicketHoursConfig') THEN
  cat:='config';evt:=CASE TG_TABLE_NAME WHEN 'AutomationRule' THEN 'automation' WHEN 'TicketHoursConfig' THEN 'hours' ELSE 'change' END;ttl:='Configuração · '||TG_TABLE_NAME;
  IF TG_TABLE_NAME='TicketHoursConfig' THEN actor:=r->>'updatedBy';fields:=ARRAY['start','end','enabled','mode'];
  ELSIF TG_TABLE_NAME='AutomationRule' THEN fields:=ARRAY['name','trigger','action','enabled','threshold','targetId'];
  ELSE
   SELECT array_agg(k ORDER BY k) INTO diff FROM jsonb_object_keys(a||b) k WHERE k NOT IN ('id','guildId','createdAt','updatedAt') AND a->k IS DISTINCT FROM b->k;
   IF diff IS NULL THEN RETURN NULL; END IF;
   d:=jsonb_build_array(jsonb_build_array('Campos alterados',left(array_to_string(diff,', '),700)));
   fields:=ARRAY[]::text[];
  END IF;
 ELSE RETURN NULL;
 END IF;
 SELECT settings INTO cfg FROM "SuperLogConfig" WHERE "guildId"=gid;
 IF cfg IS NULL OR cfg->>'enabled' IS DISTINCT FROM 'true' OR cfg->'categories'->cat->>'enabled'='false' THEN RETURN NULL; END IF;
 IF jsonb_typeof(cfg->'categories'->cat->'events')='array' AND NOT (cfg->'categories'->cat->'events' ? evt) THEN RETURN NULL; END IF;
 IF ch IS NOT NULL AND (cfg->'exceptions'->'channels' ? ch) THEN RETURN NULL; END IF;
 uid:=COALESCE(uid,r->>'userId');
 FOREACH field IN ARRAY fields LOOP
  IF a->field IS DISTINCT FROM b->field THEN
   d:=d||jsonb_build_array(jsonb_build_array(field,left(COALESCE(a->>field,'—')||' → '||COALESCE(b->>field,'—'),500)));
  END IF;
 END LOOP;
 IF d='[]'::jsonb THEN RETURN NULL; END IF;
 INSERT INTO "SuperLogEntry" ("id","guildId","category","event","title","targetId","actorId","channelId","details","delivery")
 VALUES (md5(random()::text||clock_timestamp()::text||gid),gid,cat,evt,ttl,uid,actor,ch,d,CASE WHEN cfg->'categories'->cat->>'channelId' IS NULL THEN 'history' ELSE 'pending' END);
 RETURN NULL;
EXCEPTION WHEN OTHERS THEN
 -- Auditing must never prevent an existing transaction from succeeding.
 RETURN NULL;
END;
$fn$;`;
