#!/usr/bin/env bash
# Copia o banco antigo para um banco novo VAZIO e confere linha por linha.
# Uso: OLD_DATABASE_URL=... NEW_DATABASE_URL=... bash migrate-database.sh
# O banco antigo só é lido. Deixe o bot desligado nos dois lados enquanto roda.
set -euo pipefail
: "${OLD_DATABASE_URL:?defina OLD_DATABASE_URL}" "${NEW_DATABASE_URL:?defina NEW_DATABASE_URL}"

BACKUP_DIR="${BACKUP_DIR:-$HOME/db-backups}"
mkdir -p "$BACKUP_DIR"; chmod 700 "$BACKUP_DIR"
FILE="banco-$(date -u +%Y%m%d-%H%M%S).dump"

pg() { docker run --rm -i --network host -e PGCONNECT_TIMEOUT=20 -v "$BACKUP_DIR:/backup" postgres:18 "$@"; }

# Contagem exata de todas as tabelas e o valor de todas as sequências.
inventory() {
  pg psql "$1" -X -At -v ON_ERROR_STOP=1 <<'SQL'
select format('select %L, count(*) from %I.%I;', schemaname||'.'||tablename, schemaname, tablename)
  from pg_tables where schemaname not in ('pg_catalog','information_schema') order by 1 \gexec
select 'seq '||schemaname||'.'||sequencename, last_value from pg_sequences order by 1;
SQL
}

existing=$(pg psql "$NEW_DATABASE_URL" -X -At -v ON_ERROR_STOP=1 -c \
  "select count(*) from pg_tables where schemaname not in ('pg_catalog','information_schema')")
if [ "$existing" != 0 ]; then
  echo "PAREI: o banco novo já tem $existing tabela(s). Nada foi alterado." >&2; exit 1
fi

echo "1/3 backup do banco antigo -> $BACKUP_DIR/$FILE"
pg pg_dump "$OLD_DATABASE_URL" -Fc -f "/backup/$FILE"

echo "2/3 restaurando no banco novo (tudo ou nada)"
pg pg_restore -d "$NEW_DATABASE_URL" --no-owner --no-acl --single-transaction --exit-on-error "/backup/$FILE"

echo "3/3 conferindo"
inventory "$OLD_DATABASE_URL" > "$BACKUP_DIR/antigo.txt"
inventory "$NEW_DATABASE_URL" > "$BACKUP_DIR/novo.txt"
if diff "$BACKUP_DIR/antigo.txt" "$BACKUP_DIR/novo.txt"; then
  echo "OK: $(grep -vc '^seq ' "$BACKUP_DIR/antigo.txt") tabelas com a mesma contagem de linhas."
else
  echo "ATENÇÃO: os bancos diferem (veja acima)." >&2; exit 1
fi
