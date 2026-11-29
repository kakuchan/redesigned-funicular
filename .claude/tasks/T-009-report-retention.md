---
id: T-009
title: 通報の記録を自動削除の対象に入れる
status: review
milestone: M5
depends: [T-007]
parallel: yes
branch: feature/T-009-report-retention
---

## 目的
プライバシーポリシーの案では通報の記録の保存期間を〔1年〕としているが、`purge_expired_data()` は通報を消していない。ポリシーとコードを合わせる。

## 完了条件
- [x] 新しいマイグレーションで `purge_expired_data()` を置き換え、作成から1年たった `reports` を消す（既存のマイグレーションは書き換えない）
- [x] 期間は1か所（関数の中の定数やコメント）で分かるようにし、ポリシーで期間が変わったら直す場所を明記する
- [x] 戻り値の型（写真のパス）は変えない（Cron 側の変更を不要にする）
- [x] pgTAP: 1年より古い通報が消え、新しい通報は残る
- [x] `/api/cron/purge` と docs の説明を更新

## メモ・作業ログ
- 2026-11-29: 作成。期間は持ち主の決定待ちだが、ポリシー案の〔1年〕で入れておき、決まったら値だけ直す
- 2026-11-29: 実装。`20261129100000_report_retention.sql` で `purge_expired_data()` を create or replace し、作成から1年たった `reports` を消す処理を追加（他の処理・戻り値・権限は同じ。revoke/grant を書き直し）。期間はポリシー〔1年〕と合わせ、変えるときはマイグレーションとポリシーを同時に直すと先頭に明記
- 2026-11-29: pgTAP に「1年1日前の通報が消える」「新しい通報は残る」を追加（safety は plan 22）。`/api/cron/purge` のコメント、docs/PROGRESS.md・.claude/progress.md を更新
- 2026-11-29: test:db 86件・npm test 75件・lint・typecheck すべて通過。db:types の差分なし。ローカルでは 54324（Mailpit）が使えず `supabase start -x mailpit` で起動した
