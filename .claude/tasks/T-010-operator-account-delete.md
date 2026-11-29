---
id: T-010
title: 運営が退会を代行するスクリプト（写真も消す）
status: doing
milestone: M6
depends: [T-008]
parallel: yes
branch: feature/T-010-operator-account-delete
---

## 目的
問い合わせで退会を代行するとき、今は Supabase の画面でユーザーを消したあと、写真をストレージから手で消し、タグも未登録に戻らない。本人の退会と同じ処理を運営が1コマンドで行えるようにする。

## 完了条件
- [ ] 退会の処理（写真の削除 → ユーザーの削除 → タグを未登録に戻す）を `src/lib/account/` に切り出し、依存（Supabase の呼び出し）を引数で差し替えられる形にする
- [ ] `src/app/(owner)/account/actions.ts` はそれを呼ぶだけにする（動きは変えない）
- [ ] `npm run account:delete -- --email <メール>` で運営が実行できる（`SUPABASE_SECRET_KEY` が必要。確認のため `--yes` がなければ件数を表示して止まる）
- [ ] 単体テスト: 写真・タグ・ユーザーの順に処理する、写真がないとき、ユーザーが見つからないとき
- [ ] `docs/deploy.md` の「運営の作業」を新しい手順に直す
- [ ] ログにメールアドレスなどの個人情報を出さない

## メモ・作業ログ
- 2026-11-29: 作成
