alter table public.automations drop constraint automations_action_check;
alter table public.automations add constraint automations_action_check
  check (action in ('ai_extract', 'send_email', 'send_sms', 'set_cell', 'flow'));

create or replace function private.automations_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  trigger_type text;
  fields text[];
  bad integer;
  recipient jsonb;
  wanted_type text;
  target_type text;
  target_options jsonb;
  mode text;
  value_type text;
begin
  if new.trigger = 'item_created' then
    if new.trigger_column_id is not null then
      raise exception 'an item-created trigger has no column' using errcode = '22023';
    end if;
  else
    if new.trigger_column_id is null then
      raise exception 'pick the column that starts the automation' using errcode = '22023';
    end if;
    select c.type into trigger_type
    from public.board_columns c
    where c.id = new.trigger_column_id
      and c.board = 'custom'
      and c.board_id = new.board_id
      and c.deleted_at is null;
    if trigger_type is null then
      raise exception 'the trigger column must be on this board' using errcode = '22023';
    end if;
    if new.trigger = 'file_added' and trigger_type <> 'file' then
      raise exception 'a file trigger needs a Files column' using errcode = '22023';
    end if;
    if new.trigger = 'status_is' then
      if trigger_type <> 'status' then
        raise exception 'a status trigger needs a Status column' using errcode = '22023';
      end if;
      if new.config ? 'status' and jsonb_typeof(new.config -> 'status') not in ('string', 'null') then
        raise exception 'config.status must be a label value' using errcode = '22023';
      end if;
    end if;
  end if;

  if new.action = 'ai_extract' then
    if new.trigger <> 'file_added' then
      raise exception 'AI extraction runs when a file is added' using errcode = '22023';
    end if;
    if jsonb_typeof(new.config -> 'fields') is distinct from 'array' then
      raise exception 'config.fields must be an array of column ids' using errcode = '22023';
    end if;
    select coalesce(array_agg(value), '{}') into fields
    from jsonb_array_elements_text(new.config -> 'fields');
    if array_length(fields, 1) is null then
      raise exception 'pick at least one column to fill' using errcode = '22023';
    end if;
    select count(*) into bad
    from unnest(fields) as f
    where f = new.trigger_column_id::text
      or not exists (
        select 1 from public.board_columns c
        where c.id::text = f
          and c.board_id = new.board_id
          and c.type <> 'file'
          and c.deleted_at is null
      );
    if bad > 0 then
      raise exception 'config.fields must name non-file columns on this board' using errcode = '22023';
    end if;
  elsif new.action in ('send_email', 'send_sms') then
    wanted_type := case when new.action = 'send_email' then 'email' else 'phone' end;
    recipient := new.config -> 'to';
    if jsonb_typeof(recipient) is distinct from 'object' then
      raise exception 'pick who to send to' using errcode = '22023';
    end if;
    if recipient ->> 'kind' = 'column' then
      if not exists (
        select 1 from public.board_columns c
        where c.id::text = recipient ->> 'column_id'
          and c.board_id = new.board_id
          and c.type = wanted_type
          and c.deleted_at is null
      ) then
        raise exception 'the recipient must be a % column on this board',
          case when new.action = 'send_email' then 'Email' else 'Phone' end
          using errcode = '22023';
      end if;
    elsif recipient ->> 'kind' = 'fixed' then
      if coalesce(trim(recipient ->> 'value'), '') = '' then
        raise exception 'enter who to send to' using errcode = '22023';
      end if;
    else
      raise exception 'pick who to send to' using errcode = '22023';
    end if;
    if coalesce(trim(new.config ->> 'body'), '') = '' then
      raise exception 'write the message' using errcode = '22023';
    end if;
    if new.action = 'send_email' and coalesce(trim(new.config ->> 'subject'), '') = '' then
      raise exception 'give the email a subject' using errcode = '22023';
    end if;
  elsif new.action = 'set_cell' then
    select c.type, c.options into target_type, target_options
    from public.board_columns c
    where c.id::text = new.config ->> 'column_id'
      and c.board_id = new.board_id
      and c.type <> 'file'
      and c.deleted_at is null;
    if target_type is null then
      raise exception 'pick a column to set' using errcode = '22023';
    end if;
    if new.config ->> 'column_id' = new.trigger_column_id::text then
      raise exception 'the cell to set must be a different column from the trigger' using errcode = '22023';
    end if;
    mode := coalesce(new.config ->> 'mode', 'value');
    if mode not in ('value', 'today', 'clear') then
      raise exception 'config.mode must be value, today or clear' using errcode = '22023';
    end if;
    if mode = 'today' then
      if target_type <> 'date' then
        raise exception 'only a date column can be set to today' using errcode = '22023';
      end if;
      if new.config ? 'offset_days' and jsonb_typeof(new.config -> 'offset_days') <> 'number' then
        raise exception 'config.offset_days must be a number' using errcode = '22023';
      end if;
    elsif mode = 'value' then
      value_type := jsonb_typeof(new.config -> 'value');
      if value_type is null or value_type = 'null' then
        raise exception 'enter the value to set' using errcode = '22023';
      end if;
      if target_type = 'status' then
        if value_type <> 'string' or not exists (
          select 1 from jsonb_array_elements(coalesce(target_options, '[]'::jsonb)) as o
          where o ->> 'value' = new.config ->> 'value'
        ) then
          raise exception 'pick one of the column''s labels' using errcode = '22023';
        end if;
      elsif target_type = 'checkbox' then
        if value_type <> 'boolean' then
          raise exception 'a checkbox is set to true or false' using errcode = '22023';
        end if;
      elsif target_type = 'number' then
        if value_type <> 'number' then
          raise exception 'enter a number' using errcode = '22023';
        end if;
      elsif target_type = 'date' then
        if value_type <> 'string' or new.config ->> 'value' !~ '^\d{4}-\d{2}-\d{2}$' then
          raise exception 'enter a date as YYYY-MM-DD' using errcode = '22023';
        end if;
      elsif value_type <> 'string' or coalesce(trim(new.config ->> 'value'), '') = '' then
        raise exception 'enter the value to set' using errcode = '22023';
      end if;
    end if;
  elsif new.action = 'flow' then
    if jsonb_typeof(new.config -> 'flow') is distinct from 'object' then
      raise exception 'config.flow must describe the steps' using errcode = '22023';
    end if;
    if jsonb_typeof(new.config -> 'flow' -> 'steps') is distinct from 'array'
      or jsonb_typeof(new.config -> 'flow' -> 'edges') is distinct from 'array' then
      raise exception 'config.flow needs steps and edges' using errcode = '22023';
    end if;
    if jsonb_array_length(new.config -> 'flow' -> 'steps') > 40
      or jsonb_array_length(new.config -> 'flow' -> 'edges') > 120 then
      raise exception 'a flow can have up to 40 steps' using errcode = '22023';
    end if;
    select count(*) into bad
    from jsonb_array_elements(new.config -> 'flow' -> 'steps') as s
    where jsonb_typeof(s) is distinct from 'object'
      or jsonb_typeof(s -> 'id') is distinct from 'string'
      or coalesce(s ->> 'kind', '') not in ('condition', 'set_cell', 'send_email', 'send_sms', 'ai_extract')
      or jsonb_typeof(s -> 'config') is distinct from 'object';
    if bad > 0 then
      raise exception 'every step needs an id, a kind and its settings' using errcode = '22023';
    end if;
    if new.trigger <> 'file_added' and exists (
      select 1 from jsonb_array_elements(new.config -> 'flow' -> 'steps') as s
      where s ->> 'kind' = 'ai_extract'
    ) then
      raise exception 'AI extraction runs when a file is added' using errcode = '22023';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.requeue_automation_job(job_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_crm_member()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.automation_jobs j
  set status = 'queued',
      attempts = 0,
      error = null,
      result = case
        when exists (
          select 1 from public.automations a
          where a.id = j.automation_id and a.action = 'flow'
        ) then j.result
        else null
      end,
      started_at = null,
      finished_at = null
  where j.id = job_id
    and j.status = 'failed';
end;
$$;
revoke all on function public.requeue_automation_job(uuid) from public, anon;
grant execute on function public.requeue_automation_job(uuid) to authenticated;
