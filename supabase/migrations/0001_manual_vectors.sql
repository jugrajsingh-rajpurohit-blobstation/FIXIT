-- Enable pgvector extension for hybrid semantic + full-text manual retrieval
create extension if not exists vector;

-- ============================================================================
-- 1. Core Domain Tables: Sections, Devices, Manuals, Chunks (No Auth Required)
-- ============================================================================

create table if not exists public.sections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default '00000000-0000-0000-0000-000000000001',
  name text not null,
  icon text not null default 'wrench',
  description text,
  created_at timestamptz not null default now()
);

create index if not exists sections_user_id_idx on public.sections(user_id);

create table if not exists public.devices (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.sections(id) on delete cascade,
  user_id uuid not null default '00000000-0000-0000-0000-000000000001',
  name text not null,
  brand text,
  model_number text,
  normalized_model text,
  serial_number text,
  category text,
  photo_url text,
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists devices_section_id_idx on public.devices(section_id);
create index if not exists devices_user_id_idx on public.devices(user_id);
create index if not exists devices_normalized_model_idx on public.devices(normalized_model);

create table if not exists public.manuals (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  user_id uuid not null default '00000000-0000-0000-0000-000000000001',
  source_type text not null check (source_type in ('upload', 'finder_pdf', 'ifixit', 'archive_org', 'web_guide')),
  title text not null,
  source_url text,
  storage_path text,
  file_sha256 text,
  page_count int not null default 0,
  chunk_count int not null default 0,
  ocr_page_count int not null default 0,
  covered_models text[] not null default '{}',
  doc_type text not null default 'user' check (doc_type in ('user', 'service', 'install', 'other')),
  embedding_model text not null default 'gemini-embedding-001',
  embedding_dims int not null default 768,
  status text not null default 'queued' check (status in ('queued', 'processing', 'ready', 'failed')),
  error_message text,
  created_at timestamptz not null default now()
);

create index if not exists manuals_device_id_idx on public.manuals(device_id);
create index if not exists manuals_user_id_idx on public.manuals(user_id);
create index if not exists manuals_sha_device_idx on public.manuals(device_id, file_sha256);

create table if not exists public.manual_chunks (
  id uuid primary key default gen_random_uuid(),
  manual_id uuid not null references public.manuals(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  user_id uuid not null default '00000000-0000-0000-0000-000000000001',
  chunk_index int not null,
  page_start int not null,
  page_end int not null,
  section_path text,
  chunk_type text not null default 'body' check (chunk_type in ('body', 'procedure', 'error_code', 'safety', 'spec_table')),
  content text not null,
  token_count int not null default 0,
  image_refs jsonb not null default '[]'::jsonb,
  embedding vector(768) not null,
  fts tsvector generated always as (
    to_tsvector('english', coalesce(section_path, '') || ' ' || content)
  ) stored,
  unique (manual_id, chunk_index)
);

create index if not exists manual_chunks_device_id_idx on public.manual_chunks(device_id);
create index if not exists manual_chunks_manual_id_idx on public.manual_chunks(manual_id);
create index if not exists manual_chunks_fts_gin_idx on public.manual_chunks using gin (fts);
create index if not exists manual_chunks_embedding_hnsw_idx
  on public.manual_chunks using hnsw (embedding vector_cosine_ops)
  with (m = 16, ef_construction = 64);

-- ============================================================================
-- 2. Manual Finder Candidates, Caching, Quotas
-- ============================================================================

create table if not exists public.manual_candidates (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  user_id uuid not null default '00000000-0000-0000-0000-000000000001',
  url text not null,
  domain text not null,
  title text not null,
  snippet text,
  provider text not null,
  heuristic_score double precision not null default 0,
  verified boolean not null default false,
  verified_model_match boolean not null default false,
  verification_notes text,
  page_count int,
  status text not null default 'found' check (status in ('found', 'verified', 'imported', 'rejected')),
  created_at timestamptz not null default now(),
  unique (device_id, url)
);

create index if not exists manual_candidates_device_id_idx on public.manual_candidates(device_id);

create table if not exists public.search_cache (
  cache_key text primary key,
  provider text not null,
  results jsonb not null,
  fetched_at timestamptz not null default now()
);

create index if not exists search_cache_fetched_at_idx on public.search_cache(fetched_at);

create table if not exists public.api_usage (
  provider text not null,
  period text not null,
  count int not null default 0,
  quota_limit int not null,
  updated_at timestamptz not null default now(),
  primary key (provider, period)
);

-- ============================================================================
-- 3. Conversations, Messages, Retrieval Logs, Parts & Reserved Visuals
-- ============================================================================

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  user_id uuid not null default '00000000-0000-0000-0000-000000000001',
  title text not null,
  issue_summary text,
  status text not null default 'open' check (status in ('open', 'resolved', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists conversations_device_id_idx on public.conversations(device_id);
create index if not exists conversations_user_id_idx on public.conversations(user_id);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null default '00000000-0000-0000-0000-000000000001',
  role text not null check (role in ('user', 'assistant', 'system')),
  content_markdown text not null,
  structured_solution jsonb,
  sources jsonb not null default '[]'::jsonb,
  attachments jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists messages_conversation_id_idx on public.messages(conversation_id, created_at);

create table if not exists public.retrieval_logs (
  id uuid primary key default gen_random_uuid(),
  message_id uuid references public.messages(id) on delete cascade,
  user_id uuid not null default '00000000-0000-0000-0000-000000000001',
  original_query text not null,
  rewritten_queries jsonb not null default '[]'::jsonb,
  chunk_ids uuid[] not null default '{}',
  scores jsonb not null default '{}'::jsonb,
  used_web boolean not null default false,
  latency_ms int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.parts_cache (
  id uuid primary key default gen_random_uuid(),
  query_key text unique not null,
  part_name text,
  part_number text,
  offers jsonb not null default '[]'::jsonb,
  fetched_at timestamptz not null default now()
);

create table if not exists public.saved_parts (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  user_id uuid not null default '00000000-0000-0000-0000-000000000001',
  part_name text not null,
  part_number text,
  notes text,
  offers jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists saved_parts_device_id_idx on public.saved_parts(device_id);

create table if not exists public.generated_visuals (
  id uuid primary key default gen_random_uuid(),
  message_id uuid references public.messages(id) on delete cascade,
  user_id uuid not null default '00000000-0000-0000-0000-000000000001',
  visual_type text not null,
  asset_url text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 4. Hybrid Search RPC (Vector Cosine + FTS + Reciprocal Rank Fusion)
-- ============================================================================

create or replace function public.match_manual_chunks(
  query_embedding vector(768),
  query_text text,
  match_device_id uuid,
  match_count int default 20
)
returns table (
  chunk_id uuid,
  manual_id uuid,
  chunk_index int,
  content text,
  page_start int,
  page_end int,
  section_path text,
  chunk_type text,
  image_refs jsonb,
  rrf_score double precision,
  vector_rank bigint,
  fts_rank bigint
)
language sql
stable
security definer
set search_path = public
as $$
  with semantic as (
    select
      mc.id,
      row_number() over (order by mc.embedding <=> query_embedding) as rank_ix
    from public.manual_chunks mc
    where mc.device_id = match_device_id
    order by mc.embedding <=> query_embedding
    limit 30
  ),
  keyword as (
    select
      mc.id,
      row_number() over (
        order by ts_rank_cd(mc.fts, websearch_to_tsquery('english', query_text)) desc
      ) as rank_ix
    from public.manual_chunks mc
    where mc.device_id = match_device_id
      and coalesce(trim(query_text), '') <> ''
      and mc.fts @@ websearch_to_tsquery('english', query_text)
    order by ts_rank_cd(mc.fts, websearch_to_tsquery('english', query_text)) desc
    limit 30
  ),
  fused as (
    select
      coalesce(s.id, k.id) as id,
      coalesce(1.0 / (60.0 + s.rank_ix), 0.0) +
      coalesce(1.0 / (60.0 + k.rank_ix), 0.0) as score,
      s.rank_ix as v_rank,
      k.rank_ix as f_rank
    from semantic s
    full outer join keyword k on s.id = k.id
  )
  select
    mc.id as chunk_id,
    mc.manual_id,
    mc.chunk_index,
    mc.content,
    mc.page_start,
    mc.page_end,
    mc.section_path,
    mc.chunk_type,
    mc.image_refs,
    f.score as rrf_score,
    f.v_rank as vector_rank,
    f.f_rank as fts_rank
  from fused f
  join public.manual_chunks mc on mc.id = f.id
  order by f.score desc
  limit match_count;
$$;

-- Atomic quota guard increment helper
create or replace function public.consume_api_quota(
  p_provider text,
  p_period text,
  p_limit int,
  p_amount int default 1
)
returns table (
  allowed boolean,
  current_count int,
  quota_limit int
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  insert into public.api_usage (provider, period, count, quota_limit, updated_at)
  values (p_provider, p_period, 0, p_limit, now())
  on conflict (provider, period) do update
    set quota_limit = excluded.quota_limit;

  update public.api_usage
  set count = count + p_amount,
      updated_at = now()
  where provider = p_provider
    and period = p_period
    and count + p_amount <= p_limit
  returning count into v_count;

  if found then
    return query select true, v_count, p_limit;
  else
    select count into v_count
    from public.api_usage
    where provider = p_provider and period = p_period;
    return query select false, coalesce(v_count, p_limit), p_limit;
  end if;
end;
$$;

-- ============================================================================
-- 5. Row Level Security & Service Role Grants
-- ============================================================================

-- Idempotently remove auth.users FKs if upgrading from an earlier migration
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

alter table public.sections enable row level security;
alter table public.devices enable row level security;
alter table public.manuals enable row level security;
alter table public.manual_chunks enable row level security;
alter table public.manual_candidates enable row level security;
alter table public.search_cache enable row level security;
alter table public.api_usage enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.retrieval_logs enable row level security;
alter table public.parts_cache enable row level security;
alter table public.saved_parts enable row level security;
alter table public.generated_visuals enable row level security;

-- ============================================================================
-- 6. Storage Bucket (Private 'manuals' bucket, accessed via server signed URLs)
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'manuals',
  'manuals',
  false,
  26214400, -- 25 MB limit
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
