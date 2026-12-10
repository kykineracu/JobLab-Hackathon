alter table public.cases add column ai_review_enabled boolean not null default false;

insert into public.companies (id, name) values ('7a010000-0000-4000-8000-000000000003', 'Учебный кейс')
on conflict (id) do nothing;

-- Public lesson content mirrored in src/lesson-cases.json for offline demo.
insert into public.cases
  (id, company_id, slug, title, role, duration_minutes, brief, materials, answer_instructions, published_at, ai_review_enabled)
values
  (
    '7a020000-0000-4000-8000-000000000007', '7a010000-0000-4000-8000-000000000003', 'mobile-checkout-funnel', 'Где пользователи теряются при покупке', 'Начинающий маркетолог / продуктовый аналитик', 25,
    'Учебный интернет-магазин продаёт товары через мобильное приложение. Команда хочет понять, какой этап покупки проверить в первую очередь. Какой переход вы бы выбрали для первоочередной проверки, почему и как проверили бы одну возможную причину потерь?',
    '[{"id":"funnel","title":"Мобильная воронка","content":"Закрытая последовательная воронка: 1 000 уникальных пользователей начали путь 1–7 ноября 2026 года. Для каждого учтён только первый проход. Каждый следующий этап засчитывается лишь после предыдущего. Завершение покупки отслеживали в течение семи дней после начала пути.\n\nОткрыли карточку товара — 1 000\nДобавили товар в корзину — 600\nНачали оформление заказа — 480\nЗавершили покупку — 240"},{"id":"data","title":"Что известно команде","content":"Данные вымышленные. Команда не располагает данными о цене, стоимости доставки, технических ошибках или причинах выхода. Считайте, что события отслеживаются одинаково на всех этапах. Перед экспериментом это следует дополнительно проверить."}]',
    'Напишите 5–8 предложений: сравните переходы с расчётами, укажите выбранный переход, сформулируйте гипотезу, способ её проверки и метрику результата. Если выбираете переход не с наибольшим процентом потерь, обоснуйте выбор.', now(), true
  ),
  (
    '7a020000-0000-4000-8000-000000000008', '7a010000-0000-4000-8000-000000000003', 'delivery-fee-js', 'Расчёт стоимости доставки в JavaScript', 'Начинающий JavaScript-разработчик', 25,
    'Учебный интернет-магазин хочет рассчитать стоимость обычной доставки в сомах. Напишите функцию calculateDeliveryFee(orderTotal, weightKg).',
    '[{"id":"rules","title":"Условия","content":"1. orderTotal — сумма товаров в сомах до стоимости доставки. weightKg — вес заказа в килограммах. Оба аргумента должны быть конечными числами. Сумма не может быть отрицательной, вес должен быть строго больше нуля. При неверных данных верните null. Строки, null, NaN и бесконечности не преобразовывайте в числа.\n\n2. Если сумма товаров от 3 000 сом включительно, доставка бесплатна. Верните число 0. Валидация обоих аргументов выполняется до проверки бесплатной доставки.\n\n3. Иначе стоимость доставки составляет 150 сом за вес до 2 кг включительно. За каждый следующий начатый килограмм сверх 2 кг добавьте 50 сом. Например, 2,01 кг и 3 кг дают одну доплату, а 3,01 кг — две. Тарифы вымышленные.\n\n4. Функция возвращает только число стоимости доставки в сомах или null. Интерфейс, сетевые запросы и запуск пользовательского кода на сервере не нужны."},{"id":"examples","title":"Примеры вызовов","format":"code","content":"calculateDeliveryFee(1000, 2) // 150\ncalculateDeliveryFee(1000, 2.1) // 200\ncalculateDeliveryFee(1000, 3.1) // 250\ncalculateDeliveryFee(3000, 4) // 0\ncalculateDeliveryFee(3000, 0) // null"}]',
    'Напишите код функции и приведите минимум два собственных вызова с ожидаемым результатом, включая один граничный случай.', now(), true
  );

-- Version 0 preserves the evaluation materials from the original local seed.
alter table private.case_rubrics add column rubric_version integer not null default 0
  check (rubric_version >= 0);
alter table private.case_rubrics add column grading_notes text not null default '';
alter table private.case_rubrics drop constraint case_rubrics_pkey;
alter table private.case_rubrics add primary key (case_id, rubric_version);

alter table public.submissions
  add column rubric_version integer,
  add column review_claim uuid,
  add column review_claimed_at timestamptz,
  add constraint submission_rubric_version_check check (rubric_version is null or rubric_version > 0),
  add constraint submission_review_claim_check check (
    (review_claim is null and review_claimed_at is null)
    or (status = 'processing' and review_claim is not null and review_claimed_at is not null)
  );

-- Only Edge Functions using service credentials can claim or finish a review.
-- The row lock prevents concurrent requests from evaluating the same submission.
create function public.claim_submission_review(p_submission_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_submission public.submissions;
  v_case public.cases;
  v_rubric private.case_rubrics;
  v_claim uuid;
begin
  select * into v_submission from public.submissions
    where id = p_submission_id and user_id = p_user_id for update;
  if not found then
    return jsonb_build_object('status', 'missing');
  end if;

  if v_submission.status = 'ready' then
    return jsonb_build_object('status', 'ready');
  end if;

  if v_submission.status = 'processing' and
    v_submission.review_claimed_at > now() - interval '90 seconds'
  then
    return jsonb_build_object('status', 'processing');
  end if;

  select * into v_case from public.cases where id = v_submission.case_id;
  if not v_case.ai_review_enabled then
    return jsonb_build_object('status', 'unsupported');
  end if;

  select * into v_rubric from private.case_rubrics
    where case_id = v_case.id and rubric_version > 0
      and (v_submission.rubric_version is null or rubric_version = v_submission.rubric_version)
    order by rubric_version desc limit 1;
  if not found then
    return jsonb_build_object('status', 'unavailable');
  end if;

  v_claim := gen_random_uuid();
  update public.submissions set
    status = 'processing', rubric_version = v_rubric.rubric_version,
    review_claim = v_claim, review_claimed_at = now()
    where id = v_submission.id;

  return jsonb_build_object(
    'status', 'claimed', 'claim', v_claim, 'answer', v_submission.answer,
    'case', jsonb_build_object(
      'title', v_case.title, 'brief', v_case.brief, 'materials', v_case.materials,
      'answerInstructions', v_case.answer_instructions
    ),
    'rubric', jsonb_build_object('criteria', v_rubric.criteria, 'notes', v_rubric.grading_notes)
  );
end;
$$;

create function public.finish_submission_review(p_submission_id uuid, p_claim uuid, p_review jsonb)
returns boolean
language sql
set search_path = ''
as $$
  with saved as (
    update public.submissions
      set status = case when p_review is null then 'failed' else 'ready' end,
          review = p_review, review_claim = null, review_claimed_at = null
      where id = p_submission_id and status = 'processing' and review_claim = p_claim
      returning id
  )
  select exists (select 1 from saved);
$$;

revoke all on function public.claim_submission_review(uuid, uuid),
  public.finish_submission_review(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.claim_submission_review(uuid, uuid),
  public.finish_submission_review(uuid, uuid, jsonb) to service_role;
