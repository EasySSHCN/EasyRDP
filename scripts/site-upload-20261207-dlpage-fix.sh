#!/usr/bin/env bash
# site-upload-20261207-dlpage-fix.sh — v1.15.1 批次上线：
#   download.html / en/download.html（v0.6.2 错指修复 + 中英版本统一 + v0.6.4 行转 token 中转）
#   assets/data/site-updates.json（官网更新记录 current=v1.15.1）
# 惯例：webroot 侧备份 → scp → chown www:www + 644 → 服务器侧冒烟
set -e
R=/mnt/b/Users/ZhenAn/Documents/deepseek-harness/default-workspace/EasyRDP
SV=$R/secrets-vault
SITE=$R/网站端/current/产物
CFG=$(openssl enc -aes-256-cbc -d -pbkdf2 -in "$SV/site-server.enc" -pass file:"$SV/key")
H=$(echo "$CFG" | sed -n 's/^host: \([^ ]*\).*/\1/p')
PORT=$(echo "$CFG" | sed -n 's/^ssh: .*port \([0-9]*\).*/\1/p')
DIR=$(echo "$CFG" | sed -n 's|^webroot: \([^ ]*\).*|\1|p')
echo "host=$H port=$PORT dir=$DIR"
cp "/mnt/p/Program Files (x86)/EasySSH/keys/id_ed25519_easyssh" /tmp/id_ed25519_easyssh
chmod 600 /tmp/id_ed25519_easyssh
# 1) 服务器侧：建临时目录 + webroot 侧备份三件
ssh -q -i /tmp/id_ed25519_easyssh -p "${PORT:-22}" "root@$H" "
  mkdir -p /tmp/dlfix-20261207/en /tmp/dlfix-20261207/assets/data
  cp -a $DIR/download.html $DIR/download.html.bak-20261207
  cp -a $DIR/en/download.html $DIR/en/download.html.bak-20261207
  cp -a $DIR/assets/data/site-updates.json $DIR/assets/data/site-updates.json.bak-20261207
  echo backup-ok"
# 2) 上传三件到临时目录
scp -q -i /tmp/id_ed25519_easyssh -P "${PORT:-22}" \
  "$SITE/download.html" "root@$H:/tmp/dlfix-20261207/download.html"
scp -q -i /tmp/id_ed25519_easyssh -P "${PORT:-22}" \
  "$SITE/en/download.html" "root@$H:/tmp/dlfix-20261207/en/download.html"
scp -q -i /tmp/id_ed25519_easyssh -P "${PORT:-22}" \
  "$SITE/assets/data/site-updates.json" "root@$H:/tmp/dlfix-20261207/assets/data/site-updates.json"
# 3) 落位 + 权限 + 冒烟
ssh -q -i /tmp/id_ed25519_easyssh -p "${PORT:-22}" "root@$H" "
  cp /tmp/dlfix-20261207/download.html $DIR/download.html
  cp /tmp/dlfix-20261207/en/download.html $DIR/en/download.html
  cp /tmp/dlfix-20261207/assets/data/site-updates.json $DIR/assets/data/site-updates.json
  rm -rf /tmp/dlfix-20261207
  chown www:www $DIR/download.html $DIR/en/download.html $DIR/assets/data/site-updates.json $DIR/download.html.bak-20261207 $DIR/en/download.html.bak-20261207 $DIR/assets/data/site-updates.json.bak-20261207
  chmod 644 $DIR/download.html $DIR/en/download.html $DIR/assets/data/site-updates.json $DIR/download.html.bak-20261207 $DIR/en/download.html.bak-20261207 $DIR/assets/data/site-updates.json.bak-20261207
  echo '--- 服务器侧冒烟 ---'
  echo \"zh v0.6.2 网关行: \$(grep -c 'data-dl=\"EasyRDP-Gateway-0.6.2-win-x64.zip\"' $DIR/download.html) (期望1)\"
  echo \"zh v0.6.4 直链残留: \$(grep -c 'href=\"downloads/EasyRDP-0.6.4' $DIR/download.html || true) (期望0)\"
  echo \"zh v0.6.4 data-dl 引用: \$(grep -c 'data-dl=\"EasyRDP-0.6.4-portable.exe\"' $DIR/download.html) (期望2)\"
  echo \"en v0.6.2 源码引用: \$(grep -c 'data-dl=\"EasyRDP-src-0.6.2.tar.gz\"' $DIR/en/download.html) (期望2)\"
  echo \"en 0.4.2 残留: \$(grep -c '0\\.4\\.2' $DIR/en/download.html || true) (期望0)\"
  echo \"site-updates: \$(grep -o '\"current\": \"[^\"]*\"' $DIR/assets/data/site-updates.json | head -1)\"
  echo upload-ok"
rm -f /tmp/id_ed25519_easyssh
