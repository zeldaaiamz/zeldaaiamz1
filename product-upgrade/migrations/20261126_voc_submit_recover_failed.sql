-- voc_submit_task must never reattach to a FAILED task unchanged.
-- If the same user / marketplace / ASIN set / count / scope already has a
-- recoverable failure (same rules as voc_manage_task 'recover'), requeue it
-- to the last paid station so the worker can continue from stored reviews
-- without collecting again. Unrecoverable failures fall through to a new task.
CREATE OR REPLACE FUNCTION public.voc_submit_task(p_id uuid, p_asins text, p_count integer, p_scope text, p_name text DEFAULT NULL::text)
 RETURNS voc_tasks
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); canonical text; result public.voc_tasks;
begin
 if uid is null then raise exception '请先登录';end if;
 if not public.voc_valid_asins(p_asins) or p_count not in (100,200,300,500) or p_scope not in ('include_variants','asin_only') then raise exception '任务参数无效';end if;
 select string_agg(x,'+' order by x) into canonical from unnest(string_to_array(p_asins,'+')) x;
 perform pg_advisory_xact_lock(hashtextextended(uid::text||canonical||p_count::text||p_scope,0));
 select * into result from public.voc_tasks where id=p_id;
 if found then
  if result.user_id<>uid or result.asins<>canonical or result.reviews_per_asin<>p_count or result.review_scope<>p_scope then raise exception '任务号与参数不一致';end if;
  if result.duplicate_of is not null then select * into result from public.voc_tasks where id=result.duplicate_of;end if;
 end if;
 if result.id is null then
  select * into result from public.voc_tasks where user_id=uid and marketplace='US' and duplicate_of is null and
  (select string_agg(x,'+' order by x) from unnest(string_to_array(asins,'+')) x)=canonical and reviews_per_asin=p_count and review_scope=p_scope order by created_at,id limit 1;
 end if;
 if result.id is not null then
  if result.status in ('排队中','抓评论','标注中','生成报告') then return result; end if;
  if result.status='完成' and result.report_path is not null then return result; end if;
  if result.status='失败'
     and result.execution_phase is not null
     and result.execution_phase in ('采集','标注','归集','生成旅程','生成报告')
     and (result.failure_reason is null or result.failure_reason not like '%评论库未收录%')
     and (result.execution_phase='采集' or coalesce(result.collected_count,0)>0)
  then
   update public.voc_tasks
     set status=case
       when execution_phase='采集' then '抓评论'
       when execution_phase='标注' then '标注中'
       when execution_phase in ('归集','生成旅程','生成报告') then '生成报告'
       else status end,
         failure_reason=null,
         waiting_reason='等待按原授权核对留底并恢复',
         control_state='active',
         next_check_at=null
   where id=result.id
   returning * into result;
   return result;
  end if;
  if result.id=p_id then raise exception '任务已失败且无法从留底恢复，请提交新任务'; end if;
  -- An older unrecoverable failure for the same parameters must not be returned.
 end if;
 insert into public.voc_tasks(id,user_id,asins,reviews_per_asin,review_scope,task_name,waiting_reason)
 values(p_id,uid,canonical,p_count,p_scope,nullif(left(trim(p_name),80),''),'等待预算核验；额度内自动处理') returning * into result;return result;
end;$function$;
