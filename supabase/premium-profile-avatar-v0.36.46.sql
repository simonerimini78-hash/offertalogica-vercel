create table public.premium_profile_avatars (
  user_id uuid primary key references public.premium_profiles(id) on delete cascade,
  image_data text not null check (length(image_data) <= 180000 and image_data ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$')
);
alter table public.premium_profile_avatars enable row level security;
revoke all on public.premium_profile_avatars from public, anon, authenticated;
grant select, insert, update, delete on public.premium_profile_avatars to authenticated;
create policy avatar_read_own on public.premium_profile_avatars for select to authenticated using ((select auth.uid()) = user_id);
create policy avatar_insert_own on public.premium_profile_avatars for insert to authenticated with check ((select auth.uid()) = user_id);
create policy avatar_update_own on public.premium_profile_avatars for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy avatar_delete_own on public.premium_profile_avatars for delete to authenticated using ((select auth.uid()) = user_id);
