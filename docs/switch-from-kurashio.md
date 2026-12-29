# クラシオからの切り替え手順

フィラメントの在庫とプリンターの状態を、クラシオ（kurashio。旧 myroom）から sekiso へ移す（#8）。
**両方の収集を同時に動かさない。** 同じ印刷を両方が引き、`pushall` の間隔（5分以上）も割れる。

秘密値（接続先・シリアル番号・アクセスコード・トークン）と書き出したJSONは、Issue・コメント・ログへ貼らない。

## 始める前に

- **印刷中でない**こと。途中で切り替えた印刷は、どちらからも引かれないことがある
- 読み取り口（`/api/internal/printer`・`/api/aide-data/*`）を含む版の sekiso が本番に出ている。
  `/api/app-version` の `sha` で確かめる
- AIDE の参照先を変える PR が用意できている（公開は切り替えの直後）
- IssueDeck の共有トークンに `SEKISO_AIDE_DATA_TOKEN` がある。値は1Passwordの
  `op://apps/sekiso/aide-data-token` と同じにする
- DeskMini に sekiso の収集が入っている。本体チェックアウトを更新し、README「収集プログラムを動かす（DeskMini）」の
  venv・`printer.env`・unit のコピー（`cp`）と `systemctl --user daemon-reload` を済ませる。
  **`--dry-run` と `enable` はまだ実行しない**。`BAMBU_*` はクラシオの収集と同じ値にする

## 切り替え

1. **クラシオの収集を止める。** 自動差し引きもここで止まる。**このあとクラシオの画面で在庫を触らない**

   ```bash
   systemctl --user disable --now myroom-bambu.service
   systemctl --user is-active myroom-bambu.service   # inactive
   date                                              # 止めた時刻を控える
   ```

2. **クラシオの在庫を書き出す。** クラシオの本番DBで次を読み、値（JSON）だけをファイルにする。
   このファイルは、照合と元に戻すときのために切り替えが済むまで残す

   ```sql
   SELECT setting_value FROM app_settings WHERE setting_key = 'filament_spools';
   ```

   あわせて、クラシオの画面をブラウザで開き、`GET /api/filament` の応答も保存する（照合に使う）

3. **sekiso へ取り込む。** `/filament/import` に2つを入れて「内容を確認」を押す。
   「全スプールがクラシオと一致しました」が出て、「読めない記録をとばしました」が**出ない**ことを見てから
   「取り込む」を押す。取り込んだ後にも同じ照合が出る。一致しなければ、先へ進まず「元に戻す」へ

4. **使用中のスプールを確かめる。** `/filament` で、クラシオと同じスプールが使用中になっている

5. **sekiso の収集を動かす。** 手順1で止めてから**5分以上あける**（最後に要求した時刻は、クラシオの
   収集と共有していない）

   ```bash
   systemctl --user enable --now sekiso-printer.service
   journalctl --user -u sekiso-printer.service -n 50 --no-pager
   ls ~/.config/sekiso/printer-cert-8883.pem ~/.config/sekiso/printer-cert-990.pem
   ```

   ホームにプリンターの状態が出て、証明書が2つともあればよい

6. **AIDE の参照先の変更を公開する。** それまで AIDE のプリンターの状態は「不明」になり、異常の通知も止まる

## 切り替えた後に確かめること

- 次の印刷（1色）が終わったとき、sekiso の使用中のスプールに使用量が**1件だけ**増え、クラシオには増えない
- AIDE の `get_printer_status` と、`query_data`（`app: sekiso`・`source: filament_spools`）が読める
- **もう一度取り込まない。** 取り込みはスプールをファイルの内容へ置き換えるので、sekiso で付いた使用量が消える

数回印刷して問題がなければ、クラシオ側の画面・API・収集を消す。消すまではクラシオに古い在庫が残って見える。

## 元に戻す

1. 印刷中でないときに、sekiso の収集を止める

   ```bash
   systemctl --user disable --now sekiso-printer.service
   ```

2. AIDE を先に切り替えていたら、参照先をクラシオへ戻して公開する
3. 切り替えた後に sekiso で付いた使用量・計量があれば、クラシオの画面で同じ値を手で足す
   （クラシオの在庫は止めた時点のまま残っている）。残量が sekiso と一致することを見る
4. 手順1から5分以上あけて、クラシオの収集を戻す

   ```bash
   systemctl --user enable --now myroom-bambu.service
   ```

もう一度切り替えるときは「切り替え」の1から行う。クラシオが正本に戻っているので、取り込み直してよい。
