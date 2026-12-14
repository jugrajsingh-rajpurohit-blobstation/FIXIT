-- Run this in Supabase SQL Editor if 0001_manual_vectors.sql was previously executed
-- Removes auth.users foreign keys and grants full schema access to service_role.

alter table public.sections drop constraint if exists sections_user_id_fkey;
alter table public.devices drop constraint if exists devices_user_id_fkey;
alter table public.manuals drop constraint if exists manuals_user_id_fkey;
alter table public.manual_chunks drop constraint if exists manual_chunks_user_id_fkey;
alter table public.manual_candidates drop constraint if exists manual_candidates_user_id_fkey;
alter table public.conversations drop constraint if exists conversations_user_id_fkey;
alter table public.messages drop constraint if exists messages_user_id_fkey;
alter table public.retrieval_logs drop constraint if exists retrieval_logs_user_id_fkey;
alter table public.saved_parts drop constraint if exists saved_parts_user_id_fkey;
alter table public.generated_visuals drop constraint if exists generated_visuals_user_id_fkey;

alter table public.sections alter column user_id set default '00000000-0000-0000-0000-000000000001';
alter table public.devices alter column user_id set default '00000000-0000-0000-0000-000000000001';
alter table public.manuals alter column user_id set default '00000000-0000-0000-0000-000000000001';
alter table public.manual_chunks alter column user_id set default '00000000-0000-0000-0000-000000000001';
alter table public.manual_candidates alter column user_id set default '00000000-0000-0000-0000-000000000001';
alter table public.conversations alter column user_id set default '00000000-0000-0000-0000-000000000001';
alter table public.messages alter column user_id set default '00000000-0000-0000-0000-000000000001';
alter table public.retrieval_logs alter column user_id set default '00000000-0000-0000-0000-000000000001';
alter table public.saved_parts alter column user_id set default '00000000-0000-0000-0000-000000000001';
alter table public.generated_visuals alter column user_id set default '00000000-0000-0000-0000-000000000001';

grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant all on functions to service_role;
