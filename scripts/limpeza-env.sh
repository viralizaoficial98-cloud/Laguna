# Invólucro da limpeza — carregar com:  source limpeza-env.sh
#
# Garante que o script corre no commit fixado e com a configuração EXPLÍCITA do ambiente alvo,
# seja qual for a pasta de onde é chamado:
#  - ambiente limpo (env -i): nenhuma variável herdada da shell (ex.: um DATABASE_URL antigo) é usada;
#  - DOTENV_CONFIG_PATH: o script lê só o ficheiro .env indicado (nunca o .env da pasta corrente);
#  - STORAGE_DIR absoluto, passado explicitamente (um valor relativo seria resolvido na pasta corrente).
# Os relatórios e manifestos ficam em "$WT/backups/".

APP=${APP:-/home/laguna/laguna-novo}
WT=${WT:-/home/laguna/limpeza-688d9b2}
PIN=688d9b214b7f9560f951352e640fb5ec4dd69174

# valor de uma variável num ficheiro .env (última ocorrência, sem aspas exteriores)
envval() { grep -E "^$2=" "$1" | tail -1 | cut -d= -f2- | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"; }

# STORAGE_DIR absoluto tal como a aplicação o resolve: relativo à pasta de trabalho do processo; vazio → <pasta>/storage
storage_abs() { # storage_abs <ficheiro .env> <pasta de trabalho do processo>
  local s; s=$(envval "$1" STORAGE_DIR)
  case "$s" in "") s="$2/storage" ;; /*) ;; *) s="$2/$s" ;; esac
  realpath -m "$s"
}

limpeza() { # limpeza <ficheiro .env alvo> <STORAGE_DIR absoluto> [argumentos do script]
  local envf="$1" sdir="$2"; shift 2
  [ "$(git -C "$WT" rev-parse HEAD 2>/dev/null)" = "$PIN" ] || { echo "ERRO: o worktree $WT não está em $PIN"; return 1; }
  git -C "$WT" diff --quiet HEAD -- scripts tests package.json || { echo "ERRO: o worktree tem alterações"; return 1; }
  case "$envf" in /*) ;; *) echo "ERRO: indique o caminho absoluto do .env"; return 1 ;; esac
  case "$sdir" in /*) ;; *) echo "ERRO: STORAGE_DIR tem de ser absoluto"; return 1 ;; esac
  [ -f "$envf" ] || { echo "ERRO: configuração inexistente: $envf"; return 1; }
  [ -d "$sdir" ] || { echo "ERRO: STORAGE_DIR inexistente: $sdir"; return 1; }
  (cd "$WT" && env -i PATH="$PATH" HOME="$HOME" LANG=C.UTF-8 NODE_ENV=production \
      DOTENV_CONFIG_PATH="$envf" STORAGE_DIR="$sdir" \
      "$WT/node_modules/.bin/tsx" --tsconfig "$WT/tsconfig.json" "$WT/scripts/reset-operational-data.ts" "$@")
}

GROUPS_CLEAR=comunicacao,fornecedores,orcamento,trabalhadores,elevadores
REMOVE_USER=saraiva@residenciallaguna.ao
