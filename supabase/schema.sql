-- ============================================
-- WhatsApp AI Agent — Supabase Schema
-- ============================================

-- Enable UUID generation
create extension if not exists "uuid-ossp";

-- ============================================
-- Conversations table
-- ============================================
create table if not exists conversations (
  id uuid primary key default uuid_generate_v4(),
  phone_number text unique not null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- ============================================
-- Messages table
-- ============================================
create table if not exists messages (
  id uuid primary key default uuid_generate_v4(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  created_at timestamptz default now()
);

-- Index for faster message lookups
create index if not exists idx_messages_conversation_id on messages(conversation_id);
create index if not exists idx_messages_created_at on messages(created_at);
create index if not exists idx_conversations_updated_at on conversations(updated_at);

-- ============================================
-- Enable Realtime
-- ============================================
alter publication supabase_realtime add table conversations;
alter publication supabase_realtime add table messages;

-- ============================================
-- RLS Policies
-- ============================================

-- Enable RLS
alter table conversations enable row level security;
alter table messages enable row level security;

-- Service role can do everything (bypasses RLS by default, but explicit for clarity)
create policy "Service role full access on conversations"
  on conversations for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

create policy "Service role full access on messages"
  on messages for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

-- Authenticated users can read conversations
create policy "Authenticated users can read conversations"
  on conversations for select
  using (auth.role() = 'authenticated');

-- Authenticated users can read messages
create policy "Authenticated users can read messages"
  on messages for select
  using (auth.role() = 'authenticated');

-- ============================================
-- Auto-update updated_at on conversations
-- ============================================
create or replace function update_updated_at_column()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger update_conversations_updated_at
  before update on conversations
  for each row
  execute function update_updated_at_column();
