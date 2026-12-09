-- عندك — Andek · 0005 · Storage buckets (no Base64 in DB, ever)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 5242880,
        array['image/webp','image/jpeg','image/png'])
on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 10485760,
        array['image/webp','image/jpeg','image/png','application/pdf'])
on conflict (id) do nothing;

-- media: رفع داخل مجلد المستخدم فقط، قراءة عامة عبر CDN
create policy media_upload_own on storage.objects for insert
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy media_update_own on storage.objects for update
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy media_read_public on storage.objects for select
  using (bucket_id = 'media');
-- documents: خاصة تماماً — المالك والإدارة (RLS على الجدول + سياسات تخزين)
create policy docs_upload_own on storage.objects for insert
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
create policy docs_read_own on storage.objects for select
  using (bucket_id = 'documents' and
    ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
