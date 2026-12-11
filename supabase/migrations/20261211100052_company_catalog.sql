-- Public briefs only. The administrative rubric import enables review and publishes these rows.
alter table public.cases drop constraint cases_answer_kind_check;
alter table public.cases add constraint cases_answer_kind_check
  check (answer_kind in ('text', 'code', 'analytics', 'experiment', 'ux', 'unit-economics'));

create or replace function private.validate_answer_snapshot(
  p_case_id uuid, p_user_id uuid, p_answer text, p_structured jsonb,
  p_previous_submission_id uuid, p_submit boolean
)
returns void language plpgsql set search_path = ''
as $$
declare
  v_kind text;
  v_fields jsonb;
  v_required text[];
  v_id text;
  v_value text;
begin
  if p_previous_submission_id is not null and not exists (
    select 1 from public.submissions
    where id = p_previous_submission_id and user_id = p_user_id and case_id = p_case_id
  ) then
    raise insufficient_privilege using message = 'Previous submission is unavailable';
  end if;

  if p_structured is null then
    return;
  end if;
  select answer_kind into v_kind from public.cases where id = p_case_id;
  v_fields := p_structured -> 'fields';
  if jsonb_typeof(p_structured) is distinct from 'object'
    or p_structured -> 'version' is distinct from '1'::jsonb
    or p_structured ->> 'kind' is distinct from v_kind
    or jsonb_typeof(v_fields) is distinct from 'object'
    or octet_length(p_structured::text) > 262144 or octet_length(p_answer) > 262144
  then
    raise invalid_parameter_value using message = 'Invalid answer snapshot';
  end if;

  v_required := case v_kind
    when 'code' then array['source', 'call1', 'expected1', 'call2', 'expected2']
    when 'analytics' then array['product-cart-conversion', 'product-cart-loss',
      'cart-checkout-conversion', 'cart-checkout-loss', 'checkout-purchase-conversion',
      'checkout-purchase-loss', 'priority', 'rationale', 'hypothesis', 'verification', 'metric']
    when 'experiment' then array['hypothesis', 'audience', 'variantA', 'variantB', 'metric', 'message']
    when 'unit-economics' then array['leadCost', 'budget', 'averageCheck', 'unitCost',
      'qualified', 'meeting', 'closed', 'exchangeRate', 'rationale']
    when 'ux' then array['blocks', 'rationale', 'delayMessage', 'prototype']
  end;
  if v_required is null or exists (
    select 1 from jsonb_each(v_fields) as f(key, value)
    where (key <> 'legacy' and not (key = any(v_required))) or jsonb_typeof(value) <> 'string'
  ) then
    raise invalid_parameter_value using message = 'Invalid answer fields';
  end if;
  if octet_length(v_fields ->> 'source') > 65536 then
    raise invalid_parameter_value using message = 'Source file is too large';
  end if;
  if not p_submit then return; end if;

  foreach v_id in array v_required loop
    v_value := v_fields ->> v_id;
    if v_value is null or v_value !~ '[^[:space:]]' then
      raise invalid_parameter_value using message = 'Required answer field is empty';
    end if;
    if v_kind = 'unit-economics' and v_id <> 'rationale' then
      if btrim(v_value, E' \t\n\r') !~ '^[0-9]{1,8}([.,][0-9]{1,4})?$' then
        raise invalid_parameter_value using message = 'Invalid scenario number';
      end if;
      if (v_id in ('qualified', 'meeting', 'closed') and replace(v_value, ',', '.')::numeric > 100)
        or (v_id in ('leadCost', 'exchangeRate') and replace(v_value, ',', '.')::numeric <= 0) then
        raise invalid_parameter_value using message = 'Scenario number is outside allowed range';
      end if;
    end if;
    if v_id like '%-conversion' or v_id like '%-loss' then
      if btrim(v_value) !~ '^[0-9]+([.,][0-9]+)?$' or length(v_value) > 32 then
        raise invalid_parameter_value using message = 'Invalid percentage';
      end if;
      if replace(v_value, ',', '.')::numeric > 100 then
        raise invalid_parameter_value using message = 'Percentage exceeds 100';
      end if;
    end if;
  end loop;
  if v_kind = 'ux' and btrim(v_fields ->> 'prototype') !~* '^https://[^[:space:]/@?#]+([/?#]|$)' then
    raise invalid_parameter_value using message = 'A valid HTTPS prototype link is required';
  end if;
  if v_kind = 'code' and (v_fields ->> 'source') ~ '^\s*function calculateDelivery(Fee)?\([^)]*\)\s*\{\s*// Напишите решение здесь\.\s*\}\s*$' then
    raise invalid_parameter_value using message = 'Source still contains only the starter';
  end if;
end;
$$;

insert into public.companies (id, name, industry) values
  ('7b010000-0000-4000-8000-000000000001', 'Топ Маркет', 'Логистика'),
  ('7b010000-0000-4000-8000-000000000002', 'Geeks Pro', 'IT-образование и карьера'),
  ('7b010000-0000-4000-8000-000000000003', 'Orbis', 'Digital-агентство'),
  ('7b010000-0000-4000-8000-000000000004', 'Керамин', 'Строительство и отделочные материалы'),
  ('7b010000-0000-4000-8000-000000000005', '103 Digital', 'Digital-маркетинг'),
  ('7b010000-0000-4000-8000-000000000006', 'Finca Bank', 'Банковские услуги')
on conflict (id) do nothing;

insert into public.cases
  (id, company_id, slug, title, role, duration_minutes, brief, materials, answer_instructions, expected_result, answer_kind)
values
  ('7b020000-0000-4000-8000-000000000001', '7b010000-0000-4000-8000-000000000001', 'top-market-customs', 'Оформление груза на СВХ «Кант»', 'Логист', 45, 'Груз прибыл на склад временного хранения «Кант». Составьте последовательный план таможенного оформления от получения документов у перевозчика до передачи выпущенного груза на склад получателя. Опишите, как избежать задержек и что делать, если сведения расходятся.', '[{"id": "documents", "title": "Исходные документы", "content": "У перевозчика есть CMR, инвойс, упаковочный лист и транзитная декларация. Учитывайте классификацию товаров по ТН ВЭД ЕАЭС, декларацию на товары, таможенные платежи и основания для выпуска."}]', 'Представьте этапы по порядку. Для каждого укажите действие, ответственного и результат проверки. Отдельно опишите действия при расхождениях и при назначении досмотра.', 'Представьте этапы по порядку. Для каждого укажите действие, ответственного и результат проверки. Отдельно опишите действия при расхождениях и при назначении досмотра.', 'text'),
  ('7b020000-0000-4000-8000-000000000002', '7b010000-0000-4000-8000-000000000002', 'geeks-pro-task-tracker', 'Task Tracker API', 'Ментор по Backend-разработке', 120, 'Разработайте REST API для управления задачами. Покажите, как организовать реляционную базу, обработку запросов и конфигурацию проекта, чтобы другой разработчик мог запустить его по README.', '[{"id": "requirements", "title": "Требования к API", "content": "Реализуйте CRUD для задач, валидацию и понятные HTTP-статусы. Предусмотрите связи между пользователями, проектами или категориями, задачами и тегами."}, {"id": "delivery", "title": "Репозиторий и запуск", "content": "Храните секреты в переменных окружения. Добавьте .env.example и .gitignore, инструкции запуска и примеры запросов. Docker Compose с базой и Nginx как обратный прокси — по возможности."}]', 'Приложите ссылку на репозиторий. В ответе опишите схему БД, ключевые маршруты и статусы, примеры проверок и способ запуска.', 'Приложите ссылку на репозиторий. В ответе опишите схему БД, ключевые маршруты и статусы, примеры проверок и способ запуска.', 'text'),
  ('7b020000-0000-4000-8000-000000000003', '7b010000-0000-4000-8000-000000000003', 'orbis-auto-editing', 'Прототип платформы автоматического видеомонтажа', 'AI Video Creator / Монтажёр', 120, 'Создайте прототип, который по исходным клипам и референсам автоматически собирает ролик. Пользователь загружает материалы, запускает сборку и получает готовый результат без ручной работы на таймлайне.', '[{"id": "inputs", "title": "Загрузка материалов", "content": "Поддержите несколько исходных видеофрагментов и один или несколько референсов. Референс может задавать темп, стиль, титры, аудио или сценарий."}, {"id": "pipeline", "title": "Монтаж и результат", "content": "Покажите, как система выбирает и режет фрагменты, выстраивает сцены, добавляет переходы и титры и синхронизирует звук. В интерфейсе нужны статус обработки, предпросмотр и скачивание MP4. В репозитории нужны инструкции запуска и .env.example без секретов."}]', 'Приложите ссылки на демо и репозиторий. Кратко опишите этапы пайплайна, правила отбора клипов и ограничения прототипа.', 'Приложите ссылки на демо и репозиторий. Кратко опишите этапы пайплайна, правила отбора клипов и ограничения прототипа.', 'text'),
  ('7b020000-0000-4000-8000-000000000004', '7b010000-0000-4000-8000-000000000004', 'keramin-renovation-estimator', 'AI-инструмент расчёта и визуализации ремонта', 'AI Product Manager', 60, 'Спроектируйте ИИ-инструмент, который помогает покупателю подготовиться к ремонту. На входе — технический план квартиры или дома и выбор отделочных материалов. На выходе — визуализация, количество товаров и предварительная смета.', '[{"id": "requirements", "title": "Функции продукта", "content": "Пользователь загружает план и выбирает плитку, сантехнику, покрытия и другие товары. Инструмент определяет площади, считает количество материалов, показывает 3D-визуализацию и формирует спецификацию с артикулами. В смете нужен расчёт с доставкой и без неё."}]', 'Опишите пользовательский сценарий, логику расчёта и пример выходной спецификации. Объясните, как уточнять размеры, маркировку материалов и стоимость доставки.', 'Опишите пользовательский сценарий, логику расчёта и пример выходной спецификации. Объясните, как уточнять размеры, маркировку материалов и стоимость доставки.', 'text'),
  ('7b020000-0000-4000-8000-000000000005', '7b010000-0000-4000-8000-000000000004', 'keramin-stock-planning', 'Прогноз закупок и выявление неликвидов', 'Товаровед / Менеджер по закупкам', 60, 'Строительная компания закупает арматуру, цемент, сухие смеси, утеплители, крепёж и отделочные материалы. Предложите способ заранее увидеть риск дефицита и определить позиции, в которых надолго заморожены деньги.', '[{"id": "inputs", "title": "Исходные данные", "content": "Продажи и списания по объектам за 6–12 месяцев. Свободные и зарезервированные остатки. Сроки поставки, минимальные партии и кратность упаковок. Календарь сезонности и планы строек."}]', 'Представьте логику прогноза, пример плана заказов и список действий по избыточным остаткам. Покажите, как из исходных данных получаются объём и дата заказа.', 'Представьте логику прогноза, пример плана заказов и список действий по избыточным остаткам. Покажите, как из исходных данных получаются объём и дата заказа.', 'text'),
  ('7b020000-0000-4000-8000-000000000006', '7b010000-0000-4000-8000-000000000005', '103-digital-salon-economics', 'Как вывести салон красоты на 200 000 сом выручки', 'Таргетолог', 45, 'Подготовьте сценарий роста месячной выручки салона красоты до 200 000 сом с минимальным рекламным бюджетом. В исходной таблице есть одна ошибка в исходных параметрах. Найдите её и проверьте, как она влияет на экономику одного клиента.', '[{"id": "assumptions", "title": "Правила расчёта", "content": "Конверсия — произведение трёх этапов воронки. Прогноз лидов округляйте вниз, прогноз клиентов — до ближайшего целого. Валюта рекламного бюджета — доллары США, выручки и себестоимости — сомы. Зелёные поля можно менять во вкладке «Решение»."}]', 'Настройте таблицу сценария. Объясните ошибку, обоснуйте новые параметры и покажите, почему выбранного бюджета достаточно. Укажите, как будете проверять предположения о воронке и среднем чеке.', 'Настройте таблицу сценария. Объясните ошибку, обоснуйте новые параметры и покажите, почему выбранного бюджета достаточно. Укажите, как будете проверять предположения о воронке и среднем чеке.', 'unit-economics'),
  ('7b020000-0000-4000-8000-000000000007', '7b010000-0000-4000-8000-000000000006', 'finca-credit-assessment', 'Оценка платёжеспособности и рисков клиента', 'Аналитик кредитного отдела', 45, 'В банк обращается частное лицо или небольшая компания за кредитом. Объясните, как вы проверите способность клиента обслуживать долг и какие сведения повлияют на ваше заключение.', '[{"id": "questions", "title": "Вопросы кредитного отдела", "content": "1. Что вы проверите в первую очередь, чтобы понять, сможет ли клиент вернуть кредит?\n\n2. Какие сигналы в документах или поведении насторожат вас даже при высоком доходе?\n\n3. В анкете и выписке видно, что расходы несколько месяцев превышают доходы. Какие проверки и рекомендации вы предложите?"}]', 'Ответьте на три вопроса. Для каждого предложите конкретные проверки, источники данных и вывод для кредитного отдела.', 'Ответьте на три вопроса. Для каждого предложите конкретные проверки, источники данных и вывод для кредитного отдела.', 'text'),
  ('7b020000-0000-4000-8000-000000000008', '7b010000-0000-4000-8000-000000000006', 'finca-credit-reporting', 'Разработка и отладка кредитной отчётности', 'Специалист по данным и отчётности', 45, 'Кредитному отделу нужна отчётность по активным кредитам и просрочкам. Опишите, как уточнить бизнес-задачу, построить выгрузку и проверить данные перед передачей заказчику.', '[{"id": "questions", "title": "Три рабочих сценария", "content": "1. Нужно выгрузить все активные кредиты за прошлый месяц. Из каких шагов состоит работа?\n\n2. Заказчик просит «отчёт по просрочкам, чтобы было понятно, где у нас проблемы». Что спросите и что согласуете до разработки?\n\n3. Запрос работает 20 минут вместо 10 секунд или задваивает суммы. Где будете искать причину и как проверите исправление?"}]', 'Дайте отдельный план действий для каждого из трёх сценариев. Укажите, как проверите корректность сумм, детализацию строк и скорость запроса.', 'Дайте отдельный план действий для каждого из трёх сценариев. Укажите, как проверите корректность сумм, детализацию строк и скорость запроса.', 'text'),
  ('7b020000-0000-4000-8000-000000000009', '7b010000-0000-4000-8000-000000000006', 'finca-junior-sql', 'SQL-задачи по схеме «Клиенты — Кредиты»', 'Junior SQL-разработчик / Аналитик данных', 45, 'Кредитному отделу нужны три выборки из базы. Напишите запрос для каждой задачи по приведённой схеме.', '[{"id": "schema", "title": "Схема таблиц", "content": "Clients\n  client_id   число, уникальный ID\n  full_name   текст, имя клиента\n  city        текст, город\n\nCredits\n  credit_id   число, уникальный ID\n  client_id   число, ссылка на Clients.client_id\n  amount      число, сумма кредита\n  status      ACTIVE, CLOSED или OVERDUE\n  issue_date  дата, ГГГГ-ММ-ДД", "format": "code"}, {"id": "questions", "title": "Три запроса", "content": "1. Выведите full_name и city клиентов из Бишкека по алфавиту.\n\n2. Выведите ФИО клиента, сумму и дату выдачи для просроченных кредитов на сумму больше 100 000.\n\n3. По каждому городу выведите город, число активных кредитов и их общую сумму. Оставьте города, где эта сумма превышает 5 000 000."}]', 'Вставьте три пронумерованных SQL-запроса. Под каждым кратко поясните, что он возвращает.', 'Вставьте три пронумерованных SQL-запроса. Под каждым кратко поясните, что он возвращает.', 'text')
on conflict (id) do nothing;
