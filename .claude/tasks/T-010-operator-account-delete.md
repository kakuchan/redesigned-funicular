---
id: T-010
title: 運営が退会を代行するスクリプト（写真も消す）
status: review
milestone: M6
depends: [T-008]
parallel: yes
branch: feature/T-010-operator-account-delete
---

## 目的
問い合わせで退会を代行するとき、今は Supabase の画面でユーザーを消したあと、写真をストレージから手で消し、タグも未登録に戻らない。本人の退会と同じ処理を運営が1コマンドで行えるようにする。

## 完了条件
- [x] 退会の処理（写真の削除 → ユーザーの削除 → タグを未登録に戻す）を `src/lib/account/` に切り出し、依存（Supabase の呼び出し）を引数で差し替えられる形にする
- [x] `src/app/(owner)/account/actions.ts` はそれを呼ぶだけにする（動きは変えない）
- [x] `npm run account:delete -- --email <メール>` で運営が実行できる（`SUPABASE_SECRET_KEY` が必要。確認のため `--yes` がなければ件数を表示して止まる）
- [x] 単体テスト: 写真・タグ・ユーザーの順に処理する、写真がないとき、ユーザーが見つからないとき
- [x] `docs/deploy.md` の「運営の作業」を新しい手順に直す
- [x] ログにメールアドレスなどの個人情報を出さない

## メモ・作業ログ
- 2026-11-29: 作成
- 2026-11-29: 実装（developer）。退会の処理を `src/lib/account/delete.ts` に切り出し（`planAccountDeletion` で件数・対象を集める → `executeAccountDeletion` で写真 → ユーザー → タグの順に処理、`findUserIdByEmail` で listUsers をページング）。"server-only" は付けず、クライアントを引数で受け取る。`/account` の Server Action は `deleteAccountById` を呼ぶだけに。
  - スクリプトから読めるように `PHOTO_BUCKET` を `src/lib/photos/bucket.ts` に移した（`store.ts` からも従来どおり export）。
  - `scripts/delete-account.ts` と `npm run account:delete`。`--yes` がなければ持ち物・写真の件数だけ表示して止まる。出力はメールアドレス・ユーザー ID・件数だけ（タグを戻せなかったときだけタグ ID を出す）。引数の解析は `src/lib/account/args.ts`。
  - 動きの違い: 持ち物・写真を調べる問い合わせが失敗したとき、以前は無視して退会を続けていたが、何も消さずに例外で止めるようにした（写真の取り残しを防ぐ）。写真の削除は cron と同じく 100 件ずつ。写真・タグの後片付けの失敗は戻り値で知らせ、スクリプトでは終了コード 1。
  - `docs/deploy.md` の「運営の作業」、`docs/PROGRESS.md` の 2・3 章を更新。
  - lint / typecheck / test（14 ファイル 97 件）/ build が通ることを確認。DB は変更なし。実際の Supabase に対するスクリプトの実行は未確認（ローカルの Supabase で `--yes` なし→ありの順に試すとよい）。
- 2026-11-29: レビューの推奨を反映（developer）。
  - 写真は `photo_path` ではなく、持ち主の会話 ID を集めてストレージの `<会話ID>/` を list（1000 件ずつ）して消す。メッセージに付く前の写真も消える。持ち物・会話も `.range()` で 1000 件ずつ取り切る。件数表示も list の結果から。
  - `/account` は例外を受け止めて `{ error }` を返し、新しい `delete-account-form.tsx`（useActionState・2回押し）で表示。写真・タグの後片付けに失敗したら `console.error("account cleanup failed", { photosRemoved, tagsReset })`。
  - スクリプトの出力・エラー文からメールアドレスを外した（ユーザー ID と件数だけ）。照会に失敗したら止める理由を D-013 に追記。
  - lint / typecheck / test（14 ファイル 102 件）/ build を確認。
