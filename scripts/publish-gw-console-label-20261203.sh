#!/usr/bin/env bash
# publish-gw-console-label-20261203.sh —— EasyRDP 官网页面级发布（deploy-token-list.sh 同口径）
# 发布：admin.html / gw-admin-console.html / api/gateway/console.php / assets/data/site-updates.json
#       （官网 v0.6.6，网关代下管理台口径统一 + 真实管理台上线）
set -e
KEY=/tmp/k_ezrdp
SVKEY='/mnt/p/Program Files (x86)/EasySSH/keys/id_ed25519_easyssh'
SRC='/mnt/b/Users/ZhenAn/Documents/deepseek-harness/default-workspace/EasyRDP/网站端/current/产物'
H=root@198.2.231.95
W=/www/wwwroot/easyrdp.cn
cp "$SVKEY" "$KEY"; chmod 600 "$KEY"
for f in admin.html gw-admin-console.html api/gateway/console.php assets/data/site-updates.json; do
  ssh -i "$KEY" -o StrictHostKeyChecking=accept-new "$H" \
    "[ -f $W/$f ] && cp -a $W/$f $W/$f.bak-\$(date +%Y%m%d%H%M) || true"
  scp -q -i "$KEY" "$SRC/$f" "$H:$W/$f"
  ssh -i "$KEY" "$H" "chown www:www $W/$f && chmod 644 $W/$f && echo published: $f"
done
echo "== 服务器侧冒烟 =="
ssh -i "$KEY" "$H" "
  grep -c '网关代下管理台' $W/admin.html && grep -o '<title>[^<]*' $W/gw-admin-console.html && php -l $W/api/gateway/console.php | tail -1 && head -c 120 $W/assets/data/site-updates.json && echo
"
rm -f "$KEY"
echo "✅ EasyRDP 发布完成（admin.html / gw-admin-console.html / site-updates.json）"
