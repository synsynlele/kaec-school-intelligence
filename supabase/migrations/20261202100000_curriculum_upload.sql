-- Register administrator-supplied PDF sources without promoting extracted content.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ksi-curriculum-sources', 'ksi-curriculum-sources', false, 20971520, array['application/pdf']);

create policy "Platform curriculum admins can upload curriculum PDFs"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'ksi-curriculum-sources'
  and name ~ '^[a-f0-9]{64}[.]pdf$'
  and (select public.get_scheme_review_access())
);

create policy "Platform curriculum admins can read curriculum PDFs"
on storage.objects for select to authenticated
using (bucket_id = 'ksi-curriculum-sources' and (select public.get_scheme_review_access()));

alter table public.scheme_documents drop constraint scheme_documents_education_level_check;
alter table public.scheme_documents add constraint scheme_documents_education_level_check
  check (education_level in ('Primary','Junior Secondary','Senior Secondary'));

create function public.register_curriculum_pdf(target_workspace_id uuid, details jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  curriculum_name text := btrim(details->>'name');
  issuer text := btrim(details->>'authority');
  region text := btrim(details->>'jurisdiction');
  edition text := btrim(details->>'version');
  effective_year text := btrim(details->>'year');
  school_level text := btrim(details->>'education_level');
  subject text := btrim(details->>'subject');
  filename text := btrim(details->>'filename');
  source_key text := btrim(details->>'source_key');
  reference_url text := coalesce(nullif(btrim(details->>'url'),''),'urn:ksi:platform-upload');
  scope text[];
  source uuid;
  framework uuid;
  document uuid;
  existing public.scheme_documents%rowtype;
begin
  if not private.is_platform_access_admin()
     or not private.has_workspace_role(target_workspace_id,array['owner','admin','leader','teacher'])
     or not exists(select 1 from public.workspaces w where w.id=target_workspace_id
                   and w.workspace_type='school' and w.access_status='active') then
    raise exception 'An active school and platform curriculum admin access are required.';
  end if;

  if exists(select 1 from unnest(array[curriculum_name,issuer,region,edition,subject,filename]) field
            where coalesce(char_length(field),0) not between 1 and 250)
     or coalesce(effective_year,'') !~ '^[12][0-9]{3}$'
     or coalesce(school_level,'') not in ('Primary','Junior Secondary','Senior Secondary')
     or coalesce(filename,'') !~* '[.]pdf$'
     or coalesce(source_key,'') !~ '^[a-f0-9]{64}[.]pdf$'
     or (reference_url <> 'urn:ksi:platform-upload' and
         (reference_url !~ '^https?://[^[:space:]]+$' or char_length(reference_url) > 2048)) then
    raise exception 'Enter a valid source name, authority, jurisdiction, edition, year, level, subject and PDF.';
  end if;

  if jsonb_typeof(details->'classes') is distinct from 'array' then
    raise exception 'Enter the classes covered by this PDF.';
  end if;
  select array_agg(btrim(value) order by ordinality) into scope
  from jsonb_array_elements_text(details->'classes') with ordinality;
  if coalesce(cardinality(scope),0) not between 1 and 12
     or exists(select 1 from unnest(scope) value
               where coalesce(char_length(value),0) not between 1 and 80
                 or private.normalize_scheme_class_label(value)='')
     or cardinality(scope) <> (select count(distinct private.normalize_scheme_class_label(value)) from unnest(scope) value) then
    raise exception 'Enter 1 to 12 distinct class names.';
  end if;

  if not exists(select 1 from storage.objects where bucket_id='ksi-curriculum-sources' and name=source_key) then
    raise exception 'Upload the source PDF before registering it.';
  end if;

  insert into public.curriculum_sources (authority,jurisdiction,name,source_url,source_kind,verification_status)
  values (issuer,region,curriculum_name,reference_url,'state_scheme','registered')
  on conflict (authority,name,source_url) do nothing;

  select id into source from public.curriculum_sources
  where authority=issuer and name=curriculum_name and source_url=reference_url
    and jurisdiction=region and verification_status<>'retired';
  if source is null then raise exception 'This source is retired or its jurisdiction differs.'; end if;

  insert into public.curriculum_frameworks (source_id,name,version_label,education_level,effective_from)
  values (source,curriculum_name,edition,school_level,make_date(effective_year::integer,1,1))
  on conflict (source_id,version_label,education_level) do nothing;

  select id into framework from public.curriculum_frameworks
  where source_id=source and version_label=edition and education_level=school_level
    and effective_from=make_date(effective_year::integer,1,1) and status<>'retired'
  for no key update;
  if framework is null then raise exception 'Use a new edition label or restore the matching framework.'; end if;

  insert into public.scheme_documents (
    source_id,framework_id,original_filename,subject_name,education_level,class_scope,metadata
  ) values (
    source,framework,filename,subject,school_level,scope,
    jsonb_build_object('pdf_storage_key',source_key,'registered_by',auth.uid())
  )
  on conflict (framework_id,original_filename) do nothing
  returning id into document;

  if document is not null then return document; end if;

  select * into existing from public.scheme_documents
  where framework_id=framework and original_filename=filename;
  if existing.metadata->>'pdf_storage_key' is distinct from source_key
     or existing.subject_name is distinct from subject
     or existing.class_scope is distinct from scope
     or existing.archived_at is not null then
    raise exception 'This edition already contains a different or archived PDF with that filename.';
  end if;
  return existing.id;
end;
$$;

revoke all on function public.register_curriculum_pdf(uuid,jsonb) from public,anon;
grant execute on function public.register_curriculum_pdf(uuid,jsonb) to authenticated;
