# CLAUDE.md

持ち物に付けた NFC タグ（または QR）を拾った人がスマホで読むと、持ち主に連絡が届くサービスです。
お互いの連絡先は見せず、サーバーで中継します。施設側の落とし物管理は対象外です。

- 仕様の正は Notion の設計書。リンクと設計判断（D-001〜）は [.claude/decisions.md](.claude/decisions.md)
- 進め方（エージェント・コマンド・タスク）は `.claude/` を参照（下の「開発の進め方」）
- 使い方・環境構築の詳細は [README.md](README.md)、本番手順は [docs/deploy.md](docs/deploy.md)、試験配布は [docs/pilot.md](docs/pilot.md)、知り合いに試してもらう試験版は [docs/preview.md](docs/preview.md)

@AGENTS.md

## 技術スタック

| 分類 | 使っているもの |
|---|---|
| 画面 | Next.js 16（App Router、`cacheComponents: true`）、React 19、TypeScript（strict） |
| データ・認証・写真 | Supabase（Postgres + RLS / Auth はメールの6桁確認コード / Storage） |
| Supabase クライアント | `@supabase/ssr`（ブラウザ用・サーバー用）、`@supabase/supabase-js`（service_role 用） |
| メール | Resend（本番）/ Mailpit（ローカル）/ log（既定・送らない）。`MAIL_PROVIDER` で切り替え |
| テスト | Vitest（単体）、Playwright（E2E、スマホ表示 Pixel 7）、pgTAP（DB） |
| ホスティング | Vercel 想定（`vercel.json` に自動削除の Cron） |
| 実行環境 | Node.js 22 以上、Docker（ローカルの Supabase 用） |

Next.js 16 は学習データと違う点が多いので、書く前に `node_modules/next/dist/docs/` を読む（AGENTS.md）。
たとえばミドルウェアは `middleware.ts` ではなく `src/proxy.ts`。

## よく使うコマンド

```bash
npm install
cp .env.example .env.local   # 値は npx supabase status で確認して入れる
npm run db:start             # ローカルの Supabase（写真に Storage を使うので -x で storage-api を外さない）
npm run dev                  # http://localhost:3000（確認コードは Mailpit に届く）
```

| コマンド | 内容 |
|---|---|
| `npm run dev` | 開発サーバー |
| `npm run build` / `npm run start` | 本番ビルド / ビルドしたものを起動 |
| `npm run lint` | ESLint |
| `npm run typecheck` | ルートの型を生成してから `tsc --noEmit` |
| `npm test` | 単体テスト（Vitest、`src/**/*.test.ts(x)`） |
| `npx vitest run src/lib/tags` | 一部の単体テストだけ実行 |
| `npm run test:e2e` | E2E（Playwright、ポート 3100 でビルドして起動）。Supabase が動いていればタグ・会話の画面も通す（データは `supabase/seed.sql`） |
| `npx playwright test e2e/owner.spec.ts` | 一部の E2E だけ実行 |
| `npm run test:db` | DB のテスト（pgTAP、`supabase/tests/database/`。ローカルの Supabase が必要） |
| `npm run db:types` | DB から `src/lib/supabase/database.types.ts` を作り直す（マイグレーションを変えたら必ず） |
| `npm run db:start` / `npm run db:stop` | ローカルの Supabase の起動・停止 |
| `npm run tags:issue -- --lot <ロット> --count <数> --base-url <URL>` | タグ ID の発行（運営用、`SUPABASE_SECRET_KEY` が必要。本番ドメインが決まるまで仮） |

終わる前に `npm run lint`、`npm run typecheck`、`npm test` を通す。DB や画面を変えたら `npm run test:db`、`npm run test:e2e` も。
失敗したら、直している間は失敗したテストだけを再実行する。

クラウドのセッションでは Docker が止まっていることがある。`dockerd &` で起動してから `npm run db:start`。
Playwright は環境に入っている版（1.63.0）に合わせて固定している。

## フォルダ構成

```
src/
  app/                      画面（App Router）
    page.tsx                トップページ
    t/[id]/                 拾った人用のタグの画面（状態で出し分け、D-008）と連絡フォーム（contact/）
    c/[token]/              拾った人の会話（一時リンク、D-010）
    (owner)/                持ち主の画面（login, register/[id], items, conversations/[id], account）
    api/cron/purge/         記録の自動削除（Vercel Cron、CRON_SECRET で保護）
    terms/, privacy/        規約・プライバシーポリシー（たたき台）
  components/               画面をまたいで使う部品（メッセージ一覧・入力、通報フォーム）
  lib/
    supabase/               client.ts（ブラウザ）/ server.ts（サーバー、cookie）/ public.ts（未ログイン）/ admin.ts（service_role）/ database.types.ts（生成物）
    tags/                   タグ ID の生成・判定・発行、拾った人用の読み取り
    items/                  入力チェック
    auth/                   ログイン中の利用者、ログイン後の戻り先
    conversations/          一時トークン、拾った人の cookie、表示用の文言
    notify/                 メールの送り方（mailer.ts）と本文（templates.ts）
    photos/                 写真の読み込み・縮小・EXIF 削除・保存
    safety/                 回数制限、IP のハッシュ
    env.ts, site.ts         公開してよい環境変数、サイトの URL
  proxy.ts                  ログインのセッション更新（持ち主の画面だけ）
supabase/
  migrations/               DB の変更はすべてここ（YYYYMMDDHHMMSS_名前.sql）
  tests/database/           pgTAP のテスト
  seed.sql                  ローカル・E2E 用のデータ
  templates/                認証メールのテンプレート
  config.jsonc              ローカルの Supabase 設定
scripts/                    運営用スクリプト（タグ ID の発行）
e2e/                        Playwright のテスト（helpers.ts, local-supabase.ts）
docs/                       本番手順・試験配布の手順
.claude/                    エージェント・コマンド・タスク・設計判断・進捗
```

## コードの書き方のルール

### 全体

- 文言・コメント・コミットメッセージは日本語。拾った人は子どもや年配の人かもしれないので、やさしい言葉で書く。
- import は `@/` の別名（`@/lib/...`）を使う。同じフォルダ内は相対パス。
- ファイル名は kebab-case（`item-form.tsx`、`rate-limit.ts`）。
- ロジックは `src/lib/` に置き、画面や Server Action からは呼ぶだけにする。テストしやすいように、外部への依存（RPC やメール送信）は引数で差し替えられる形にする（例: `src/lib/tags/public.ts`）。
- 単体テストは対象と同じフォルダに `*.test.ts` で置く。テスト名は日本語で「何がどうなるか」を書く。
- 依存パッケージは増やさない。必要なら理由を書いて提案する。

### Next.js

- 既定は Server Component。`"use client"` はフォームなど操作が必要な部品だけに付ける（`*-form.tsx` など）。
- データの変更は Server Action（`actions.ts`、先頭に `"use server"`）で行う。戻り値は `{ error?: string }` のような状態の型にして、`useActionState` で表示する。
- 動的なデータを読む部分は `<Suspense>` で囲む（`cacheComponents` が有効なため）。
- 拾った人用ページ（`/t/*`, `/c/*`）は軽く速く。cookie に頼らず、公開キーかサーバー経由で必要な列だけを返す。

### Supabase とデータ

- DB の変更は必ず `supabase/migrations/` の新しいマイグレーションで行う。既存のマイグレーションは書き換えない。本番 DB を直接触らない。
- マイグレーションの先頭に「方針」のコメントを書く。新しいテーブルには同じファイルで RLS を有効にしてポリシーを書く。
- 未ログインの利用者にはテーブルを開けず、関数（例: `get_tag_public()`）だけを実行させる（D-006）。拾った人の操作は service_role からだけ呼べる `finder_*` 関数で行う（D-010）。
- `select('*')` を使わず、必要な列だけを選ぶ。持ち主の氏名・メール・電話を拾った人に返すコードを書かない。
- 生成された型は RPC の戻り値を null にならない扱いにすることがある。呼ぶ側で null を考える。
- service_role（`createAdminClient()`）はサーバー側だけで使い、使う場所を絞る。サーバー専用のファイルには `import "server-only"` を付ける。

### 安全・プライバシー

- 秘密の値は `NEXT_PUBLIC_` を付けない。秘密情報をコード・ログ・コミットに入れない。`.env*` は読まない。
- 新しい環境変数は `.env.example` に名前と説明だけを書く。
- タグ ID・トークンは暗号学的に安全な乱数（`crypto.getRandomValues` など）で作る。一時トークンは DB にハッシュだけを保存する。
- 送信系の処理には回数制限（`src/lib/safety/rate-limit.ts` の `LIMITS` と `allow()`）をかける。DB に届かないときは止める側に倒す。
- 写真は EXIF を消してから保存する（`src/lib/photos/`）。
- 通知メールには会話の本文を入れない（D-011）。メールの送り方は `src/lib/notify/mailer.ts` に1か所でまとめる。
- エラーのログにはコードだけを出し、個人情報や本文を出さない（例: `console.error("... failed", error?.code)`）。
- ブロックされていることは相手に分からない文言にする。

## 開発の進め方

`.claude/` の仕組みで進める（D-004）。中身はそれぞれのファイルが正。

- エージェント: `.claude/agents/`（architect 設計 / developer 実装 / tester テスト / reviewer レビュー / scheduler 進捗）
- コマンド: `/morning` `/plan` `/build` `/status` `/review` `/checkpoint` `/parallel`（`.claude/commands/`）
- タスク: `.claude/tasks/` に1タスク1ファイル（書式は `.claude/tasks/README.md`）
- 設計判断は `.claude/decisions.md` に D-番号で追記し、進捗は `.claude/progress.md`、引き継ぎは `.claude/checkpoint.md`
- ブランチを切って作業し、PR を出して main にマージする（squash）。`git push --force` はしない。
