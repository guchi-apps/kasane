#!/usr/bin/env bash
# .env.local の DATABASE_URL に合わせて、ローカルのMySQLへ開発用のDBとユーザーを作る。
# sudo mysql でroot接続できることが前提。何度実行してもよい。
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

if [[ ! -f .env.local ]]; then
  echo "Error: .env.local がありません。先に pnpm env:init を実行してください。" >&2
  exit 1
fi

# 値はSQLへ埋め込むため、使える文字をここで絞る。ローカルのMySQLは他アプリと共用なので、
# DB名・ユーザー名はsekisoのものに限り、rootなどのパスワードを書き換えないようにする。
sql="$(node --env-file=.env.local -e '
  const url = new URL(process.env.DATABASE_URL);
  const [user, password, db] = [url.username, url.password, url.pathname.slice(1)];
  const fail = (message) => { console.error(`Error: ${message}`); process.exit(1); };
  if (!["localhost", "127.0.0.1"].includes(url.hostname)) fail("DATABASE_URL の接続先がローカルではありません。");
  if (!/^app_sekiso[a-z0-9_]*$/.test(db)) fail("DB名は app_sekiso で始めてください。");
  if (!/^sekiso[a-z0-9_]*$/.test(user)) fail("DBユーザー名は sekiso で始めてください。");
  if (!/^[A-Za-z0-9_-]+$/.test(password)) fail("DBパスワードは英数字・_・- だけにしてください。");
  console.log(`CREATE DATABASE IF NOT EXISTS \`${db}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`);
  for (const host of ["localhost", "127.0.0.1"]) {
    const account = `"${user}"@"${host}"`;
    console.log(`CREATE USER IF NOT EXISTS ${account} IDENTIFIED BY "${password}";`);
    console.log(`ALTER USER ${account} IDENTIFIED BY "${password}";`);
    // prisma migrate dev は prisma_migrate_shadow_db_<uuid> を作って消す。
    for (const target of ["app\\_sekiso%", "prisma\\_migrate\\_shadow\\_db%"]) {
      console.log(`GRANT ALL PRIVILEGES ON \`${target}\`.* TO ${account};`);
    }
  }
')"

sudo mysql <<<"$sql"
echo "開発用のDBとユーザーを用意しました。次: pnpm db:migrate:deploy && pnpm db:seed:dev"
