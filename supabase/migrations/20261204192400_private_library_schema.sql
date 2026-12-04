-- Biblioteca CPU Batán: esquema relacional, acceso privado y sincronización atómica.
create table if not exists public.library_sync_state (
  singleton boolean primary key default true check (singleton),
  updated_at timestamptz not null default now()
);

create table if not exists public.library_books (
  id text primary key,
  book_number text not null,
  title text not null,
  author text not null default '',
  category text not null default '',
  publish_year integer,
  total_copies integer not null default 1,
  available_copies integer not null default 1,
  status text not null default 'disponible',
  notes text,
  isbn text,
  publisher text,
  edition text,
  dewey_code text,
  topographic_signature text,
  barcode text not null default '',
  condition text,
  summary text
);

create table if not exists public.library_book_copies (
  copy_id text primary key,
  book_id text not null references public.library_books(id) on delete cascade,
  copy_number integer not null,
  barcode text not null default '',
  status text not null default 'disponible',
  condition text not null default 'bueno',
  shelf_location text,
  acquisition_date text,
  notes text
);
create index if not exists library_book_copies_book_id_idx on public.library_book_copies(book_id);

create table if not exists public.library_members (
  id text primary key,
  member_number text not null,
  name text not null,
  pavilion text not null default '',
  cell text not null default '',
  whatsapp text not null default '',
  status text not null default 'activo',
  registration_date text not null default '',
  max_allowed_loans integer not null default 3,
  current_loans_count integer not null default 0,
  total_loans_history integer not null default 0,
  notes text,
  barcode text,
  dni text,
  email text
);

create table if not exists public.library_loans (
  id text primary key,
  loan_number text not null,
  book_id text not null references public.library_books(id),
  book_number text not null default '',
  book_title text not null default '',
  book_author text not null default '',
  book_category text not null default '',
  book_barcode text not null default '',
  copy_number integer,
  copy_id text references public.library_book_copies(copy_id) on delete set null,
  member_id text not null references public.library_members(id),
  member_name text not null default '',
  member_pavilion text not null default '',
  member_cell text not null default '',
  member_whatsapp text not null default '',
  loan_date text not null,
  due_date text not null,
  return_date text,
  status text not null,
  renewals_count integer not null default 0,
  notes text
);
create index if not exists library_loans_book_id_idx on public.library_loans(book_id);
create index if not exists library_loans_member_id_idx on public.library_loans(member_id);
create index if not exists library_loans_status_due_date_idx on public.library_loans(status, due_date);

create table if not exists public.library_settings (
  singleton boolean primary key default true check (singleton),
  settings jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.library_sync_state enable row level security;
alter table public.library_books enable row level security;
alter table public.library_book_copies enable row level security;
alter table public.library_members enable row level security;
alter table public.library_loans enable row level security;
alter table public.library_settings enable row level security;

-- Direct table reads are restricted to the library's authorized account. Writes only go through the atomic RPC.
do $$
declare t text;
begin
  foreach t in array array['library_sync_state','library_books','library_book_copies','library_members','library_loans','library_settings'] loop
    execute format('drop policy if exists library_owner_read on public.%I', t);
    execute format('create policy library_owner_read on public.%I for select to authenticated using (lower(coalesce(auth.jwt()->>''email'','''')) = ''florenciaamor36@gmail.com'')', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate, references, trigger on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

create or replace function public.get_library_snapshot()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare v_updated timestamptz;
begin
  if lower(coalesce(auth.jwt()->>'email','')) <> 'florenciaamor36@gmail.com' then
    raise insufficient_privilege using message = 'No autorizado para acceder a la biblioteca.';
  end if;
  select updated_at into v_updated from public.library_sync_state where singleton = true;
  return jsonb_build_object(
    'updatedAt', v_updated,
    'data', jsonb_build_object(
      'books', coalesce((select jsonb_agg(jsonb_build_object(
        'id', b.id, 'bookNumber', b.book_number, 'title', b.title, 'author', b.author,
        'category', b.category, 'publishYear', b.publish_year, 'totalCopies', b.total_copies,
        'availableCopies', b.available_copies, 'status', b.status, 'notes', b.notes,
        'isbn', b.isbn, 'publisher', b.publisher, 'edition', b.edition, 'deweyCode', b.dewey_code,
        'topographicSignature', b.topographic_signature, 'barcode', b.barcode, 'condition', b.condition,
        'summary', b.summary, 'copiesList', coalesce((select jsonb_agg(jsonb_build_object(
          'copyId', c.copy_id, 'copyNumber', c.copy_number, 'barcode', c.barcode, 'status', c.status,
          'condition', c.condition, 'shelfLocation', c.shelf_location, 'acquisitionDate', c.acquisition_date,
          'notes', c.notes
        ) order by c.copy_number) from public.library_book_copies c where c.book_id = b.id), '[]'::jsonb)
      ) order by b.book_number) from public.library_books b), '[]'::jsonb),
      'members', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'memberNumber', m.member_number, 'name', m.name, 'pavilion', m.pavilion,
        'cell', m.cell, 'whatsapp', m.whatsapp, 'status', m.status, 'registrationDate', m.registration_date,
        'maxAllowedLoans', m.max_allowed_loans, 'currentLoansCount', m.current_loans_count,
        'totalLoansHistory', m.total_loans_history, 'notes', m.notes, 'barcode', m.barcode,
        'dni', m.dni, 'email', m.email
      ) order by m.member_number) from public.library_members m), '[]'::jsonb),
      'loans', coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.id, 'loanNumber', l.loan_number, 'bookId', l.book_id, 'bookNumber', l.book_number,
        'bookTitle', l.book_title, 'bookAuthor', l.book_author, 'bookCategory', l.book_category,
        'bookBarcode', l.book_barcode, 'copyNumber', l.copy_number, 'copyId', l.copy_id,
        'memberId', l.member_id, 'memberName', l.member_name, 'memberPavilion', l.member_pavilion,
        'memberCell', l.member_cell, 'memberWhatsapp', l.member_whatsapp, 'loanDate', l.loan_date,
        'dueDate', l.due_date, 'returnDate', l.return_date, 'status', l.status,
        'renewalsCount', l.renewals_count, 'notes', l.notes
      ) order by l.loan_date desc, l.loan_number) from public.library_loans l), '[]'::jsonb),
      'settings', (select s.settings from public.library_settings s where s.singleton = true)
    )
  );
end;
$$;

create or replace function public.save_library_snapshot(p_snapshot jsonb, p_expected_updated_at timestamptz default null)
returns timestamptz
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_current timestamptz;
  v_now timestamptz := clock_timestamp();
  v_book jsonb;
  v_copy jsonb;
  v_member jsonb;
  v_loan jsonb;
begin
  if lower(coalesce(auth.jwt()->>'email','')) <> 'florenciaamor36@gmail.com' then
    raise insufficient_privilege using message = 'No autorizado para modificar la biblioteca.';
  end if;
  if jsonb_typeof(p_snapshot->'books') <> 'array' or jsonb_typeof(p_snapshot->'members') <> 'array' or jsonb_typeof(p_snapshot->'loans') <> 'array' or jsonb_typeof(p_snapshot->'settings') <> 'object' then
    raise exception 'Formato de biblioteca inválido.' using errcode = '22023';
  end if;
  select updated_at into v_current from public.library_sync_state where singleton = true for update;
  if v_current is null then
    if p_expected_updated_at is not null or exists(select 1 from public.library_books) or exists(select 1 from public.library_members) or exists(select 1 from public.library_loans) then
      raise serialization_failure using message = 'Conflicto de sincronización; recargá antes de guardar.';
    end if;
  elsif p_expected_updated_at is null or p_expected_updated_at <> v_current then
    raise serialization_failure using message = 'La biblioteca cambió en otro dispositivo. Se necesita actualizar antes de guardar.';
  end if;

  delete from public.library_loans where true;
  delete from public.library_book_copies where true;
  delete from public.library_members where true;
  delete from public.library_books where true;

  for v_book in select value from jsonb_array_elements(p_snapshot->'books') loop
    insert into public.library_books(id,book_number,title,author,category,publish_year,total_copies,available_copies,status,notes,isbn,publisher,edition,dewey_code,topographic_signature,barcode,condition,summary)
    values (v_book->>'id',coalesce(v_book->>'bookNumber',''),coalesce(v_book->>'title',''),coalesce(v_book->>'author',''),coalesce(v_book->>'category',''),nullif(v_book->>'publishYear','')::integer,coalesce(nullif(v_book->>'totalCopies','')::integer,1),coalesce(nullif(v_book->>'availableCopies','')::integer,1),coalesce(v_book->>'status','disponible'),v_book->>'notes',v_book->>'isbn',v_book->>'publisher',v_book->>'edition',v_book->>'deweyCode',v_book->>'topographicSignature',coalesce(v_book->>'barcode',''),v_book->>'condition',v_book->>'summary');
    for v_copy in select value from jsonb_array_elements(coalesce(v_book->'copiesList','[]'::jsonb)) loop
      insert into public.library_book_copies(copy_id,book_id,copy_number,barcode,status,condition,shelf_location,acquisition_date,notes)
      values (v_copy->>'copyId',v_book->>'id',coalesce(nullif(v_copy->>'copyNumber','')::integer,1),coalesce(v_copy->>'barcode',''),coalesce(v_copy->>'status','disponible'),coalesce(v_copy->>'condition','bueno'),v_copy->>'shelfLocation',v_copy->>'acquisitionDate',v_copy->>'notes');
    end loop;
  end loop;

  for v_member in select value from jsonb_array_elements(p_snapshot->'members') loop
    insert into public.library_members(id,member_number,name,pavilion,cell,whatsapp,status,registration_date,max_allowed_loans,current_loans_count,total_loans_history,notes,barcode,dni,email)
    values (v_member->>'id',coalesce(v_member->>'memberNumber',''),coalesce(v_member->>'name',''),coalesce(v_member->>'pavilion',''),coalesce(v_member->>'cell',''),coalesce(v_member->>'whatsapp',''),coalesce(v_member->>'status','activo'),coalesce(v_member->>'registrationDate',''),coalesce(nullif(v_member->>'maxAllowedLoans','')::integer,3),coalesce(nullif(v_member->>'currentLoansCount','')::integer,0),coalesce(nullif(v_member->>'totalLoansHistory','')::integer,0),v_member->>'notes',v_member->>'barcode',v_member->>'dni',v_member->>'email');
  end loop;

  for v_loan in select value from jsonb_array_elements(p_snapshot->'loans') loop
    insert into public.library_loans(id,loan_number,book_id,book_number,book_title,book_author,book_category,book_barcode,copy_number,copy_id,member_id,member_name,member_pavilion,member_cell,member_whatsapp,loan_date,due_date,return_date,status,renewals_count,notes)
    values (v_loan->>'id',coalesce(v_loan->>'loanNumber',''),v_loan->>'bookId',coalesce(v_loan->>'bookNumber',''),coalesce(v_loan->>'bookTitle',''),coalesce(v_loan->>'bookAuthor',''),coalesce(v_loan->>'bookCategory',''),coalesce(v_loan->>'bookBarcode',''),nullif(v_loan->>'copyNumber','')::integer,nullif(v_loan->>'copyId',''),v_loan->>'memberId',coalesce(v_loan->>'memberName',''),coalesce(v_loan->>'memberPavilion',''),coalesce(v_loan->>'memberCell',''),coalesce(v_loan->>'memberWhatsapp',''),coalesce(v_loan->>'loanDate',''),coalesce(v_loan->>'dueDate',''),v_loan->>'returnDate',coalesce(v_loan->>'status','activo'),coalesce(nullif(v_loan->>'renewalsCount','')::integer,0),v_loan->>'notes');
  end loop;

  insert into public.library_settings(singleton,settings,updated_at) values (true,p_snapshot->'settings',v_now)
  on conflict(singleton) do update set settings=excluded.settings, updated_at=excluded.updated_at;
  insert into public.library_sync_state(singleton,updated_at) values (true,v_now)
  on conflict(singleton) do update set updated_at=excluded.updated_at;
  return v_now;
end;
$$;

revoke all on function public.get_library_snapshot() from public, anon, authenticated;
revoke all on function public.save_library_snapshot(jsonb,timestamptz) from public, anon, authenticated;
grant execute on function public.get_library_snapshot() to authenticated;
grant execute on function public.save_library_snapshot(jsonb,timestamptz) to authenticated;
