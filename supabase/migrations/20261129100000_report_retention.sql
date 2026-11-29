-- T-009: 通報の記録を自動削除の対象に入れる
--
-- 方針
-- - purge_expired_data() を置き換え、作成から1年たった public.reports を消す処理を足す。
--   それ以外の処理（回数制限・IP ハッシュ・ブロック・90日たった会話と写真のパス）は
--   20261127160000_safety.sql のときと同じ。
-- - 通報の保存期間（1年）はプライバシーポリシー（src/app/privacy/page.tsx の「通報の記録」〔1年〕）に合わせている。
--   期間を変えるときは、この関数の interval とポリシーの文言を同時に直す（新しいマイグレーションで置き換える）。
-- - 戻り値（photo_path）と権限（service_role だけ）は変えない。/api/cron/purge 側の変更は不要。

create or replace function public.purge_expired_data()
returns table (photo_path text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.rate_events where created_at < now() - interval '1 day';
  update public.conversations set finder_ip_hash = null
    where finder_ip_hash is not null and created_at < now() - interval '7 days';
  delete from public.blocked_senders where until < now();

  -- 通報の記録: 作成から1年（プライバシーポリシーの〔1年〕と合わせる）
  delete from public.reports where created_at < now() - interval '1 year';

  create temp table if not exists purge_ids (id uuid) on commit drop;
  insert into purge_ids
    select c.id from public.conversations c
    where coalesce(c.closed_at, c.expires_at) < now() - interval '90 days';

  return query
    select m.photo_path from public.messages m
    where m.conversation_id in (select id from purge_ids)
      and m.photo_path is not null;

  delete from public.conversations where id in (select id from purge_ids);
end;
$$;

revoke all on function public.purge_expired_data() from public, anon, authenticated;
grant execute on function public.purge_expired_data() to service_role;
